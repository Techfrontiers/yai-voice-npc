import assert from "node:assert/strict";
import { type AddressInfo } from "node:net";
import test from "node:test";
import WebSocket from "ws";
import { loadConfig, type Config } from "../src/config.js";
import { DEFAULT_MODEL } from "../src/models.js";
import type { LlmClient } from "../src/llm.js";
import { createServer, wsUrlForSignature, type YaiServer } from "../src/server.js";
import { computeTwilioSignature } from "../src/signature.js";
import { voiceAttribute, voiceModelOf } from "../src/twiml.js";

const VOICE = "ABCDEFGHIJKLMNOPQRST";

test("a signed webhook returns Conversation Relay TwiML and a second call is refused", async () => {
  const app = await start(signedConfig());
  try {
    const port = portOf(app);
    const first = await postVoice(port, "CA100", "+15550001111", "secret");
    assert.equal(first.status, 200);
    assert.match(first.body, /<ConversationRelay/);
    assert.match(first.body, /ttsProvider="ElevenLabs"/);
    assert.match(first.body, new RegExp(`voice="${voiceAttribute(VOICE, "")}"`));
    assert.match(first.body, /<Language code="th-TH"/);
    assert.match(first.body, /<Language code="en-US"/);
    assert.match(first.body, /wss:\/\/yai\.example\.com\/ws/);
    assert.match(first.body, /your AI grandma/);

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal((await health.json()).activeCalls, 1);

    const repeat = await postVoice(port, "CA100", "+15550001111", "secret");
    assert.equal(repeat.status, 200);
    assert.match(repeat.body, /<ConversationRelay/);

    const secondCallerSlot = await postVoice(port, "CA200", "+15550001111", "secret");
    assert.equal(secondCallerSlot.status, 200);
    assert.match(secondCallerSlot.body, /<Hangup\/>/);
    assert.equal(secondCallerSlot.body.includes("<ConversationRelay"), false);
  } finally {
    await app.close();
  }
});

test("a bad signature is rejected and a placeholder voice does not open a relay", async () => {
  const blocked = await start(signedConfig());
  try {
    const port = portOf(blocked);
    const unsigned = await postVoice(port, "CA1", "+15550002222");
    assert.equal(unsigned.status, 403);
  } finally {
    await blocked.close();
  }

  const unvoiced = await start(signedConfig({ ELEVENLABS_VOICE_ID: "PLACEHOLDER_OLDER_FEMALE_VOICE_ID" }));
  try {
    const port = portOf(unvoiced);
    const response = await postVoice(port, "CA2", "+15550003333", "secret");
    assert.equal(response.status, 200);
    assert.match(response.body, /<Hangup\/>/);
    assert.equal(response.body.includes("ConversationRelay"), false);
  } finally {
    await unvoiced.close();
  }
});

test("the websocket upgrade requires the signature of the wss url", async () => {
  const app = await start(signedConfig());
  try {
    const port = portOf(app);
    const refused = await upgrade(port);
    assert.equal(refused, 401);

    const signature = computeTwilioSignature("secret", wsUrlForSignature(signedConfig()), {});
    const accepted = await upgrade(port, signature);
    assert.equal(accepted, 101);
  } finally {
    await app.close();
  }
});

test("health and the voice string", async () => {
  const app = await start(testConfig());
  try {
    const port = portOf(app);
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
    const body = (await health.json()) as {
      ok: boolean;
      activeCalls: number;
      revision: string | null;
      model: string;
      reasoningEffort: string | null;
      ttsModel: string;
      sttMode: string;
      sttProviderTh: string;
      sttModelTh: string;
      speechTimeoutMs: number | null;
      turnMinSilenceMs: number | null;
      failedTurns: number;
      emptyTurns: number;
    };
    assert.equal(body.ok, true);
    assert.equal(body.activeCalls, 0);
    assert.equal(body.revision, null);
    assert.equal(body.model, DEFAULT_MODEL);
    assert.equal(body.reasoningEffort, null);
    assert.equal(body.ttsModel, "v4");
    assert.equal(body.sttMode, "follow");
    assert.equal(body.sttProviderTh, "Deepgram");
    assert.equal(body.sttModelTh, "nova-2-general");
    assert.equal(body.speechTimeoutMs, 1000);
    assert.equal(body.turnMinSilenceMs, 500);
    assert.equal(JSON.stringify(body).includes(VOICE), false);
    assert.equal(body.failedTurns, 0);
    assert.equal(body.emptyTurns, 0);
  } finally {
    await app.close();
  }
  assert.equal(voiceAttribute("ABCDEFGHIJKLMNOPQRST", ""), "ABCDEFGHIJKLMNOPQRST-v4");
  assert.equal(voiceAttribute("ABCDEFGHIJKLMNOPQRST-v4", ""), "ABCDEFGHIJKLMNOPQRST-v4");
  assert.equal(voiceAttribute("ABCDEFGHIJKLMNOPQRST", "0.45_0.8"), "ABCDEFGHIJKLMNOPQRST-v4-0.45_0.8");
  assert.equal(voiceAttribute("ABCDEFGHIJKLMNOPQRST-v3", ""), "ABCDEFGHIJKLMNOPQRST-v3");
  assert.equal(voiceAttribute("ABCDEFGHIJKLMNOPQRST", "", "v4_turbo"), "ABCDEFGHIJKLMNOPQRST-v4_turbo");
  assert.equal(voiceAttribute("ABCDEFGHIJKLMNOPQRST", "", "flash_v2_5"), "ABCDEFGHIJKLMNOPQRST-flash_v2_5");
  assert.equal(voiceModelOf("ABCDEFGHIJKLMNOPQRST", "v4_turbo"), "v4_turbo");
  assert.equal(voiceModelOf("ABCDEFGHIJKLMNOPQRST-flash_v2_5", "v4"), "flash_v2_5");
});

async function start(config: Config): Promise<YaiServer> {
  const llm: LlmClient = {
    async *stream() {
      yield "hello";
    },
  };
  const app = createServer({ config, llm, log: () => undefined });
  await new Promise<void>((resolve) => {
    app.server.listen(0, "127.0.0.1", () => resolve());
  });
  return app;
}

function portOf(app: YaiServer): number {
  return (app.server.address() as AddressInfo).port;
}

async function postVoice(port: number, callSid: string, from: string, token?: string): Promise<{ status: number; body: string }> {
  const params = { From: from, To: "+15559990000", CallSid: callSid, CallStatus: "ringing" };
  const body = new URLSearchParams(params).toString();
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
  if (token) {
    const url = `https://yai.example.com/voice`;
    headers["X-Twilio-Signature"] = computeTwilioSignature(token, url, params);
  }
  const response = await fetch(`http://127.0.0.1:${port}/voice`, { method: "POST", headers, body });
  return { status: response.status, body: await response.text() };
}

function upgrade(port: number, signature?: string): Promise<number> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      resolve(code);
    };
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: signature ? { "X-Twilio-Signature": signature } : {},
    });
    ws.once("open", () => {
      ws.close();
      finish(101);
    });
    ws.once("unexpected-response", (_req, response) => finish(response.statusCode ?? 0));
    ws.once("error", () => undefined);
    setTimeout(() => finish(0), 2_000).unref?.();
  });
}

function signedConfig(extra: NodeJS.ProcessEnv = {}): Config {
  return loadConfig({
    TWILIO_AUTH_TOKEN: "secret",
    PUBLIC_HTTP_URL: "https://yai.example.com",
    PUBLIC_WS_URL: "wss://yai.example.com/ws",
    ELEVENLABS_VOICE_ID: VOICE,
    SKIP_SIGNATURE_VALIDATION: "false",
    MAX_CONCURRENT_PER_NUMBER: "1",
    MAX_CALLS_PER_NUMBER_PER_HOUR: "8",
    MAX_CONCURRENT_CALLS: "4",
    ...extra,
  });
}

function testConfig(): Config {
  return loadConfig({
    ELEVENLABS_VOICE_ID: VOICE,
    NVIDIA_API_KEY: "test",
  });
}

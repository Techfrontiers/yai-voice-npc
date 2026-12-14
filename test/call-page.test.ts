import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { type AddressInfo } from "node:net";
import test from "node:test";
import { loadConfig, type Config } from "../src/config.js";
import type { LlmClient } from "../src/llm.js";
import { callerKey } from "../src/rateLimit.js";
import { createServer, type YaiServer } from "../src/server.js";

const SECRET = "api-key-secret-not-for-the-page";
const PASS = "owner-passcode";

test("caller keys keep a browser identity separate from a phone number", () => {
  assert.equal(callerKey("client:owner"), "client:owner");
  assert.equal(callerKey("client:Owner"), "client:Owner");
  assert.equal(callerKey("+15551212"), "15551212");
});

test("/call is 404 until the passcode and Twilio app are configured", async () => {
  const app = await start(loadConfig({ ELEVENLABS_VOICE_ID: "ABCDEFGHIJKLMNOPQRST" }));
  try {
    const port = portOf(app);
    const page = await fetch(`http://127.0.0.1:${port}/call`);
    assert.equal(page.status, 404);
    const sdk = await fetch(`http://127.0.0.1:${port}/call/voice.js`);
    assert.equal(sdk.status, 404);
    const token = await fetch(`http://127.0.0.1:${port}/call/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: PASS }),
    });
    assert.equal(token.status, 404);
    const text = await token.text();
    assert.equal(text.includes(PASS), false);
    assert.equal(text.includes(SECRET), false);
  } finally {
    await app.close();
  }
});

test("a wrong passcode is refused and a right one returns a Voice token", async () => {
  const app = await start(callConfig());
  try {
    const port = portOf(app);
    const page = await fetch(`http://127.0.0.1:${port}/call`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /โทรหายาย/);
    assert.match(html, /วางสาย/);
    assert.match(html, /\/call\/voice\.js/);
    assert.equal(html.includes("sdk.twilio.com"), false);
    assert.equal(html.includes(SECRET), false);
    assert.equal(html.includes(PASS), false);

    const wrong = await postToken(port, "nope");
    assert.equal(wrong.status, 401);
    const wrongBody = await wrong.text();
    assert.match(wrongBody, /wrong-passcode/);
    assert.equal(wrongBody.includes(PASS), false);
    assert.equal(wrongBody.includes(SECRET), false);

    const sdk = await fetch(`http://127.0.0.1:${port}/call/voice.js`);
    assert.equal(sdk.status, 200);
    assert.match(sdk.headers.get("content-type") ?? "", /javascript/);
    const sdkBody = await sdk.text();
    assert.match(sdkBody, /Twilio\.Device/);

    const ok = await postToken(port, PASS);
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as { token: string; identity: string };
    assert.equal(body.identity, "owner");
    const payload = decodePayload(body.token);
    assert.equal(payload.iss, "SKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");
    assert.equal(payload.sub, "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");
    assert.equal(payload.grants.identity, "owner");
    assert.equal(payload.grants.voice.outgoing.application_sid, "APxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");
    assert.ok(payload.exp - payload.nbf <= 600);
    assert.equal(verify(body.token, SECRET), true);
    assert.equal(verify(body.token, "other-secret"), false);
  } finally {
    await app.close();
  }
});

test("TRUST_PROXY separates clients using the proxy's X-Real-IP", async () => {
  const app = await start(callConfig({ TRUST_PROXY: "true" }));
  try {
    const port = portOf(app);
    for (let i = 0; i < 5; i += 1) {
      const response = await fetch(`http://127.0.0.1:${port}/call/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Real-IP": "203.0.113.5" },
        body: JSON.stringify({ passcode: "wrong" }),
      });
      assert.equal(response.status, 401);
    }
    const other = await fetch(`http://127.0.0.1:${port}/call/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Real-IP": "203.0.113.9" },
      body: JSON.stringify({ passcode: PASS }),
    });
    assert.equal(other.status, 200);
  } finally {
    await app.close();
  }
});

test("a trusted proxy without a valid X-Real-IP falls back to the socket address", async (t) => {
  const app = await start(callConfig({ TRUST_PROXY: "true" }));
  t.after(() => app.close());
  const port = portOf(app);
  for (let i = 0; i < 5; i++) assert.equal((await postToken(port, "wrong")).status, 401);
  const res = await fetch(`http://127.0.0.1:${port}/call/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Real-IP": "unknown", "X-Forwarded-For": "203.0.113.1" },
    body: JSON.stringify({ passcode: PASS }),
  });
  assert.equal(res.status, 429);
});

test("too many wrong passcodes lock the token endpoint", async () => {
  const app = await start(callConfig());
  try {
    const port = portOf(app);
    for (let i = 0; i < 5; i += 1) {
      const response = await postToken(port, "wrong");
      assert.equal(response.status, 401);
    }
    const locked = await postToken(port, PASS);
    assert.equal(locked.status, 429);
    const spoofed = await fetch(`http://127.0.0.1:${port}/call/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Real-IP": "203.0.113.8" },
      body: JSON.stringify({ passcode: PASS }),
    });
    assert.equal(spoofed.status, 429);
  } finally {
    await app.close();
  }
});

test("browser and phone start with matching monolingual recognition and separate rate buckets", async () => {
  const app = await start(callConfig({ MAX_CONCURRENT_PER_NUMBER: "1" }));
  try {
    const port = portOf(app);
    const owner = await postVoice(port, "CA-owner", "client:owner");
    assert.equal(owner.status, 200);
    assert.match(owner.body, /<ConversationRelay/);
    assert.match(owner.body, /transcriptionLanguage="th-TH"/);
    assert.match(owner.body, /ttsLanguage="th-TH"/);

    const second = await postVoice(port, "CA-owner-2", "client:owner");
    assert.match(second.body, /<Hangup\/>/);
    assert.equal(second.body.includes("<ConversationRelay"), false);

    const phone = await postVoice(port, "CA-phone", "+15550001111");
    assert.match(phone.body, /<ConversationRelay/);
    assert.match(phone.body, /transcriptionLanguage="en-US"/);
  } finally {
    await app.close();
  }
});

function callConfig(extra: NodeJS.ProcessEnv = {}): Config {
  return loadConfig({
    ELEVENLABS_VOICE_ID: "ABCDEFGHIJKLMNOPQRST",
    CALL_PAGE_PASSCODE: PASS,
    TWILIO_ACCOUNT_SID: "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    TWILIO_API_KEY_SID: "SKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    TWILIO_API_KEY_SECRET: SECRET,
    TWILIO_TWIML_APP_SID: "APxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    CALL_TOKEN_TTL_SECONDS: "600",
    ...extra,
  });
}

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

function postToken(port: number, passcode: string): Promise<Response> {
  return fetch(`http://127.0.0.1:${port}/call/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passcode }),
  });
}

function postVoice(port: number, callSid: string, from: string, language?: string): Promise<{ status: number; body: string }> {
  const body = new URLSearchParams({
    From: from,
    ...(language ? { YaiLanguage: language } : {}),
    To: "+15559990000",
    CallSid: callSid,
    CallStatus: "ringing",
  }).toString();
  return fetch(`http://127.0.0.1:${port}/voice`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  }).then(async (response) => ({ status: response.status, body: await response.text() }));
}

function decodePayload(token: string): {
  iss: string;
  sub: string;
  nbf: number;
  exp: number;
  grants: { identity: string; voice: { outgoing: { application_sid: string } } };
} {
  const payload = token.split(".")[1] ?? "";
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
    iss: string;
    sub: string;
    nbf: number;
    exp: number;
    grants: { identity: string; voice: { outgoing: { application_sid: string } } };
  };
}

function verify(token: string, secret: string): boolean {
  const [header, payload, signature] = token.split(".");
  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return expected === signature;
}

test("owner selects one voice, greeting and recognizer for the entire call", async (t) => {
  const app = await start(callConfig({ WELCOME_GREETING: "สวัสดี Hello" }));
  t.after(() => app.close());
  const port = portOf(app);
  const html = await (await fetch(`http://127.0.0.1:${port}/call`)).text();
  assert.match(html, /option value="th" selected/);
  assert.match(html, /option value="en"/);
  assert.match(html, /option value="auto"/);
  assert.match(html, /device.connect\(\{ params: \{ YaiLanguage: language.value/);
  for (const [mode, locale, provider, model] of [["th", "th-TH", "Deepgram", "nova-2-general"], ["en", "en-US", "Deepgram", "nova-3-general"]]) {
    const from = "client:owner-" + mode;
    const { body } = await postVoice(port, "CA-" + mode, from, mode);
    const opening = body.split("<Language code")[0];
    assert.match(opening, new RegExp(`ttsLanguage="${locale}"`));
    assert.match(opening, new RegExp(`transcriptionLanguage="${locale}"`));
    assert.match(opening, new RegExp(`transcriptionProvider="${provider}"`));
    assert.match(opening, new RegExp(`speechModel="${model}"`));
    assert.match(opening, mode === "th" ? /เอไอ/ : /AI grandma/);
    assert.doesNotMatch(opening, mode === "th" ? /Hello|AI grandma/ : /[ก-๛]/);
    assert.match(body, new RegExp(`name="YaiLanguage" value="${mode}"`));
    assert.equal((await postVoice(port, "CA-" + mode, from, mode)).body, body);
    const busy = await postVoice(port, "CA-busy-" + mode, from, mode);
    assert.match(busy.body, new RegExp(`Say language="${locale}"`));
  }
  const phone = await postVoice(port, "CA-us", "+15550001111", "th");
  assert.match(phone.body, /name="YaiLanguage" value="auto"/);
  assert.match(phone.body, /your AI grandma/);
  const unknown = await postVoice(port, "CA-odd", "client:other", 'en" injected="1');
  assert.match(unknown.body, /name="YaiLanguage" value="auto"/);
  assert.doesNotMatch(unknown.body, /injected/);
});

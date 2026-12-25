import assert from "node:assert/strict";
import { type AddressInfo } from "node:net";
import test from "node:test";
import WebSocket from "ws";
import { loadConfig, type Config } from "../src/config.js";
import type { ChatMessage, LlmClient } from "../src/llm.js";
import { createServer, type YaiServer } from "../src/server.js";

class ScriptedLlm implements LlmClient {
  readonly calls: ChatMessage[][] = [];

  async *stream(messages: ChatMessage[], signal: AbortSignal): AsyncGenerator<string> {
    this.calls.push(messages.map((message) => ({ ...message })));
    const user = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
    if (user.startsWith("EMPTY")) return;
    if (user.startsWith("MISSING")) throw new Error("NVIDIA 404: Function not found for account");
    if (user.startsWith("FAIL")) {
      yield "Half a sentence. ";
      throw new Error("NVIDIA 500: boom");
    }
    if (user.startsWith("SLOW")) {
      yield "Heard this. ";
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
          reject(abortError());
          return;
        }
        const timer = setTimeout(resolve, 5_000);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(abortError());
          },
          { once: true },
        );
      });
      yield "NOT HEARD";
      return;
    }
    if (/[\u0E00-\u0E7F]/.test(user)) {
      yield "กินข้าวยังลูกเอ๋ย";
      return;
    }
    yield `You said: ${user}`;
  }
}

class Inbox {
  readonly messages: Array<Record<string, unknown>> = [];
  private waiters: Array<() => void> = [];

  constructor(ws: WebSocket) {
    ws.on("message", (data) => {
      this.messages.push(JSON.parse(data.toString()) as Record<string, unknown>);
      const pending = this.waiters;
      this.waiters = [];
      for (const wake of pending) wake();
    });
  }

  texts(): string[] {
    return this.messages.filter((message) => message.type === "text").map((message) => String(message.token ?? ""));
  }

  async until(ready: () => boolean, ms = 3_000): Promise<void> {
    const start = Date.now();
    while (!ready()) {
      const left = ms - (Date.now() - start);
      if (left <= 0) {
        throw new Error(`timed out waiting for relay messages: ${JSON.stringify(this.messages)}`);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

test("setup, prompts, language switching, and memory", async () => {
  const llm = new ScriptedLlm();
  const { port, close, logs } = await listen(llm);
  try {
    const ws = await openSocket(port);
    const inbox = new Inbox(ws);
    ws.send(JSON.stringify(setup("VX1")));

    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "still talking", lang: "en-US", last: false }));
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "Hello, it is Meena", lang: "en-US", last: true }));
    await inbox.until(() => inbox.messages.some((message) => message.type === "text" && message.last === true));

    const language = inbox.messages.find((message) => message.type === "language");
    assert.equal(language, undefined);
    const firstText = inbox.messages.find((message) => message.type === "text");
    assert.equal(firstText?.lang, "en-US");
    assert.match(inbox.texts().join(""), /Meena/);
    assert.equal(llm.calls.length, 1);
    assert.equal(
      llm.calls[0]?.some((message) => message.role === "user" && message.content === "still talking"),
      false,
    );

    const beforeThai = inbox.messages.length;
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "กินข้าวยังยาย", lang: "th-TH", last: true }));
    await inbox.until(
      () => inbox.messages.slice(beforeThai).some((message) => message.type === "text" && message.last === true),
    );
    const thaiSwitch = inbox.messages.slice(beforeThai).find((message) => message.type === "language");
    assert.equal(thaiSwitch?.ttsLanguage, "th-TH");
    assert.equal(thaiSwitch?.transcriptionLanguage, "th-TH");
    assert.equal(typeof thaiSwitch?.hints, "string");
    assert.match(inbox.texts().join(""), /กินข้าว/);
    assert.match(llm.calls[1]?.map((message) => message.content).join("\n") ?? "", /Hello, it is Meena/);

    const beforeBackEn = inbox.messages.length;
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "I got the job today!", lang: "en-US", last: true }));
    await inbox.until(
      () => inbox.messages.slice(beforeBackEn).some((message) => message.type === "text" && message.last === true),
    );
    const enSwitch = inbox.messages.slice(beforeBackEn).find((message) => message.type === "language");
    assert.equal(enSwitch?.ttsLanguage, "en-US");
    assert.equal(enSwitch?.transcriptionLanguage, "en-US");
    assert.equal(typeof enSwitch?.hints, "string");
    assert.ok(logs.some((line) => line.includes("avgFirstSpoken=")));
    ws.close();
  } finally {
    await close();
  }
});

test("an interrupt keeps the heard words and drops the rest of the reply", async () => {
  const llm = new ScriptedLlm();
  const { port, close, logs } = await listen(llm);
  try {
    const ws = await openSocket(port);
    const inbox = new Inbox(ws);
    ws.send(JSON.stringify(setup("VX2")));
    ws.send(
      JSON.stringify({
        type: "prompt",
        voicePrompt: "SLOW tell me everything",
        lang: "en-US",
        last: true,
      }),
    );
    await inbox.until(() => inbox.texts().some((token) => token.includes("Heard this.")));
    ws.send(
      JSON.stringify({
        type: "interrupt",
        utteranceUntilInterrupt: "Heard this.",
        durationUntilInterruptMs: 120,
      }),
    );
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "And now?", lang: "en-US", last: true }));
    await inbox.until(() => inbox.texts().some((token) => token.includes("And now?")));

    assert.equal(inbox.texts().some((token) => token.includes("NOT HEARD")), false);
    const followUp = llm.calls.at(-1) ?? [];
    const transcript = followUp.map((message) => message.content).join("\n");
    assert.match(transcript, /Heard this\./);
    assert.equal(transcript.includes("NOT HEARD"), false);
    assert.ok(logs.every(line => !line.includes("Heard this.")));
    ws.close();
  } finally {
    await close();
  }
});

test("an empty model reply and a 404 are logged as broken turns", async () => {
  const llm = new ScriptedLlm();
  const { port, close, logs } = await listen(llm);
  try {
    const ws = await openSocket(port);
    const inbox = new Inbox(ws);
    wsSend(ws, setup("VX-empty"));
    wsSend(ws, { type: "prompt", voicePrompt: "EMPTY please", lang: "en-US", last: true });
    await inbox.until(() => inbox.messages.some((message) => message.type === "text" && message.last === true));
    assert.ok(logs.some((line) => line.includes("ERROR empty reply")));

    wsSend(ws, { type: "prompt", voicePrompt: "MISSING model", lang: "en-US", last: true });
    await inbox.until(() => logs.some((line) => line.includes("returned 404")));
    assert.ok(logs.some((line) => line.includes("broken on this key")));

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    const body = (await health.json()) as { failedTurns: number; emptyTurns: number };
    assert.equal(body.emptyTurns, 1);
    assert.equal(body.failedTurns, 1);
    ws.close();
  } finally {
    await close();
  }
});

test("a model error after a partial reply finalizes that fragment", async () => {
  const llm = new ScriptedLlm();
  const { port, close } = await listen(llm);
  try {
    const ws = await openSocket(port);
    const inbox = new Inbox(ws);
    wsSend(ws, setup("VX-fail"));
    wsSend(ws, { type: "prompt", voicePrompt: "FAIL please", lang: "en-US", last: true });
    await inbox.until(() => inbox.messages.some((message) => message.type === "text" && message.last === true));
    assert.match(inbox.texts().join(""), /Half a sentence/);

    wsSend(ws, { type: "prompt", voicePrompt: "What did you just say?", lang: "en-US", last: true });
    await inbox.until(() => inbox.texts().some((token) => token.includes("What did you just say?")));
    const transcript = (llm.calls.at(-1) ?? []).map((message) => message.content).join("\n");
    assert.match(transcript, /Half a sentence/);
    ws.close();
  } finally {
    await close();
  }
});

test("hanging up drops a prompt that was still queued", async () => {
  const llm = new ScriptedLlm();
  const { port, close } = await listen(llm);
  try {
    const ws = await openSocket(port);
    const inbox = new Inbox(ws);
    wsSend(ws, setup("VX-hang"));
    wsSend(ws, { type: "prompt", voicePrompt: "SLOW keep talking", lang: "en-US", last: true });
    await inbox.until(() => inbox.texts().some((token) => token.includes("Heard this.")));
    wsSend(ws, { type: "prompt", voicePrompt: "after hangup", lang: "en-US", last: true });
    await new Promise((resolve) => setTimeout(resolve, 30));
    ws.close();
    await new Promise((resolve) => ws.once("close", resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(llm.calls.length, 1);
    assert.equal(
      llm.calls.some((messages) => messages.some((message) => message.content.includes("after hangup"))),
      false,
    );
  } finally {
    await close();
  }
});

test("a reconnect keeps the rate-limit slot and the call memory", async () => {
  const llm = new ScriptedLlm();
  const { port, close, logs } = await listen(llm, { graceMs: 200, perNumber: "1" });
  try {
    const first = await openSocket(port);
    const inbox = new Inbox(first);
    const caller = { from: "+15550001111" };
    wsSend(first, setup("VX-hold", caller));
    wsSend(first, { type: "prompt", voicePrompt: "My name is Meena", lang: "en-US", last: true });
    await inbox.until(() => inbox.messages.some((message) => message.type === "text" && message.last === true));
    first.close();
    await new Promise((resolve) => first.once("close", resolve));

    const second = await openSocket(port);
    const again = new Inbox(second);
    wsSend(second, setup("VX-hold", { ...caller, connectionType: "reconnect" }));
    const reconnected = Date.now();
    while (!logs.some((line) => line.includes("reconnect session=VX-hold"))) {
      if (Date.now() - reconnected > 1_000) throw new Error(`no reconnect log: ${logs.join("\n")}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await new Promise((resolve) => setTimeout(resolve, 350));

    const third = await openSocket(port);
    const blocked = new Inbox(third);
    wsSend(third, setup("VX-other", caller));
    wsSend(third, { type: "prompt", voicePrompt: "Can I also talk?", lang: "en-US", last: true });
    await blocked.until(() => blocked.texts().some((token) => token.includes("busy")));

    wsSend(second, { type: "prompt", voicePrompt: "Do you remember my name?", lang: "en-US", last: true });
    await again.until(() => again.texts().some((token) => token.includes("remember")));
    const transcript = (llm.calls.at(-1) ?? []).map((message) => message.content).join("\n");
    assert.match(transcript, /My name is Meena/);
    second.close();
    third.close();
  } finally {
    await close();
  }
});

test("a reconnect continues the same call memory", async () => {
  const llm = new ScriptedLlm();
  const { port, close } = await listen(llm);
  try {
    const first = await openSocket(port);
    const inbox = new Inbox(first);
    wsSend(first, setup("VX3", { connectionType: "initial" }));
    wsSend(first, { type: "prompt", voicePrompt: "My name is Meena", lang: "en-US", last: true });
    await inbox.until(() => inbox.messages.some((message) => message.type === "text" && message.last === true));
    first.close();
    await new Promise((resolve) => first.on("close", resolve));

    const second = await openSocket(port);
    const again = new Inbox(second);
    wsSend(second, setup("VX3", { connectionType: "reconnect" }));
    wsSend(second, { type: "prompt", voicePrompt: "What is my name?", lang: "en-US", last: true });
    await again.until(() => again.messages.some((message) => message.type === "text" && message.last === true));
    const transcript = (llm.calls.at(-1) ?? []).map((message) => message.content).join("\n");
    assert.match(transcript, /My name is Meena/);
    assert.match(transcript, /You said: My name is Meena/);
    second.close();
  } finally {
    await close();
  }
});

function setup(sessionId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "setup",
    sessionId,
    callSid: `CA-${sessionId}`,
    from: "+15555550123",
    to: "+15555550999",
    direction: "inbound",
    customParameters: {},
    ...extra,
  };
}

function wsSend(ws: WebSocket, message: Record<string, unknown>): void {
  ws.send(JSON.stringify(message));
}

function abortError(): Error {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

async function listen(
  llm: LlmClient,
  options: { graceMs?: number; perNumber?: string; config?: Partial<Config> } = {},
): Promise<{ port: number; close: () => Promise<void>; logs: string[] }> {
  const logs: string[] = [];
  const app = createServer({
    config: { ...testConfig(options.perNumber), ...options.config },
    llm,
    log: (line) => logs.push(line),
    reconnectGraceMs: options.graceMs,
  });
  await new Promise<void>((resolve) => {
    app.server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = app.server.address() as AddressInfo;
  return { port: address.port, close: () => closeQuietly(app), logs };
}

function testConfig(perNumber = "5"): Config {
  return loadConfig({
    PORT: "0",
    NVIDIA_API_KEY: "test",
    ELEVENLABS_VOICE_ID: "ABCDEFGHIJKLMNOPQRST",
    TWILIO_AUTH_TOKEN: "",
    MAX_CALLS_PER_NUMBER_PER_HOUR: "20",
    MAX_CONCURRENT_CALLS: "10",
    MAX_CONCURRENT_PER_NUMBER: perNumber,
    MAX_CALL_MINUTES: "0",
  });
}

function openSocket(port: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

async function closeQuietly(app: YaiServer): Promise<void> {
  await app.close().catch(() => undefined);
}

test("Relay gap events bypass a busy stream, exclude greetings and count each turn once", async (t) => {
  const { port, close, logs } = await listen(new ScriptedLlm());
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-measure"));
  const info = (name: string, value: boolean) => wsSend(ws, { type: "info", name, value });
  wsSend(ws, { type: "info", name: "clientSpeaking", value: { unexpected: "private" } });
  wsSend(ws, { type: "debug", name: "private", value: "private" });
  wsSend(ws, { type: "agentSpeaking", value: "on" });
  info("agentSpeaking", false);
  info("clientSpeaking", true);
  info("clientSpeaking", false);
  wsSend(ws, { type: "prompt", voicePrompt: "SLOW story", last: true });
  await inbox.until(() => inbox.texts().length > 0);
  info("agentSpeaking", true);
  info("agentSpeaking", true);
  wsSend(ws, { type: "interrupt", utteranceUntilInterrupt: "private" });
  wsSend(ws, { type: "prompt", voicePrompt: "hello again", last: true });
  await inbox.until(() => inbox.texts().some(s => s.includes("again")));
  const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  assert.equal(health.relayGap.samples, 1);
  assert.deepEqual(health.speakerEvents, {
    clientStart: 1, clientStop: 1, agentStart: 3, agentStop: 1, unparsed: 1, other: 1,
  });
  assert.doesNotMatch(JSON.stringify(health), /private/);
  assert.ok(Number.isFinite(health.relayGap.p50Ms));
  assert.equal(logs.filter(line => line.includes("gapMs=")).length, 1);
  assert.ok(!logs.join("").includes("private"));
  ws.close();
});

test("a stalled model returns a short recovery line and the next turn still works", async (t) => {
  let calls = 0;
  const llm: LlmClient = {
    async *stream(_messages, signal) {
      if (++calls === 1) {
        await new Promise<void>((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      }
      yield "I'm back";
    },
  };
  const { port, close, logs } = await listen(llm, { config: { modelIdleTimeoutMs: 60 } });
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-stall"));
  wsSend(ws, { type: "prompt", voicePrompt: "hi", last: true });
  await inbox.until(() => inbox.texts().length > 0);
  assert.match(inbox.texts()[0], /say that again/);
  assert.ok(logs.some(line => line.includes("idle timeout")));
  wsSend(ws, { type: "prompt", voicePrompt: "hello", last: true });
  await inbox.until(() => inbox.texts().includes("I'm back"));
  const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  assert.equal(health.failedTurns, 1);
  assert.equal(health.turns, 1);
  assert.equal(health.relayGap.p95Ms, null);
  ws.close();
});

test("follow mode switches the recognizer and TTS together for browser calls", async (t) => {
  const { port, close } = await listen(new ScriptedLlm(), { config: { multilingualStt: false } });
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-follow", { from: "client:owner" }));
  wsSend(ws, { type: "prompt", voicePrompt: "hello", last: true });
  await inbox.until(() => inbox.texts().length > 0);
  const language = inbox.messages.find(m => m.type === "language");
  assert.equal(language?.ttsLanguage, "en-US");
  assert.equal(language?.transcriptionLanguage, "en-US");
  ws.close();
});

async function dial(port: number, from: string, callSid: string) {
  const response = await fetch(`http://127.0.0.1:${port}/voice`, {
    method: "POST", body: new URLSearchParams({ From: from, CallSid: callSid }),
  });
  assert.equal(response.status, 200);
  return response.text();
}

async function finishSocket(ws: WebSocket) {
  await new Promise<void>((resolve) => {
    ws.once("close", () => resolve());
    ws.close();
  });
}

for (const from of ["client:owner", "+15550102030"]) {
  test(`immediate ${from.startsWith("client:") ? "browser" : "phone"} redial gets fresh memory and still spends an hourly slot`, async (t) => {
    const llm = new ScriptedLlm();
    const { port, close, logs } = await listen(llm, {
      graceMs: 15_000, perNumber: "1", config: { maxCallsPerNumberPerHour: 2, maxConcurrentCalls: 1 },
    });
    t.after(close);
    assert.match(await dial(port, from, "CA-A"), /ConversationRelay/);
    // A reserved call still waiting for setup cannot be displaced.
    assert.match(await dial(port, from, "CA-pending"), /Hangup/);
    const states = async () => (await (await fetch(`http://127.0.0.1:${port}/health`)).json()).callStates;
    assert.deepEqual(await states(), { connected: 0, pending: 1, reconnecting: 0 });
    const first = await openSocket(port);
    const inbox = new Inbox(first);
    wsSend(first, setup("VX-A", { from, callSid: "CA-A" }));
    wsSend(first, { type: "prompt", voicePrompt: "My name is Mali", last: true });
    await inbox.until(() => inbox.texts().some(text => text.includes("Mali")));
    assert.match(await dial(port, from, "CA-overlap"), /Hangup/);
    assert.deepEqual(await states(), { connected: 1, pending: 0, reconnecting: 0 });
    await finishSocket(first);
    assert.deepEqual(await states(), { connected: 0, pending: 0, reconnecting: 1 });

    assert.match(await dial(port, from, "CA-B"), /ConversationRelay/);
    assert.match(await dial(port, from, "CA-B"), /ConversationRelay/);
    const second = await openSocket(port);
    const again = new Inbox(second);
    wsSend(second, setup("VX-B", { from, callSid: "CA-B" }));
    wsSend(second, { type: "prompt", voicePrompt: "What is my name?", last: true });
    await again.until(() => again.texts().some(text => text.includes("name")));
    assert.doesNotMatch(JSON.stringify(llm.calls.at(-1)), /Mali/);
    await finishSocket(second);
    assert.match(await dial(port, from, "CA-C"), /Hangup/);
    assert.ok(logs.some(line => line.includes("too many times this hour")));

    // Refusing a new call must leave a genuine same-session reconnect intact.
    const reconnect = await openSocket(port);
    const restored = new Inbox(reconnect);
    wsSend(reconnect, setup("VX-B", { from, callSid: "CA-B", connectionType: "reconnect" }));
    wsSend(reconnect, { type: "prompt", voicePrompt: "Continue", last: true });
    await restored.until(() => restored.texts().some(text => text.includes("Continue")));
    assert.match(JSON.stringify(llm.calls.at(-1)), /What is my name/);
    await finishSocket(reconnect);
  });
}

async function promptTurn(ws: WebSocket, inbox: Inbox, voicePrompt: string, lang: string) {
  const start = inbox.messages.length;
  wsSend(ws, { type: "prompt", voicePrompt, lang, last: true });
  await inbox.until(() => inbox.messages.slice(start).some(m => m.type === "text" && m.last));
  const frames = inbox.messages.slice(start).filter(m => m.type === "text");
  return { lang: frames[0]?.lang, reply: frames.map(m => m.token).join("") };
}

test("Thai lock resists English STT and model drift, including after reconnect", async t => {
  const calls: ChatMessage[][] = [];
  const llm: LlmClient = {
    async *stream(messages) {
      calls.push(messages);
      if (calls.length === 1) {
        yield "Whoops, ";
        yield "wrong language!";
      } else {
        yield "ยายฟังอยู่จ้ะ";
        yield " English again!";
      }
    },
  };
  const { port, close, logs } = await listen(llm, { graceMs: 1000 });
  t.after(close);
  const first = await openSocket(port);
  const inbox = new Inbox(first);
  const from = "client:owner";
  wsSend(first, setup("VX-th", { from, customParameters: { YaiLanguage: "th", YaiInitial: "th" } }));
  const turn = await promptTurn(first, inbox, "Please speak English", "en-US");
  assert.equal(turn.lang, "th-TH");
  assert.match(turn.reply, /ว่าอีกที/);
  assert.doesNotMatch(turn.reply, /[a-z]/i);
  assert.match(calls[0][1].content, /เอไอ/);
  await finishSocket(first);

  const second = await openSocket(port);
  const again = new Inbox(second);
  wsSend(second, setup("VX-th", { from, connectionType: "reconnect" }));
  const follow = await promptTurn(second, again, "I got the job!", "en-US");
  assert.equal(follow.lang, "th-TH");
  assert.match(follow.reply, /ยายฟังอยู่/);
  assert.doesNotMatch(follow.reply, /[a-z]/i);
  assert.doesNotMatch(JSON.stringify(calls[1]), /Whoops|wrong language/);
  assert.equal(calls[1].at(-2)?.content, turn.reply);
  assert.equal([...inbox.messages, ...again.messages].some(m => m.type === "language"), false);
  assert.ok(logs.some(line => line.includes("filtered reply language lang=th fallback=true")));
  assert.doesNotMatch(logs.join(""), /Whoops|English again|Please speak English/);
  second.close();
});

test("English lock removes split endearments before playback and memory", async t => {
  const calls: ChatMessage[][] = [];
  const llm: LlmClient = {
    async *stream(messages) {
      calls.push(messages);
      yield "Tell me more";
      yield ", lo";
      yield "ok-";
      yield "oei";
      yield " ลูกเอ๋ย";
      yield ".";
    },
  };
  const { port, close } = await listen(llm);
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-en", { from: "client:owner", customParameters: { YaiLanguage: "en" } }));
  for (const text of ["หนูชื่อมาลี", "พูดไทยนะ"]) {
    const turn = await promptTurn(ws, inbox, text, "th-TH");
    assert.equal(turn.lang, "en-US");
    assert.equal(turn.reply, "Tell me more.");
    assert.doesNotMatch(turn.reply, /look|oei|[ก-๛]/i);
  }
  assert.match(calls[0][1].content, /AI grandma/);
  assert.doesNotMatch(JSON.stringify(calls[1].filter(m => m.role !== "user")), /look-oei|[ก-๛]/i);
  assert.equal(inbox.messages.some(m => m.type === "language"), false);
  ws.close();
});

test("a phone call stays in Thai over an English brand, OK and digits, then switches on request", async t => {
  const llm: LlmClient = {
    async *stream(messages) {
      yield messages[0].content.includes("เอไอ") ? "ดีใจด้วยจ้ะ" : "I'm happy for you.";
    },
  };
  const { port, close } = await listen(llm);
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-auto", { customParameters: { YaiLanguage: "auto", YaiInitial: "en" } }));
  for (const text of ["ยาย หนูได้งานใหม่แล้ว", "OK", "Google", "123", "หนูทำงานที่ Microsoft Office"]) {
    assert.deepEqual(await promptTurn(ws, inbox, text, "en-US"), { lang: "th-TH", reply: "ดีใจด้วยจ้ะ" });
  }
  assert.equal((await promptTurn(ws, inbox, "ขอคุยภาษาอังกฤษ", "th-TH")).lang, "en-US");
  assert.equal((await promptTurn(ws, inbox, "อืม", "th-TH")).lang, "en-US");
  assert.equal((await promptTurn(ws, inbox, "Thai please", "en-US")).lang, "th-TH");
  assert.deepEqual(inbox.messages.filter(m => m.type === "language").map(m => m.ttsLanguage),
    ["th-TH", "en-US", "th-TH"]);
  ws.close();
});

test("multi STT mode omits transcriptionLanguage on switch and setup triggers LLM warmup", async t => {
  let warmups = 0;
  const llm: LlmClient = {
    warmup() {
      warmups += 1;
    },
    async *stream() {
      yield "ดีจ้ะ";
    },
  };
  const { port, close } = await listen(llm, { config: { multilingualStt: true } });
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-multi"));
  await promptTurn(ws, inbox, "สวัสดียาย", "th-TH");
  assert.equal(warmups, 1);
  const langFrame = inbox.messages.find((m) => m.type === "language");
  assert.equal(langFrame?.ttsLanguage, "th-TH");
  assert.equal(langFrame?.transcriptionLanguage, undefined);
  ws.close();
});

test("interrupt injects a one-turn barge-in cue and /health tracks interrupts, switches, and bangkokPeriod", async t => {
  const llm = new ScriptedLlm();
  const { port, close } = await listen(llm);
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-npc-metrics"));

  await promptTurn(ws, inbox, "Hello Grandma", "en-US");
  wsSend(ws, { type: "interrupt", utteranceUntilInterrupt: "You said:", durationUntilInterruptMs: 400 });
  await promptTurn(ws, inbox, "Actually it is Thursday!", "en-US");
  await promptTurn(ws, inbox, "ยาย คุยภาษาไทยกันนะ", "th-TH");

  assert.doesNotMatch(llm.calls[0]?.[0]?.content ?? "", /jumped in mid-sentence/);
  assert.match(llm.calls[1]?.[0]?.content ?? "", /jumped in mid-sentence/);
  assert.doesNotMatch(llm.calls[2]?.[0]?.content ?? "", /พูดแทรก/);

  const res = await fetch(`http://127.0.0.1:${port}/health`);
  const body = (await res.json()) as {
    bangkokPeriod: string;
    interrupts: number;
    languageSwitches: number;
  };
  assert.match(body.bangkokPeriod, /^(?:early_morning|late_morning|afternoon|sunset|evening|late_night)$/);
  assert.equal(body.interrupts, 1);
  assert.equal(body.languageSwitches, 1);
  ws.close();
});

test("switching to Thai with Google STT omits unsupported hints", async t => {
  const { port, close } = await listen(new ScriptedLlm(), { config: { sttProviderTh: "Google" } });
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-google-th"));
  await promptTurn(ws, inbox, "ยาย คุยภาษาไทยกันนะ", "th-TH");
  const langFrame = inbox.messages.find((m) => m.type === "language");
  assert.equal(langFrame?.ttsLanguage, "th-TH");
  assert.equal(langFrame?.transcriptionLanguage, "th-TH");
  assert.equal(langFrame?.hints, undefined);
  ws.close();
});

test("DTMF 1 and 2 switch language reliably even from a fixed mode or English lock", async t => {
  const seenRoles: string[] = [];
  const llm: LlmClient = {
    async *stream(messages) {
      seenRoles.push(messages.at(-1)?.role ?? "none");
      yield messages[0].content.includes("เอไอ") ? "จ้าลูก" : "Sure dear.";
    },
  };
  const { port, close } = await listen(llm, { config: { sttProviderTh: "Google" } });
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-dtmf", { from: "client:owner", customParameters: { YaiLanguage: "th" } }));
  await promptTurn(ws, inbox, "สวัสดีครับ", "th-TH");

  // Press 2 -> English (sticks even though call started in fixed th, survives trailing interrupt, and auto-recaps)
  const beforeEn = inbox.messages.length;
  wsSend(ws, { type: "dtmf", digit: "2" });
  wsSend(ws, { type: "interrupt", utteranceUntilInterrupt: "สวัสดี", durationUntilInterruptMs: 300 });
  await inbox.until(() =>
    inbox.messages.slice(beforeEn).some((m) => m.type === "language" && m.ttsLanguage === "en-US") &&
    inbox.messages.slice(beforeEn).some((m) => m.type === "text" && m.last === true));
  const enReply = inbox.messages.slice(beforeEn).filter((m) => m.type === "text").map((m) => String(m.token ?? "")).join("");
  assert.match(enReply, /English/);
  assert.match(enReply, /Sure dear\./);
  assert.equal(seenRoles.every((role) => role === "user"), true);
  const toEn = inbox.messages.find((m) => m.type === "language" && m.ttsLanguage === "en-US");
  assert.equal(toEn?.transcriptionLanguage, "en-US");
  assert.equal((await promptTurn(ws, inbox, "How are you?", "en-US")).lang, "en-US");

  // Press 1 -> Thai (escapes English lock cleanly with Google STT, no hints, and auto-recaps in Thai)
  const beforeTh = inbox.messages.length;
  wsSend(ws, { type: "dtmf", digit: "1" });
  await inbox.until(() =>
    inbox.messages.slice(beforeTh).some((m) => m.type === "language" && m.ttsLanguage === "th-TH") &&
    inbox.messages.slice(beforeTh).some((m) => m.type === "text" && m.last === true));
  const thReply = inbox.messages.slice(beforeTh).filter((m) => m.type === "text").map((m) => String(m.token ?? "")).join("");
  assert.match(thReply, /กลับมา/);
  assert.match(thReply, /จ้าลูก/);
  assert.equal(seenRoles.every((role) => role === "user"), true);
  const toTh = inbox.messages.find((m) => m.type === "language" && m.ttsLanguage === "th-TH");
  assert.equal(toTh?.transcriptionLanguage, "th-TH");
  assert.equal(toTh?.hints, undefined);
  assert.equal((await promptTurn(ws, inbox, "สบายดี", "th-TH")).lang, "th-TH");
  ws.close();
});

test("mid-word Thai SSE fragments are buffered into a single complete utterance", async t => {
  const llm: LlmClient = {
    async *stream() {
      yield "แ";
      yield "หม เจ้าแชตจีพีทีนี่ก็เก่งนะ แต่บาง";
      yield "ทีก็ดื้อเหมือนกันเนอะ แล้วนี่แก้ได้ยังล่ะจ๊ะ";
    },
  };
  const { port, close } = await listen(llm, { config: { sttProviderTh: "Google" } });
  t.after(close);
  const ws = await openSocket(port);
  const inbox = new Inbox(ws);
  wsSend(ws, setup("VX-th-buffer", { from: "client:owner", customParameters: { YaiLanguage: "th" } }));
  const turn = await promptTurn(ws, inbox, "ยายว่าไง", "th-TH");
  assert.equal(turn.lang, "th-TH");
  assert.equal(turn.reply, "แหม เจ้าแชตจีพีทีนี่ก็เก่งนะ แต่บางทีก็ดื้อเหมือนกันเนอะ แล้วนี่แก้ได้ยังล่ะจ๊ะ");
  const textFrames = inbox.messages.filter((m) => m.type === "text");
  assert.equal(textFrames.length, 1);
  assert.equal(textFrames[0]?.last, true);
  ws.close();
});

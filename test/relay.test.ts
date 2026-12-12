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
    assert.equal(language?.ttsLanguage, "en-US");
    assert.equal(language?.transcriptionLanguage, "en-US");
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
    assert.match(inbox.texts().join(""), /กินข้าว/);
    assert.match(llm.calls[1]?.map((message) => message.content).join("\n") ?? "", /Hello, it is Meena/);
    assert.ok(logs.some((line) => line.includes("avgFirstSpoken=")));
    ws.close();
  } finally {
    await close();
  }
});

test("an interrupt keeps the heard words and drops the rest of the reply", async () => {
  const llm = new ScriptedLlm();
  const { port, close } = await listen(llm);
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
    ws.close();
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

async function listen(llm: LlmClient): Promise<{ port: number; close: () => Promise<void>; logs: string[] }> {
  const logs: string[] = [];
  const app = createServer({
    config: testConfig(),
    llm,
    log: (line) => logs.push(line),
  });
  await new Promise<void>((resolve) => {
    app.server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = app.server.address() as AddressInfo;
  return { port: address.port, close: () => closeQuietly(app), logs };
}

function testConfig(): Config {
  return loadConfig({
    PORT: "0",
    NVIDIA_API_KEY: "test",
    ELEVENLABS_VOICE_ID: "ABCDEFGHIJKLMNOPQRST",
    TWILIO_AUTH_TOKEN: "",
    MAX_CALLS_PER_NUMBER_PER_HOUR: "20",
    MAX_CONCURRENT_CALLS: "10",
    MAX_CONCURRENT_PER_NUMBER: "5",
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

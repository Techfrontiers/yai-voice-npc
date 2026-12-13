import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { setImmediate as nextTick } from "node:timers/promises";
import test, { type TestContext } from "node:test";
import type { WebSocket } from "ws";
import { loadConfig } from "../src/config.js";
import { closingPrompt, isFarewell, quickReply } from "../src/farewell.js";
import { LatencyTracker } from "../src/latency.js";
import type { ChatMessage, LlmClient } from "../src/llm.js";
import { goodbyeLine } from "../src/persona.js";
import { attachRelay } from "../src/relay.js";

test("only a standalone, explicit goodbye ends the call", () => {
  for (const phrase of [
    "แค่นี้นะ", "งั้นแค่นี้ก่อนนะยาย", "ขอบคุณนะยาย แค่นี้ก่อนค่ะ", "แค่นี้ก่อน",
    "หนูจะวางสายแล้วนะ", "ยาย หนูขอวางก่อนนะคะ", "ไปนอนก่อนนะยาย", "วางสายเลย", "บ๊ายบายจ้า",
    "Bye, grandma!", "Thank you, Yai. Good night.", "I have to go now.", "I'm going to hang up.",
    "Okay, that's all for now.", "Please end the call", "Bye-bye!",
  ]) assert.equal(isFarewell(phrase), true, phrase);
  for (const phrase of [
    "อย่าเพิ่งวางสายนะยาย", "ยังไม่วางสาย", "หนูบอกเพื่อนว่าแค่นี้นะ", "วางสายยังไง", "แค่นี้เอง",
    "แค่นี้นะ แต่เดี๋ยวก่อน", "แค่นี้เหรอ", "ขอบคุณนะ", "พรุ่งนี้ไปนอนก่อนได้ไหม", "ยายวางสายไหม",
    "Can I hang up?", "Don't hang up", "I said goodbye yesterday", "Bye, but one more thing",
    "Thanks", "That's all I wanted to ask about that job", "I have to go to work tomorrow",
  ]) assert.equal(isFarewell(phrase), false, phrase);
  assert.doesNotMatch(closingPrompt("th"), /[a-z]/i);
  assert.doesNotMatch(closingPrompt("en"), /[ก-๛]/);
  assert.equal(quickReply("ยายได้ยินหนูไหม หนูมีเรื่องจะเล่า", "th"), undefined);
});

async function line(t: TestContext, lang: "th" | "en" = "th", model?: LlmClient) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const tick = (ms: number) => t.mock.timers.tick(ms);
  const frames: Array<{type: string; token?: string; last?: boolean; handoffData?: string}> = [];
  const requests: ChatMessage[][] = [];
  const logs: string[] = [];
  const ws = Object.assign(new EventEmitter(), {
    OPEN: 1, readyState: 1,
    send(data: string) { frames.push(JSON.parse(data)); },
    close() { this.readyState = 3; ws.emit("close"); },
  });
  const llm: LlmClient = {
    async *stream(messages, signal) {
      requests.push(messages);
      if (model) yield* model.stream(messages, signal);
      else if (messages[0].content === closingPrompt(lang)) {
        yield lang === "th" ? "พรุ่งนี้มีสัมภาษณ์ " : "Your interview is tomorrow. ";
        yield lang === "th" ? "เตรียมเอกสารคืนนี้นะ โชคดีจ้ะ" : "Get your papers ready. Good luck!";
      } else yield lang === "th" ? "ยายฟังอยู่จ้ะ" : "I'm listening.";
    },
  };
  attachRelay(ws as unknown as WebSocket, {
    config: loadConfig({ MAX_CALL_MINUTES: "0" }), tracker: new LatencyTracker(), llm,
    calls: new Map(), log: l => logs.push(l), onAdopt: () => true, onRelease: () => {},
  });
  const input = (data: object) => ws.emit("message", JSON.stringify(data));
  const mark = (name: string, value: boolean) => input({ type: "info", name, value });
  const prompt = async (voicePrompt: string, last = true) => {
    input({ type: "prompt", voicePrompt, last });
    await nextTick();
  };
  const played = () => { mark("agentSpeaking", true); mark("agentSpeaking", false); };
  input({ type: "setup", from: "client:owner", callSid: "test", customParameters: { YaiLanguage: lang } });
  await nextTick();
  const ends = () => frames.filter(f => f.type === "end").length;
  return { frames, requests, logs, input, prompt, played, mark, tick, ends, ws };
}

for (const lang of ["th", "en"] as const) {
  test(`${lang} recap uses call context once and leaves four seconds after playback`, async t => {
    const c = await line(t, lang);
    const story = lang === "th" ? "หนูมีสัมภาษณ์พรุ่งนี้ จะเตรียมเอกสารคืนนี้" : "My interview is tomorrow. I'll pack my papers tonight.";
    const bye = lang === "th" ? "แค่นี้ก่อนนะยาย" : "Goodbye, grandma.";
    await c.prompt(story);
    c.played();
    await c.prompt(bye, false);
    assert.equal(c.requests.length, 1);
    await c.prompt(bye);
    assert.equal(c.requests.length, 2);
    const request = c.requests[1];
    assert.equal(request[0].content, closingPrompt(lang));
    assert.ok(request.some(m => m.role === "user" && m.content === story));
    assert.equal(request.at(-1)?.content, bye);
    assert.ok(!c.logs.join("").includes(story));
    assert.equal(c.frames.at(-1)?.last, true);
    c.mark("agentSpeaking", true);
    c.tick(7000);
    assert.equal(c.ends(), 0);
    c.mark("agentSpeaking", false);
    c.tick(3999);
    assert.equal(c.ends(), 0);
    c.tick(1);
    assert.equal(c.ends(), 1);
    c.tick(60000);
    assert.equal(c.ends(), 1);
    assert.equal(c.frames.at(-1)?.type, "end");
    assert.equal(c.ws.readyState, 3);
  });
}

test("new speech cancels hangup before the transcript arrives and retains memory", async t => {
  const c = await line(t);
  await c.prompt("หนูชื่อมาลี");
  await c.prompt("หนูจะวางสายแล้วนะ");
  c.played();
  c.tick(3900);
  c.mark("clientSpeaking", true);
  c.tick(2000);
  await c.prompt("เดี๋ยวก่อน ยังไม่วางนะยาย");
  c.tick(21000);
  assert.equal(c.ends(), 0);
  assert.notEqual(c.requests.at(-1)?.[0].content, closingPrompt("th"));
  assert.match(JSON.stringify(c.requests.at(-1)), /มาลี/);
});

test("a final acknowledgement resets the grace period without a second recap", async t => {
  const c = await line(t);
  await c.prompt("หนูมีสัมภาษณ์พรุ่งนี้");
  await c.prompt("แค่นี้นะ");
  c.played();
  c.tick(3500);
  c.mark("clientSpeaking", true);
  await c.prompt("ขอบคุณนะยาย");
  c.tick(3999);
  assert.equal(c.ends(), 0);
  assert.equal(c.requests.length, 2);
  c.tick(1);
  assert.equal(c.ends(), 1);
});

test("an interrupt cancels the close, including on a direct first-turn goodbye", async t => {
  const c = await line(t);
  await c.prompt("แค่นี้นะ");
  assert.equal(c.requests.length, 0);
  assert.equal(c.frames[0].token, goodbyeLine("th"));
  c.input({ type: "interrupt", utteranceUntilInterrupt: "ยายวาง" });
  c.played();
  c.tick(21000);
  assert.equal(c.ends(), 0);
  await c.prompt("เดี๋ยวลูกขอเล่าอีกเรื่อง");
  assert.doesNotMatch(JSON.stringify(c.requests[0]), /ดูแลตัวเอง/);
});

test("missing playback markers and failed recap use a bounded, warm exit", async t => {
  const c = await line(t, "en", { async *stream() { throw new Error("model unavailable"); } });
  await c.prompt("Can you hear me?");
  assert.equal(c.requests.length, 0);
  await c.prompt("I have to go now");
  assert.equal(c.frames.at(-1)?.token, goodbyeLine("en"));
  c.tick(19999);
  assert.equal(c.ends(), 0);
  c.tick(1);
  assert.equal(c.ends(), 1);
});

test("a stale model request is cancelled when the caller continues before first text", async t => {
  let aborted = false;
  const c = await line(t, "th", { async *stream(messages, signal) {
    if (messages.at(-1)?.content === "ยังเล่าไม่จบ") {
      await new Promise<void>(resolve => signal.addEventListener("abort", () => { aborted = true; resolve(); }, { once: true }));
      yield "ตอบเก่า";
    } else yield "ตอบใหม่";
  } });
  await c.prompt("ยังเล่าไม่จบ");
  await c.prompt("ขอเล่าต่ออีกนิด");
  assert.equal(aborted, true);
  assert.equal(c.frames.map(f => f.token).join(""), "ตอบใหม่");
  assert.match(JSON.stringify(c.requests[1]), /ยังเล่าไม่จบ/);
});

test("no caller present means a nudge and safe goodbye, no replay of private history", async t => {
  const c = await line(t);
  await c.prompt("ยายได้ยินหนูไหม");
  c.tick(30000);
  assert.match(c.frames.at(-1)?.token ?? "", /ยังอยู่ไหม/);
  c.tick(25000);
  assert.equal(c.frames.at(-1)?.token, goodbyeLine("th"));
  assert.equal(c.requests.length, 0);
  c.played();
  c.tick(4000);
  assert.equal(c.ends(), 1);
});

import assert from "node:assert/strict";
import test from "node:test";
import { Session } from "../src/session.js";

test("a finished reply is remembered, and an interrupt keeps only what was heard", () => {
  const session = new Session("th", "สวัสดีจ้า");
  session.noteUser("หนูชื่อมีนา");
  session.commitAssistant("มีนากินข้าวยังลูกเอ๋ย");
  session.hearOnly("มีนากินข้าว");

  assert.deepEqual(
    session.history.map((turn) => turn.content),
    ["สวัสดีจ้า", "หนูชื่อมีนา", "มีนากินข้าว"],
  );
});

test("an interrupt during generation stores the heard fragment and not the unspoken tail", () => {
  const session = new Session("en", "Hello");
  session.noteUser("Tell me a long story");
  session.hearOnly("Heard this.");

  const messages = session.messagesForModel("system");
  assert.equal(messages.at(-1)?.content, "Heard this.");
  assert.equal(messages.some((message) => message.content.includes("unspoken")), false);
});

test("an empty interrupt drops a reply the caller never heard", () => {
  const session = new Session("en", "Hello");
  session.noteUser("Tell me a story");
  session.commitAssistant("Once upon a time there was a very long tale");
  session.hearOnly("");

  assert.deepEqual(
    session.history.map((turn) => turn.content),
    ["Hello", "Tell me a story"],
  );
});

test("the model sees the greeting and earlier turns", () => {
  const session = new Session("en", "สวัสดีจ้า");
  session.noteUser("My name is Meena");
  session.commitAssistant("Meena, look-oei, have you eaten?");
  const messages = session.messagesForModel("be yai");
  assert.deepEqual(messages[0], { role: "system", content: "be yai" });
  assert.equal(messages[1]?.content, "สวัสดีจ้า");
  assert.match(messages.map((message) => message.content).join("\n"), /My name is Meena/);
});

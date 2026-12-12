import assert from "node:assert/strict";
import test from "node:test";
import { bcp47, detectCallerLanguage } from "../src/language.js";

test("Thai script is Thai even when the recognizer label says English", () => {
  assert.equal(detectCallerLanguage("กินข้าวยังลูก", "en-US", "en"), "th");
  assert.equal(bcp47("th"), "th-TH");
});

test("a Latin sentence is English even when the session started in Thai", () => {
  assert.equal(detectCallerLanguage("Have you eaten yet?", "th-TH", "th"), "en");
  assert.equal(bcp47("en"), "en-US");
});

test("Conversation Relay language hints are used when the transcript has no letters", () => {
  assert.equal(detectCallerLanguage("123", "en", "th"), "en");
  assert.equal(detectCallerLanguage("...", "th-TH", "en"), "th");
});

test("a short sound that is neither language does not flip the call", () => {
  assert.equal(detectCallerLanguage("อ", undefined, "th"), "th");
  assert.equal(detectCallerLanguage("ok", "multi", "en"), "en");
  assert.equal(detectCallerLanguage("1", "multi", "th"), "th");
});

test("mixed text follows whichever script is heavier", () => {
  assert.equal(detectCallerLanguage("hello กินข้าวหรือยังวันนี้", "en-US", "en"), "th");
  assert.equal(detectCallerLanguage("I already ate rice กินแล้ว", "th-TH", "th"), "en");
});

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

test("Conversation Relay labels alone never switch language", () => {
  assert.equal(detectCallerLanguage("123", "en", "th"), "th");
  assert.equal(detectCallerLanguage("...", "th-TH", "en"), "en");
});

test("a short sound that is neither language does not flip the call", () => {
  assert.equal(detectCallerLanguage("อ", undefined, "th"), "th");
  assert.equal(detectCallerLanguage("ok", "multi", "en"), "en");
  assert.equal(detectCallerLanguage("1", "multi", "th"), "th");
});

test("mixed sentences follow conversational words rather than the longest name", () => {
  assert.equal(detectCallerLanguage("hello กินข้าวหรือยังวันนี้", "en-US", "en"), "th");
  assert.equal(detectCallerLanguage("I already ate rice กินแล้ว", "th-TH", "th"), "en");
});

test("a Thai conversation survives brands, names, digits and misleading STT hints", () => {
  for (const text of ["OK", "yes", "Thank you!", "yes please", "Google", "Spotify", "Taylor Swift", "123", "หนูทำงานที่ Microsoft Office",
    "ไป Central World มา", "ยายรู้จัก ChatGPT ไหม", "หนูกำลังเรียนภาษาอังกฤษ", "ไม่ต้องพูดอังกฤษ", "hello"]) {
    assert.equal(detectCallerLanguage(text, "en-US", "th"), "th", text);
  }
  for (const text of ["อืม", "โอเค", "ครับ", "123", "OK"]) {
    assert.equal(detectCallerLanguage(text, "th-TH", "en"), "en", text);
  }
});

test("auto mode accepts deliberate switches and clear sentences", () => {
  for (const text of ["พูดอังกฤษหน่อย", "ขอคุยภาษาอังกฤษ", "I got the job!", "English please", "What name did I give you?"]) {
    assert.equal(detectCallerLanguage(text, "th-TH", "th"), "en", text);
  }
  for (const text of ["พูดไทย", "Thai, please", "Can we speak Thai?", "วันนี้หนูได้งานใหม่"]) {
    assert.equal(detectCallerLanguage(text, "en-US", "en"), "th", text);
  }
  assert.equal(detectCallerLanguage("Hello", "multi", "th", true), "en");
});

test("natural demo switch requests work while negations stay in the current language", () => {
  for (const text of [
    "ยาย ลองพูดภาษาอังกฤษให้กรรมการฟังหน่อยสิ",
    "ยาย ทักทายกรรมการเป็นภาษาอังกฤษหน่อย",
    "คุณยาย ช่วยพูดภาษาอังกฤษให้ฟังหน่อยได้ไหม",
  ]) {
    assert.equal(detectCallerLanguage(text, "th-TH", "th"), "en", text);
  }
  assert.equal(detectCallerLanguage("Grandma, can you say hi in Thai?", "en-US", "en"), "th");
  for (const text of ["ไม่ต้องพูดภาษาอังกฤษให้ฟัง", "อย่าพูดอังกฤษ", "หนูกำลังเรียนภาษาอังกฤษ"]) {
    assert.equal(detectCallerLanguage(text, "th-TH", "th"), "th", text);
  }
  assert.equal(detectCallerLanguage("Don't speak Thai", "en-US", "en"), "en");
});

import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_GREETING, HINTS, busyLine, fallbackLine, goodbyeLine, silenceNudge, systemPrompt } from "../src/persona.js";
import { ReplyLanguage } from "../src/replyLanguage.js";
import { bangkokHour, bangkokScene } from "../src/world.js";

test("greetings, voice prompts and fixed lines each speak one language", () => {
  const thai = systemPrompt("th");
  const english = systemPrompt("en");
  assert.match(thai, /เอไอ/);
  assert.match(thai, /เฉพาะสิ่งที่เขาเล่าในสายนี้/);
  assert.match(thai, /ห้ามใช้ ครับ/);
  assert.match(english, /AI grandma/);
  assert.match(english, /only what the caller told you in this call/);
  assert.match(english, /story from when you were little/);
  assert.match(DEFAULT_GREETING.en, /AI/);
  assert.match(DEFAULT_GREETING.th, /เอไอ/);
  for (const lang of ["th", "en"] as const) {
    for (const line of [systemPrompt(lang), DEFAULT_GREETING[lang], HINTS[lang], fallbackLine(lang),
      busyLine(lang), silenceNudge(lang), goodbyeLine(lang)]) {
      assert.doesNotMatch(line, lang === "en" ? /[ก-๛]|look.oei/i : /[a-z]/i);
    }
  }
});

test("English guards work at every chunk boundary without holding a whole sentence", () => {
  for (const word of ["look-oei", "Look Oei", "luuk-oey", "ลูกเอ๋ย"]) {
    for (let split = 0; split <= word.length; split++) {
      const filter = new ReplyLanguage("en");
      assert.equal(filter.push("I'm listening."), "I'm listening.");
      const rest = filter.push(word.slice(0, split)) + filter.push(word.slice(split)) + filter.push("", true);
      assert.equal(rest, "");
      assert.ok(filter.filtered);
    }
  }
  for (const sentence of ["Look at you!", "Hello, Mali.", "Take a look", "Lovely to hear from you."]) {
    const filter = new ReplyLanguage("en");
    assert.equal([...sentence].map(letter => filter.push(letter)).join("") + filter.push("", true), sentence);
    assert.equal(filter.filtered, false);
  }
});

test("both personas encourage one relevant follow-up and leave room to listen", () => {
  const thai = systemPrompt("th");
  assert.match(thai, /ถามต่อ.*หนึ่งคำถาม/);
  assert.match(thai, /ไม่ถามซ้ำ/);
  assert.match(thai, /แค่อยากให้ฟัง/);
  assert.match(thai, /ห้ามชวนคุยเรื่องอาหาร/);

  const english = systemPrompt("en");
  assert.match(english, /one short follow-up question/);
  assert.match(english, /already answered/);
  assert.match(english, /just listen/);
  assert.match(english, /Never bring up food/);
  assert.match(english, /never like a therapist/);
});

test("Bangkok world scenes cover all six periods in pure Thai and English", () => {
  const cases = [
    ["2026-12-13T23:00:00Z", 6, "early_morning"],
    ["2026-12-14T03:00:00Z", 10, "late_morning"],
    ["2026-12-14T07:00:00Z", 14, "afternoon"],
    ["2026-12-14T10:00:00Z", 17, "sunset"],
    ["2026-12-14T13:00:00Z", 20, "evening"],
    ["2026-12-14T18:00:00Z", 1, "late_night"],
  ] as const;
  for (const [iso, expectedHour, expectedPeriod] of cases) {
    const now = new Date(iso);
    assert.equal(bangkokHour(now), expectedHour);
    const th = bangkokScene("th", now);
    const en = bangkokScene("en", now);
    assert.equal(th.period, expectedPeriod);
    assert.equal(en.period, expectedPeriod);
    assert.doesNotMatch(th.cue, /[a-z]/i);
    assert.doesNotMatch(en.cue, /[ก-๛]|look.oei/i);
  }

  const thInterrupted = systemPrompt("th", { interrupted: true });
  const enInterrupted = systemPrompt("en", { interrupted: true });
  assert.match(thInterrupted, /พูดแทรก/);
  assert.doesNotMatch(thInterrupted, /[a-z]/i);
  assert.match(enInterrupted, /jumped in mid-sentence/);
  assert.doesNotMatch(enInterrupted, /[ก-๛]|look.oei/i);
});

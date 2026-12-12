import assert from "node:assert/strict";
import test from "node:test";
import { systemPrompt } from "../src/persona.js";

test("the prompt stays in character and switches language", () => {
  const thai = systemPrompt("th");
  const english = systemPrompt("en");
  assert.match(thai, /grandmother/i);
  assert.match(thai, /ลูกเอ๋ย/);
  assert.match(thai, /Thai/);
  assert.match(english, /look-oei/);
  assert.match(english, /English/);
  assert.match(thai, /Never say you are an AI/);
  assert.match(thai, /did not say it/);
  assert.match(thai, /จ้ะ/);
  assert.match(thai, /ครับ/);
  assert.match(english, /story from when you were little/);
  assert.match(english, /grammatical/);
  assert.equal(english.includes("Reply entirely in natural, warm spoken Thai"), false);
});

import assert from "node:assert/strict";
import test from "node:test";
import { applyEnvText } from "../src/env.js";

test("env text fills missing keys and does not override existing ones", () => {
  const env: NodeJS.ProcessEnv = { NVIDIA_API_KEY: "from-the-shell" };
  applyEnvText(
    `
# comment
NVIDIA_API_KEY=from-the-file
NVIDIA_MODEL="google/gemma-3-4b-it"
ELEVENLABS_VOICE_ID='ABCDEFGHIJKLMNOPQRST'
NOT A LINE
`,
    env,
  );
  assert.equal(env.NVIDIA_API_KEY, "from-the-shell");
  assert.equal(env.NVIDIA_MODEL, "google/gemma-3-4b-it");
  assert.equal(env.ELEVENLABS_VOICE_ID, "ABCDEFGHIJKLMNOPQRST");
});

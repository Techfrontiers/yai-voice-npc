// Exercise the compiled server on an ephemeral loopback port without external calls.
import assert from "node:assert/strict";
import { once } from "node:events";
import { loadConfig, productionProblems } from "../dist/config.js";
import { createServer } from "../dist/server.js";
import { computeTwilioSignature } from "../dist/signature.js";

const config = loadConfig({
  HOST: "127.0.0.1",
  PUBLIC_HTTP_URL: "https://yai.example.com",
  PUBLIC_WS_URL: "wss://yai.example.com/ws",
  TWILIO_AUTH_TOKEN: "offline-test",
  ELEVENLABS_VOICE_ID: "ABCDEFGHIJKLMNOPQRST",
  NVIDIA_API_KEY: "offline-test",
  TWILIO_ACCOUNT_SID: "offline-test",
  TWILIO_API_KEY_SID: "offline-test",
  TWILIO_API_KEY_SECRET: "offline-test",
  TWILIO_TWIML_APP_SID: "offline-test",
  CALL_PAGE_PASSCODE: "offline-test",
});
assert.deepEqual(productionProblems(config), []);
const app = createServer({
  config,
  llm: { stream() { throw new Error("Unexpected model request"); } },
});
app.server.listen(0, config.host);
await once(app.server, "listening");
const origin = "http://127.0.0.1:" + app.server.address().port;
try {
  const health = await fetch(origin + "/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).service, "yai");
  const page = await fetch(origin + "/call");
  assert.match(await page.text(), /src="\/call\/voice\.js"/);
  const sdk = await fetch(origin + "/call/voice.js");
  assert.equal(sdk.status, 200);
  assert.match(await sdk.text(), /Twilio\.Device/);
  const form = { From: "+15550102030", CallSid: "CAoffline" };
  const voice = await fetch(origin + "/voice", {
    method: "POST",
    body: new URLSearchParams(form),
    headers: {
      "X-Twilio-Signature": computeTwilioSignature(config.twilioAuthToken, config.publicHttpUrl + "/voice", form),
    },
  });
  assert.equal(voice.status, 200);
  assert.match(await voice.text(), /<ConversationRelay\s/);
  console.log("Built server passed health, browser SDK and signed voice checks.");
} finally {
  await app.close();
}

import { callLanguage } from "../src/language.js";
import { conversationRelayTwiml } from "../src/twiml.js";
import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config.js";

test("HOST defaults to every interface and the Twilio account SID is optional", () => {
  const config = loadConfig({});
  assert.equal(config.host, "0.0.0.0");
  assert.equal(config.twilioAccountSid, "");
  assert.equal(config.port, 8080);

  const nexnodo = loadConfig({
    HOST: "127.0.0.1",
    PORT: "28100",
    TWILIO_ACCOUNT_SID: "ACxxxxxxxx",
  });
  assert.equal(nexnodo.host, "127.0.0.1");
  assert.equal(nexnodo.port, 28100);
  assert.equal(nexnodo.twilioAccountSid, "ACxxxxxxxx");
});

test("timeout tuning is reversible and invalid values never reach Relay", () => {
  const xml = (ms: string, mode = "") => conversationRelayTwiml(
    loadConfig({ SPEECH_TIMEOUT_MS: ms, RELAY_STT_MODE: mode }), callLanguage("client:owner"),
  );
  for (const ms of ["", "0", "599", "600.5", "5001", "abc"]) {
    assert.match(xml(ms), /speechTimeout="1000"/);
  }
  assert.match(xml("600"), /speechTimeout="600"/);
  assert.match(xml("1000"), /transcriptionLanguage="th-TH"/);
  assert.match(xml("1000", "multi"), /transcriptionLanguage="multi"/);
  assert.match(xml("1000"), /speechTimeout="1000"/);
  assert.match(xml("5000"), /speechTimeout="5000"/);
  assert.doesNotMatch(xml("provider"), /speechTimeout=/);
  assert.match(xml("provider"), /events="speaker-events"/);
  assert.match(xml("600"), /transcriptionLanguage="th-TH"/);
  assert.equal(loadConfig({ MODEL_IDLE_TIMEOUT_MS: "-1" }).modelIdleTimeoutMs, 4500);

  const usPhone = conversationRelayTwiml(loadConfig({}), callLanguage("+15550102030"));
  assert.match(usPhone, /transcriptionLanguage="en-US"/);
  assert.match(usPhone, /transcriptionProvider="Deepgram"/);
  assert.match(usPhone, /speechModel="nova-3-general"/);
  const thPhone = conversationRelayTwiml(loadConfig({}), callLanguage("+66812345678"));
  assert.match(thPhone, /transcriptionLanguage="th-TH"/);
  assert.match(thPhone, /transcriptionProvider="Deepgram"/);
  assert.match(thPhone, /speechModel="nova-2-general"/);

  const thGoogle = conversationRelayTwiml(
    loadConfig({ STT_PROVIDER_TH: "Google", TURN_MIN_SILENCE_MS: "300" }),
    callLanguage("+66812345678"),
  );
  const thGoogleOpening = thGoogle.split("<Language code")[0];
  assert.match(thGoogleOpening, /transcriptionProvider="Google"/);
  assert.doesNotMatch(thGoogleOpening, /speechModel=/);
  assert.doesNotMatch(thGoogleOpening, /hints=/);
  assert.match(thGoogle, /<Language code="th-TH"[^>]*transcriptionProvider="Google"\/>/);
  assert.match(thGoogleOpening, /turnMinSilence="300"/);

  const thNova3 = conversationRelayTwiml(
    loadConfig({ STT_PROVIDER_TH: "deepgram", STT_MODEL_TH: "nova-3-general", TURN_MIN_SILENCE_MS: "9999" }),
    callLanguage("+66812345678"),
  );
  assert.match(thNova3, /speechModel="nova-3-general"/);
  assert.match(thNova3, /turnMinSilence="500"/);
});

test("turn detection keeps a valid silence margin, is reversible, and Relay returns to Hangup", () => {
  const xml = conversationRelayTwiml(loadConfig({}));
  assert.match(xml, /turnDetection="true" turnMinSilence="500"/);
  assert.match(xml, /speechTimeout="1000"/);
  assert.match(xml, /<\/Connect>\s*<Hangup\/>/);
  for (const env of [{ SPEECH_TIMEOUT_MS: "provider" }, { RELAY_TURN_DETECTION: "false" }]) {
    assert.doesNotMatch(conversationRelayTwiml(loadConfig(env)), /turnDetection|turnMinSilence/);
  }
});

test("voice model, reasoning effort, and temperature overrides are validated", () => {
  const defaults = loadConfig({});
  assert.equal(defaults.elevenLabsVoiceModel, "v4");
  assert.equal(defaults.reasoningEffort, "");
  assert.equal(defaults.temperature, 0.7);

  const turbo = loadConfig({
    ELEVENLABS_VOICE_ID: "ABCDEFGHIJKLMNOPQRST",
    ELEVENLABS_VOICE_MODEL: "v4_turbo",
    LLM_REASONING_EFFORT: "MINIMAL",
    NVIDIA_TEMPERATURE: "unset",
  });
  assert.equal(turbo.elevenLabsVoiceModel, "v4_turbo");
  assert.equal(turbo.reasoningEffort, "minimal");
  assert.equal(turbo.temperature, undefined);
  assert.match(conversationRelayTwiml(turbo), /voice="ABCDEFGHIJKLMNOPQRST-v4_turbo"/);

  const flash = loadConfig({
    ELEVENLABS_VOICE_ID: "ABCDEFGHIJKLMNOPQRST",
    ELEVENLABS_VOICE_MODEL: "flash_v2_5",
    LLM_REASONING_EFFORT: "default",
    NVIDIA_TEMPERATURE: "none",
  });
  assert.equal(flash.elevenLabsVoiceModel, "flash_v2_5");
  assert.equal(flash.reasoningEffort, "default");
  assert.equal(flash.temperature, undefined);
  assert.match(conversationRelayTwiml(flash), /voice="ABCDEFGHIJKLMNOPQRST-flash_v2_5"/);

  const explicitSuffix = loadConfig({
    ELEVENLABS_VOICE_ID: "ABCDEFGHIJKLMNOPQRST-flash_v2_5",
    ELEVENLABS_VOICE_MODEL: "v4_turbo",
  });
  assert.match(conversationRelayTwiml(explicitSuffix), /voice="ABCDEFGHIJKLMNOPQRST-flash_v2_5"/);

  const invalid = loadConfig({
    ELEVENLABS_VOICE_MODEL: "not-a-model",
    LLM_REASONING_EFFORT: "extreme",
  });
  assert.equal(invalid.elevenLabsVoiceModel, "v4");
  assert.equal(invalid.reasoningEffort, "");
});

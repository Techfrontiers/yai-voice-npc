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
  const xml = (ms: string, mode = "multi") => conversationRelayTwiml(
    loadConfig({ SPEECH_TIMEOUT_MS: ms, RELAY_STT_MODE: mode }), callLanguage("client:owner"),
  );
  for (const ms of ["", "0", "599", "600.5", "5001", "abc"]) {
    assert.match(xml(ms), /speechTimeout="600"/);
  }
  assert.match(xml("1000", "follow"), /transcriptionLanguage="th-TH"/);
  assert.match(xml("1000"), /speechTimeout="1000"/);
  assert.match(xml("5000"), /speechTimeout="5000"/);
  assert.doesNotMatch(xml("provider"), /speechTimeout=/);
  assert.match(xml("provider"), /events="speaker-events"/);
  assert.match(xml("600"), /transcriptionLanguage="multi"/);
  assert.equal(loadConfig({ MODEL_IDLE_TIMEOUT_MS: "-1" }).modelIdleTimeoutMs, 4500);
});

test("turn detection keeps a valid silence margin, is reversible, and Relay returns to Hangup", () => {
  const xml = conversationRelayTwiml(loadConfig({}));
  assert.match(xml, /turnDetection="true" turnMinSilence="250"/);
  assert.match(xml, /speechTimeout="600"/);
  assert.match(xml, /<\/Connect>\s*<Hangup\/>/);
  for (const env of [{ SPEECH_TIMEOUT_MS: "provider" }, { RELAY_TURN_DETECTION: "false" }]) {
    assert.doesNotMatch(conversationRelayTwiml(loadConfig(env)), /turnDetection|turnMinSilence/);
  }
});

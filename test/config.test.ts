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

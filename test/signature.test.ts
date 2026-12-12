import assert from "node:assert/strict";
import test from "node:test";
import { computeTwilioSignature, parseForm, validateTwilioSignature } from "../src/signature.js";

test("matches Twilio's published webhook signature example", () => {
  const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
  const params = {
    Digits: "1234",
    To: "+18005551212",
    From: "+14158675309",
    Caller: "+14158675309",
    CallSid: "CA1234567890ABCDE",
  };
  const signature = computeTwilioSignature("12345", url, params);
  assert.equal(signature, "RSOYDt4T1cUTdK1PDd93/VVr8B8=");
  assert.equal(validateTwilioSignature("12345", signature, url, params), true);
  assert.equal(validateTwilioSignature("12345", signature, "https://other.example/voice", params), false);
  assert.equal(validateTwilioSignature("12345", "not-the-signature", url, params), false);
  assert.equal(validateTwilioSignature("12345", undefined, url, params), false);
});

test("a websocket signature is the wss url with no parameters", () => {
  const url = "wss://yai.example.com/ws";
  const signature = computeTwilioSignature("token", url, {});
  assert.equal(validateTwilioSignature("token", signature, url, {}), true);
  assert.equal(validateTwilioSignature("token", signature, "https://yai.example.com/ws", {}), false);
});

test("form bodies keep decoded parameter values", () => {
  assert.deepEqual(parseForm("From=%2B15551212&CallSid=CA1"), {
    From: "+15551212",
    CallSid: "CA1",
  });
});

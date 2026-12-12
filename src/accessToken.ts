import { createHmac, randomBytes } from "node:crypto";
import type { Config } from "./config.js";

/**
 * Twilio Access Token (JWT) with a VoiceGrant for an outgoing call
 * through the TwiML App. Signed with the API key secret. TTL is short.
 */
export function mintVoiceToken(config: Config, identity = "owner", nowSec = Math.floor(Date.now() / 1000)): string {
  const header = base64url(JSON.stringify({ typ: "JWT", alg: "HS256", cty: "twilio-fpa;v=1" }));
  const payload = base64url(
    JSON.stringify({
      jti: `${config.twilioApiKeySid}-${nowSec}-${randomBytes(4).toString("hex")}`,
      iss: config.twilioApiKeySid,
      sub: config.twilioAccountSid,
      nbf: nowSec,
      exp: nowSec + config.callTokenTtlSeconds,
      grants: {
        identity,
        voice: {
          outgoing: { application_sid: config.twilioTwimlAppSid },
        },
      },
    }),
  );
  const signature = createHmac("sha256", config.twilioApiKeySecret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

function base64url(value: string): string {
  return Buffer.from(value).toString("base64url");
}

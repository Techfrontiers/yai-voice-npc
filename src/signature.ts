import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Twilio signs webhooks with HMAC-SHA1 over the exact URL plus the POST
 * parameters sorted by key and concatenated as key+value.
 * Conversation Relay signs the WebSocket upgrade the same way, but the URL
 * is the wss:// string from TwiML, not an https:// rewrite, and there is no
 * POST body.
 */
export function computeTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
): string {
  const payload = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  return createHmac("sha1", authToken).update(Buffer.from(payload, "utf8")).digest("base64");
}

export function validateTwilioSignature(
  authToken: string,
  signature: string | undefined,
  url: string,
  params: Record<string, string>,
): boolean {
  if (!authToken || !signature) return false;
  const expected = computeTwilioSignature(authToken, url, params);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function parseForm(body: string): Record<string, string> {
  const params: Record<string, string> = {};
  const search = new URLSearchParams(body);
  for (const [key, value] of search) params[key] = value;
  return params;
}

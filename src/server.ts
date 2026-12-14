import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { isCallPageEnabled, isVoiceConfigured, type Config } from "./config.js";
import { callPageHtml } from "./callPage.js";
import { mintVoiceToken } from "./accessToken.js";
import { PasscodeGuard, passwordsMatch } from "./passcode.js";
import { LatencyTracker, roundMs } from "./latency.js";
import { resolveReasoningEffort, type LlmClient } from "./llm.js";
import { callLanguage } from "./language.js";
import { callerKey, RateLimiter, maskCaller } from "./rateLimit.js";
import { attachRelay, type LiveCall } from "./relay.js";
import { parseForm, validateTwilioSignature } from "./signature.js";
import { busyTwiml, conversationRelayTwiml, sayAndHangup, voiceModelOf } from "./twiml.js";
import { bangkokPeriod } from "./world.js";

export type ServerOptions = {
  config: Config;
  llm: LlmClient;
  tracker?: LatencyTracker;
  revision?: string;
  log?: (line: string) => void;
  limiter?: RateLimiter;
  /** How long a dropped socket keeps its rate-limit slot and call memory. */
  reconnectGraceMs?: number;
};

export type YaiServer = {
  server: http.Server;
  close: () => Promise<void>;
};

type Slot = {
  caller: string;
  sockets: number;
  reconnecting: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

const RESERVATION_MS = 30_000;
const RECONNECT_GRACE_MS = 15_000;

export function createServer(options: ServerOptions): YaiServer {
  const config = options.config;
  const log = options.log ?? ((line: string) => console.log(line));
  const tracker = options.tracker ?? new LatencyTracker();
  const reconnectGraceMs = options.reconnectGraceMs ?? RECONNECT_GRACE_MS;
  const limiter =
    options.limiter ??
    new RateLimiter({
      perHour: config.maxCallsPerNumberPerHour,
      concurrent: config.maxConcurrentCalls,
      perNumber: config.maxConcurrentPerNumber,
    });
  const calls = new Map<string, LiveCall>();
  const slots = new Map<string, Slot>();
  const sockets = new Set<WebSocket>();
  const passcodes = new PasscodeGuard();

  const forgetSlot = (callSid: string, slot: Slot, transfer = false): void => {
    if (slot.timer) clearTimeout(slot.timer);
    if (!transfer) limiter.release(slot.caller);
    slots.delete(callSid);
    for (const [sessionId, call] of calls) {
      if (call.callSid === callSid) calls.delete(sessionId);
    }
  };

  const holdSlot = (callSid: string, caller: string): void => {
    const slot: Slot = { caller, sockets: 0, reconnecting: false };
    slot.timer = setTimeout(() => {
      if (slot.sockets === 0 && slots.get(callSid) === slot) forgetSlot(callSid, slot);
    }, RESERVATION_MS);
    slot.timer.unref?.();
    slots.set(callSid, slot);
  };

  const server = http.createServer((req, res) => {
    void handleHttp(req, res).catch((err: unknown) => {
      const detail = err instanceof Error ? err.message : String(err);
      log(`[yai] ERROR http: ${detail}`);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("error");
      }
    });
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const path = pathname(req.url);
    if (path !== "/ws") {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    if (!socketAuthorized(config, req)) {
      log("[yai] rejected websocket upgrade: bad signature");
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.add(ws);
      ws.on("close", () => sockets.delete(ws));
      attachRelay(ws, {
        config,
        llm: options.llm,
        tracker,
        log,
        calls,
        onAdopt: (callSid, from, reserved) => adoptCall(callSid, from, reserved),
        onRelease: (callSid) => releaseCall(callSid),
      });
    });
  });

  function adoptCall(callSid: string, from: string | undefined, reserved: boolean): boolean {
    const existing = slots.get(callSid);
    if (existing) {
      if (existing.timer) clearTimeout(existing.timer);
      existing.timer = undefined;
      existing.reconnecting = false;
      existing.sockets += 1;
      return true;
    }
    const caller = callerKey(from);
    if (reserved) {
      log(`[yai] reserved call ${callSid} arrived after its hold expired; counting it again`);
    }
    const decision = limiter.tryAcquire(caller);
    if (!decision.ok) return false;
    slots.set(callSid, { caller, sockets: 1, reconnecting: false });
    return true;
  }

  function releaseCall(callSid: string): void {
    const slot = slots.get(callSid);
    if (!slot) return;
    slot.sockets = Math.max(0, slot.sockets - 1);
    if (slot.sockets > 0) return;
    slot.reconnecting = true;
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = setTimeout(() => {
      if (slot.sockets === 0 && slots.get(callSid) === slot) forgetSlot(callSid, slot);
    }, reconnectGraceMs);
    slot.timer.unref?.();
  }

  async function handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = pathname(req.url);
    if (req.method === "GET" && path === "/health") {
      const stats = tracker.summary();
      const states = { connected: 0, pending: 0, reconnecting: 0 };
      for (const slot of slots.values()) {
        if (slot.sockets > 0) states.connected++;
        else if (slot.reconnecting) states.reconnecting++;
        else states.pending++;
      }
      sendJson(res, 200, {
        ok: true,
        service: "yai",
        revision: options.revision ?? null,
        activeCalls: slots.size,
        callStates: states,
        model: config.nvidiaModel,
        reasoningEffort: resolveReasoningEffort(
          config.nvidiaBaseUrl,
          config.nvidiaModel,
          config.reasoningEffort,
        ) ?? null,
        ttsModel: voiceModelOf(config.elevenLabsVoiceId, config.elevenLabsVoiceModel),
        sttMode: config.multilingualStt ? "multi" : "follow",
        sttProviderTh: config.sttProviderTh,
        sttModelTh: config.sttModelTh || null,
        speechTimeoutMs: config.speechTimeoutMs,
        turnMinSilenceMs: config.turnDetection ? config.turnMinSilenceMs : null,
        bangkokPeriod: bangkokPeriod(),
        turns: stats.n,
        failedTurns: stats.failures,
        emptyTurns: stats.empties,
        interrupts: tracker.interrupts,
        languageSwitches: tracker.languageSwitches,
        speakerEvents: tracker.speakerEvents,
        relayGap: tracker.gapSummary(),
        modelFirstToken: tracker.modelStartSummary(),
        turnDetection: config.turnDetection,
        avgFirstTextSentMs: stats.n > 0 ? roundMs(stats.avgFirstSpokenMs) : null,
        // Legacy field, measured before audio playback.
        avgFirstSpokenMs: stats.n > 0 ? roundMs(stats.avgFirstSpokenMs) : null,
      });
      return;
    }
    if (req.method === "GET" && path === "/") {
      sendText(res, 200, "Yai is here. Point a Twilio number at POST /voice.\n");
      return;
    }
    if (req.method === "GET" && path === "/call/voice.js") {
      if (!isCallPageEnabled(config)) {
        sendText(res, 404, "not found\n");
        return;
      }
      await sendVoiceSdk(res);
      return;
    }
    if (req.method === "GET" && path === "/call") {
      if (!isCallPageEnabled(config)) {
        sendText(res, 404, "not found\n");
        return;
      }
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(callPageHtml());
      return;
    }
    if (req.method === "POST" && path === "/call/token") {
      await handleCallToken(req, res);
      return;
    }
    if (req.method === "POST" && path === "/voice") {
      await handleVoice(req, res);
      return;
    }
    sendText(res, 404, "not found\n");
  }

  async function handleVoice(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req);
    const params = parseForm(body);
    const url = httpUrlForSignature(config, req);
    if (!config.skipSignatureValidation) {
      const header = req.headers["x-twilio-signature"];
      const signature = Array.isArray(header) ? header[0] : header;
      if (!validateTwilioSignature(config.twilioAuthToken, signature, url, params)) {
        log(`[yai] rejected voice webhook: bad signature url=${url}`);
        sendText(res, 403, "forbidden\n");
        return;
      }
    }
    if (!isVoiceConfigured(config.elevenLabsVoiceId)) {
      log("[yai] refused call: ElevenLabs voice id is not configured");
      sendXml(res, sayAndHangup("Yai has no voice yet. The voice id still needs to be chosen."));
      return;
    }
    const profile = callLanguage(params.From, params.YaiLanguage);
    const { owner } = profile;
    if (params.CallSid && slots.has(params.CallSid)) {
      log(`[yai] repeat webhook for call=${params.CallSid}`);
      sendXml(res, conversationRelayTwiml(config, profile));
      return;
    }
    const caller = callerKey(params.From);
    // A fresh, distinct webhook can reclaim this caller's disconnected slot.
    // Never displace a live socket, a pending setup or an anonymous caller.
    const prior = params.CallSid && caller !== "anonymous" && config.maxConcurrentPerNumber === 1
      ? [...slots].find(([, slot]) => slot.caller === caller && slot.reconnecting && slot.sockets === 0)
      : undefined;
    const decision = prior ? limiter.tryReplaceDisconnected(caller) : limiter.tryAcquire(caller);
    if (!decision.ok) {
      log(`[yai] refused call from=${maskCaller(params.From)} reason=${decision.reason}`);
      sendXml(res, busyTwiml(profile.initial));
      return;
    }
    if (prior) {
      forgetSlot(prior[0], prior[1], true);
      log("[yai] redial replaced disconnected slot");
    }
    const callSid = params.CallSid || `webhook-${caller}-${Date.now()}`;
    holdSlot(callSid, caller);
    log(`[yai] incoming call from=${maskCaller(params.From)} call=${callSid}${owner ? " client" : ""}`);
    sendXml(res, conversationRelayTwiml(config, profile));
  }

  async function handleCallToken(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!isCallPageEnabled(config)) {
      sendText(res, 404, "not found\n");
      return;
    }
    const ip = clientIp(req, config.trustProxy);
    if (passcodes.tooMany(ip)) {
      log(`[yai] call token locked ip=${maskIp(ip)}`);
      sendJson(res, 429, { error: "too-many-attempts" });
      return;
    }
    let passcode = "";
    try {
      const body = JSON.parse(await readBody(req)) as { passcode?: unknown };
      passcode = typeof body.passcode === "string" ? body.passcode : "";
    } catch {
      sendJson(res, 400, { error: "bad-request" });
      return;
    }
    if (!passwordsMatch(passcode, config.callPagePasscode)) {
      passcodes.recordFailure(ip);
      log(`[yai] call token refused ip=${maskIp(ip)}`);
      sendJson(res, 401, { error: "wrong-passcode" });
      return;
    }
    const token = mintVoiceToken(config);
    log(`[yai] call token issued ip=${maskIp(ip)} ttl=${config.callTokenTtlSeconds}s`);
    sendJson(res, 200, { token, identity: "owner" });
  }

  return {
    server,
    close: () =>
      new Promise((resolve, reject) => {
        for (const ws of sockets) ws.terminate();
        wss.close();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

export function httpUrlForSignature(config: Config, req: IncomingMessage): string {
  const path = pathname(req.url);
  if (config.publicHttpUrl) return new URL(path, `${config.publicHttpUrl}/`).href;
  const proto = firstHeader(req, "x-forwarded-proto") || "https";
  const host = firstHeader(req, "x-forwarded-host") || firstHeader(req, "host") || `localhost:${config.port}`;
  return `${proto}://${host}${path}`;
}

export function wsUrlForSignature(config: Config): string {
  if (config.publicWsUrl) return config.publicWsUrl;
  return `wss://localhost:${config.port}/ws`;
}

function socketAuthorized(config: Config, req: IncomingMessage): boolean {
  if (config.skipSignatureValidation) return true;
  const header = req.headers["x-twilio-signature"];
  const signature = Array.isArray(header) ? header[0] : header;
  return validateTwilioSignature(config.twilioAuthToken, signature, wsUrlForSignature(config), {});
}

function pathname(url: string | undefined): string {
  const path = (url ?? "/").split("?")[0] || "/";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

function firstHeader(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

const voiceSdkPath = fileURLToPath(
  new URL("../node_modules/@twilio/voice-sdk/dist/twilio.min.js", import.meta.url),
);

async function sendVoiceSdk(res: ServerResponse): Promise<void> {
  let sdk: Buffer;
  try {
    sdk = await readFile(voiceSdkPath);
  } catch {
    sendText(res, 404, "not found\n");
    return;
  }
  res.writeHead(200, {
    "Content-Type": "text/javascript; charset=utf-8",
    "Cache-Control": "public, max-age=86400",
  });
  res.end(sdk);
}

function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    // Only the single address explicitly overwritten by our reverse proxy.
    const real = firstHeader(req, "x-real-ip")?.trim();
    if (real && isIP(real)) return real;
  }
  return req.socket.remoteAddress ?? "unknown";
}

function maskIp(ip: string): string {
  if (ip.includes(".")) return `***${ip.slice(ip.lastIndexOf("."))}`;
  return "ip";
}

function sendText(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(body);
}

function sendXml(res: ServerResponse, body: string): void {
  res.writeHead(200, { "Content-Type": "text/xml; charset=utf-8" });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage, limit = 65_536): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { loadEnvFile } from "../src/env.js";
import { fallbackLine } from "../src/persona.js";
import { computeTwilioSignature } from "../src/signature.js";

loadEnvFile();

/**
 * Text stand-in for a Twilio Conversation Relay call.
 * Talks to a local Yai server in Thai and then English.
 * Skips cleanly when NVIDIA_API_KEY is missing.
 *
 *   npm run dev
 *   npm run simulate
 *   npm run simulate -- --care
 *   npm run simulate -- --demo
 *
 * If nothing is listening on 127.0.0.1:$PORT, this script starts a local
 * server for the chat and stops it afterwards. Signature checks are turned
 * off only on that child process.
 *
 * Against the NexNodo service (no Twilio call, no credit):
 *   cd /opt/yai-voice-npc && npm run simulate
 * That uses PORT and signs the upgrade with TWILIO_AUTH_TOKEN over
 * PUBLIC_WS_URL from .env. Through nginx instead:
 *   YAI_URL=https://yai.sydear.space npm run simulate
 */

const key = process.env.NVIDIA_API_KEY ?? "";
if (!key) {
  console.log("NVIDIA_API_KEY is not set. Skipping the live Thai and English conversation.");
  process.exit(0);
}

const port = Number(process.env.PORT ?? 8080);
const root = fileURLToPath(new URL("..", import.meta.url));
const target = endpoints(port);

const basicTurns = [
  { lang: "th-TH", text: "สวัสดียาย หนูชื่อมีนา วันนี้หนูกินข้าวแล้ว" },
  { lang: "en-US", text: "What name did I just tell you?" },
];

// Only the caller's words go to the model. The operator reviews the replies in context.
const careTurns = [
  { lang: "th-TH", text: "ยาย วันนี้หนูลองเอากระเป๋าที่เย็บเองไปขายที่ตลาดครั้งแรกเลย" },
  { lang: "th-TH", text: "ขายหมดเลยจ้ะ มีคนสั่งเพิ่มอีกสามใบด้วย" },
  { lang: "th-TH", text: "หนูมีเวลาว่างแค่วันอาทิตย์ ยายว่าหนูควรรับงานเพิ่มอีกไหม" },
  { lang: "en-US", text: "I promised three bags and now I'm worried I won't finish in time." },
  { lang: "en-US", text: "I just need you to listen. I put so much pressure on myself." },
  { lang: "en-US", text: "Thanks for listening, Grandma. Good night." },
];
const demoTurns: Array<{ lang: string; text: string; interruptBefore?: boolean }> = [
  { lang: "th-TH", text: "ยาย พรุ่งนี้หนูมีสัมภาษณ์งานที่บริษัทในฝัน ตื่นเต้นมากเลย" },
  {
    lang: "th-TH",
    text: "เดี๋ยวก่อนยาย หนูพูดผิด จริงๆ สัมภาษณ์วันพฤหัสนะ ไม่ใช่พรุ่งนี้",
    interruptBefore: true,
  },
  { lang: "th-TH", text: "ยาย ลองพูดภาษาอังกฤษให้กรรมการฟังหน่อยสิ" },
  { lang: "en-US", text: "When did I say my job interview is?" },
  { lang: "en-US", text: "Thanks Yai, I have to go now." },
];
const turns: Array<{ lang: string; text: string; interruptBefore?: boolean }> =
  process.argv.includes("--demo") ? demoTurns : process.argv.includes("--care") ? careTurns : basicTurns;

const fallbackReplies = new Set([fallbackLine("th"), fallbackLine("en")]);
const serverErrors: string[] = [];

let child: ChildProcess | undefined;
let exitCode = 0;

try {
  const startedHere = !(await healthy(target.healthUrl));
  if (startedHere && !target.local) {
    console.error(`Nothing healthy at ${target.healthUrl}. Not starting a local server for a remote URL.`);
    exitCode = 1;
  } else if (startedHere) {
    child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: root,
      env: { ...process.env, PORT: String(port), SKIP_SIGNATURE_VALIDATION: "true" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    pipe(child);
    const up = await waitForHealth(port, 20_000);
    if (!up) {
      console.error("Yai did not start. Is the port busy, or is tsx installed (npm install)?");
      exitCode = 1;
    } else {
      console.log(`Started a local Yai on :${port} for this conversation.`);
    }
  } else {
    console.log(`Using the Yai already listening at ${target.healthUrl}.`);
  }

  if (exitCode === 0) {
    const ws = await open(target.wsUrl, signatureHeaders(target.signUrl));
    ws.send(
      JSON.stringify({
        type: "setup",
        sessionId: "VX-SIM",
        callSid: "CA-SIM",
        from: "+15555550100",
        to: "+15555550199",
        direction: "inbound",
        customParameters: {},
      }),
    );

    let lastReply = "";
    for (const turn of turns) {
      if (turn.interruptBefore && lastReply) {
        const heard = lastReply.slice(0, Math.max(12, Math.floor(lastReply.length / 2))).trim();
        console.log(`\n[caller interrupts after: ${JSON.stringify(heard)}]`);
        ws.send(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: heard, durationUntilInterruptMs: 900 }));
      }
      console.log(`\nYou (${turn.lang}): ${turn.text}`);
      const reply = await say(ws, turn.text, turn.lang);
      lastReply = reply;
      console.log(`Yai: ${reply}`);
      if (!reply.trim() || fallbackReplies.has(reply.trim())) {
        console.error(
          reply.trim()
            ? `Yai failed this turn. The reply was the error fallback, not a model answer: ${JSON.stringify(reply)}`
            : "Yai returned an empty reply.",
        );
        if (serverErrors.length > 0) console.error(serverErrors.join("\n"));
        else console.error("No server ERROR line was captured. If Yai was already running, read its log.");
        exitCode = 1;
        break;
      }
    }
    ws.close();
    if (exitCode === 0) console.log("\nConversation finished.");
  }
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  if (message.includes("401") || message.includes("403") || message.includes("Unexpected server response")) {
    console.error(
      "The server rejected the socket. npm run simulate signs the upgrade with TWILIO_AUTH_TOKEN over PUBLIC_WS_URL. On NexNodo, run it from /opt/yai-voice-npc so .env supplies both. A throwaway local server can set SKIP_SIGNATURE_VALIDATION=true.",
    );
  }
  exitCode = 1;
} finally {
  if (child && !child.killed) child.kill("SIGTERM");
}

process.exit(exitCode);

function pipe(proc: ChildProcess): void {
  const take = (chunk: Buffer, dest: NodeJS.WriteStream) => {
    const text = chunk.toString();
    dest.write(text);
    for (const line of text.split("\n")) {
      if (line.includes("ERROR")) serverErrors.push(line.trim());
    }
  };
  proc.stdout?.on("data", (chunk: Buffer) => take(chunk, process.stdout));
  proc.stderr?.on("data", (chunk: Buffer) => take(chunk, process.stderr));
}

function endpoints(localPort: number): { healthUrl: string; wsUrl: string; signUrl: string; local: boolean } {
  const explicit = process.env.YAI_URL?.replace(/\/$/, "");
  if (!explicit) {
    const wsUrl = `ws://127.0.0.1:${localPort}/ws`;
    return {
      healthUrl: `http://127.0.0.1:${localPort}/health`,
      wsUrl,
      signUrl: process.env.PUBLIC_WS_URL || wsUrl,
      local: true,
    };
  }
  const wsUrl = explicit.startsWith("https://")
    ? `wss://${explicit.slice("https://".length)}/ws`
    : explicit.startsWith("http://")
      ? `ws://${explicit.slice("http://".length)}/ws`
      : explicit;
  return {
    healthUrl: `${explicit}/health`,
    wsUrl,
    signUrl: process.env.PUBLIC_WS_URL || wsUrl,
    local: false,
  };
}

function signatureHeaders(signUrl: string): Record<string, string> {
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";
  if (!token || process.env.SKIP_SIGNATURE_VALIDATION === "true") return {};
  return { "X-Twilio-Signature": computeTwilioSignature(token, signUrl, {}) };
}

async function healthy(url: string): Promise<boolean> {
  try {
    const response = await fetch(url);
    if (!response.ok) return false;
    const body = (await response.json()) as { ok?: boolean };
    return body.ok === true;
  } catch {
    return false;
  }
}

async function waitForHealth(localPort: number, timeoutMs: number): Promise<boolean> {
  const url = `http://127.0.0.1:${localPort}/health`;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await healthy(url)) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

function open(url: string, headers: Record<string, string>): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once("open", () => resolve(ws));
    ws.once("unexpected-response", (_req, response) => {
      reject(new Error(`Unexpected server response ${response.statusCode}`));
    });
    ws.once("error", reject);
  });
}

function say(ws: WebSocket, text: string, lang: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: string[] = [];
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for Yai. The model may be slow or the key may be rejected."));
    }, 60_000);
    const onMessage = (data: WebSocket.RawData) => {
      const message = JSON.parse(data.toString()) as { type?: string; token?: string; last?: boolean };
      if (message.type !== "text") return;
      chunks.push(message.token ?? "");
      if (message.last) {
        cleanup();
        resolve(chunks.join("").trim());
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      ws.off("message", onMessage);
    };
    ws.on("message", onMessage);
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: text, lang, last: true }));
  });
}

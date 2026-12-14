import { loadConfig } from "../src/config.js";
import { loadEnvFile } from "../src/env.js";
import { resolveReasoningEffort, StreamingLlm, type ChatMessage } from "../src/llm.js";
import { systemPrompt } from "../src/persona.js";
import { ReplyLanguage } from "../src/replyLanguage.js";

loadEnvFile();

/**
 * Time-to-first-token on the configured endpoint.
 * An empty reply is a failure. Total time is never reported as ttft.
 *
 *   npm run bench
 *   NVIDIA_BENCH_MODELS="gemini-3.8-flash@low,gemini-3.6-flash@minimal,gemini-3.5-flash-lite@minimal" npm run bench
 *   NVIDIA_BENCH_PERSONA=1 npm run bench
 *
 * NVIDIA_BENCH_PERSONA=1 sends the real Yai system prompt plus a short
 * history, and uses NVIDIA_MAX_TOKENS (default 100), so the timing matches
 * a phone turn more closely than a one-line probe.
 * Append `@effort` (e.g. `@minimal`, `@low`, `@none`, `@default`) to test a
 * specific reasoning_effort per candidate.
 */

const config = loadConfig();
const key = config.nvidiaApiKey;
if (!key) {
  console.log("NVIDIA_API_KEY is not set. Skipping the model benchmark.");
  process.exit(0);
}

const baseUrl = config.nvidiaBaseUrl;
type Candidate = { label: string; model: string; effort?: string };

const candidates: Candidate[] = (process.env.NVIDIA_BENCH_MODELS
  ? process.env.NVIDIA_BENCH_MODELS.split(",")
  : [config.nvidiaModel]
)
  .map((entry) => entry.trim())
  .filter((entry, index, all) => entry && all.indexOf(entry) === index)
  .map((entry) => {
    const at = entry.lastIndexOf("@");
    const model = at > 0 ? entry.slice(0, at).trim() : entry;
    const configuredEffort = at > 0 ? entry.slice(at + 1).trim() : config.reasoningEffort;
    const effort = resolveReasoningEffort(baseUrl, model, configuredEffort);
    const label = effort ? `${model}@${effort}` : model;
    return { label, model, effort: configuredEffort || undefined };
  });

const persona = process.env.NVIDIA_BENCH_PERSONA === "1";
const maxTokens = persona ? config.maxTokens : 40;
const prompts = [
  { lang: "en" as const, text: "My job interview is tomorrow and I feel nervous." },
  { lang: "th" as const, text: "พรุ่งนี้หนูจะไปสัมภาษณ์งาน ตื่นเต้นจังเลยยาย" },
];

console.log(persona ? `Persona bench, max_tokens=${maxTokens}` : `Short probe, max_tokens=${maxTokens}`);

type Sample = {
  label: string;
  lang: string;
  ttftMs: number | null;
  totalMs: number | null;
  filtered: boolean;
  error?: string;
};

const samples: Sample[] = [];

for (const candidate of candidates) {
  const llm = new StreamingLlm({
    apiKey: key,
    model: candidate.model,
    baseUrl,
    temperature: config.temperature,
    maxTokens,
    reasoningEffort: candidate.effort,
  });
  llm.warmup();
  if (process.env.NVIDIA_BENCH_WARMUP === "1") {
    try {
      const signal = AbortSignal.timeout(15_000);
      for await (const _ of llm.stream([{ role: "user", content: "Hi" }], signal)) {
        // discard warmup turn
      }
    } catch {
      // ignore warmup error; measured runs will report real errors
    }
  }
  for (const prompt of prompts) {
    for (let run = 1; run <= 2; run += 1) {
      const started = performance.now();
      let ttftMs: number | null = null;
      let text = "";
      const filter = new ReplyLanguage(prompt.lang);
      try {
        const signal = AbortSignal.timeout(25_000);
        for await (const token of llm.stream(benchMessages(prompt.lang, prompt.text, persona), signal)) {
          const spoken = filter.push(token);
          if (spoken) {
            if (ttftMs === null) ttftMs = performance.now() - started;
            text += spoken;
          }
        }
        const tail = filter.push("", true);
        if (tail) {
          if (ttftMs === null) ttftMs = performance.now() - started;
          text += tail;
        }
        if (!text.trim() || ttftMs === null) {
          samples.push({
            label: candidate.label,
            lang: prompt.lang,
            ttftMs: null,
            totalMs: null,
            filtered: filter.filtered,
            error: "empty reply",
          });
          console.log(`${candidate.label}  ${prompt.lang}  run ${run}  ERROR empty reply (no speakable text)`);
          continue;
        }
        const totalMs = performance.now() - started;
        samples.push({
          label: candidate.label,
          lang: prompt.lang,
          ttftMs,
          totalMs,
          filtered: filter.filtered,
        });
        const flag = filter.filtered ? "  [filtered]" : "";
        console.log(
          `${candidate.label}  ${prompt.lang}  run ${run}  ttft ${Math.round(ttftMs)}ms  total ${Math.round(totalMs)}ms${flag}  ${JSON.stringify(text.slice(0, 80))}`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        samples.push({
          label: candidate.label,
          lang: prompt.lang,
          ttftMs: null,
          totalMs: null,
          filtered: filter.filtered,
          error: message,
        });
        console.log(`${candidate.label}  ${prompt.lang}  run ${run}  ERROR ${message.slice(0, 220)}`);
      }
    }
  }
}

console.log("\nTime to first speakable token (lower is better; switch if the one you use stays over 2000ms):");
for (const candidate of candidates) {
  const ok = samples.filter((sample) => sample.label === candidate.label && sample.ttftMs !== null);
  const times = ok.map((sample) => sample.ttftMs ?? 0);
  if (times.length === 0) {
    console.log(`  ${candidate.label}  no successful runs`);
    continue;
  }
  times.sort((a, b) => a - b);
  const median = (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2;
  const p95 = times[Math.ceil(times.length * 0.95) - 1];
  const filteredCount = ok.filter((sample) => sample.filtered).length;
  const mark = median > 2000 ? "  OVER 2s — try another model" : "";
  console.log(
    `  ${candidate.label}  median ${Math.round(median)}ms  p95 ${Math.round(p95)}ms  max ${Math.round(times[times.length - 1])}ms  under 1s ${times.filter(t => t < 1000).length}/${times.length}  filtered ${filteredCount}/${ok.length}${mark}`,
  );
}

const anyOk = samples.some((sample) => sample.ttftMs !== null);
process.exit(anyOk ? 0 : 1);

function benchMessages(lang: "en" | "th", text: string, withPersona: boolean): ChatMessage[] {
  if (!withPersona) return [{ role: "user", content: text }];
  if (lang === "th") {
    return [
      { role: "system", content: systemPrompt("th") },
      { role: "user", content: "ยาย หนูชื่อมีนา" },
      { role: "assistant", content: "มีนาเหรอจ๊ะ ยายดีใจที่ได้คุยด้วยนะ" },
      { role: "user", content: text },
    ];
  }
  return [
    { role: "system", content: systemPrompt("en") },
    { role: "user", content: "My name is Meena." },
    { role: "assistant", content: "Meena, it's lovely to hear your voice." },
    { role: "user", content: text },
  ];
}

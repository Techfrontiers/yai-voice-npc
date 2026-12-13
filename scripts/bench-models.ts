import { loadEnvFile } from "../src/env.js";
import { StreamingLlm, type ChatMessage } from "../src/llm.js";
import { DEFAULT_MODEL } from "../src/models.js";
import { systemPrompt } from "../src/persona.js";

loadEnvFile();

/**
 * Time-to-first-token on the configured endpoint.
 * An empty reply is a failure. Total time is never reported as ttft.
 *
 *   npm run bench
 *   NVIDIA_BENCH_MODELS=gemini-3.8-flash npm run bench
 *   NVIDIA_BENCH_PERSONA=1 npm run bench
 *
 * NVIDIA_BENCH_PERSONA=1 sends the real Yai system prompt plus a short
 * history, and uses NVIDIA_MAX_TOKENS (default 100), so the timing matches
 * a phone turn more closely than a one-line probe.
 */

const key = process.env.NVIDIA_API_KEY ?? "";
if (!key) {
  console.log("NVIDIA_API_KEY is not set. Skipping the model benchmark.");
  process.exit(0);
}

const baseUrl = (process.env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1").replace(/\/$/, "");
const models = (process.env.NVIDIA_BENCH_MODELS
  ? process.env.NVIDIA_BENCH_MODELS.split(",")
  : [process.env.NVIDIA_MODEL || DEFAULT_MODEL]
)
  .map((model) => model.trim())
  .filter((model, index, all) => model && all.indexOf(model) === index);

const persona = process.env.NVIDIA_BENCH_PERSONA === "1";
const maxTokens = persona ? Number(process.env.NVIDIA_MAX_TOKENS ?? 100) : 40;
const prompts = [
  { lang: "en" as const, text: "My job interview is tomorrow and I feel nervous." },
  { lang: "th" as const, text: "พรุ่งนี้หนูจะไปสัมภาษณ์งาน ตื่นเต้นจังเลยยาย" },
];

console.log(persona ? `Persona bench, max_tokens=${maxTokens}` : `Short probe, max_tokens=${maxTokens}`);

type Sample = { model: string; lang: string; ttftMs: number | null; totalMs: number | null; error?: string };

const samples: Sample[] = [];

for (const model of models) {
  const llm = new StreamingLlm({
    apiKey: key,
    model,
    baseUrl,
    temperature: Number(process.env.NVIDIA_TEMPERATURE ?? 0.7),
    maxTokens,
  });
  for (const prompt of prompts) {
    for (let run = 1; run <= 2; run += 1) {
      const started = performance.now();
      let ttftMs: number | null = null;
      let text = "";
      try {
        const signal = AbortSignal.timeout(25_000);
        for await (const token of llm.stream(benchMessages(prompt.lang, prompt.text, persona), signal)) {
          if (ttftMs === null) ttftMs = performance.now() - started;
          text += token;
        }
        if (!text.trim() || ttftMs === null) {
          samples.push({ model, lang: prompt.lang, ttftMs: null, totalMs: null, error: "empty reply" });
          console.log(`${model}  ${prompt.lang}  run ${run}  ERROR empty reply (no speakable text)`);
          continue;
        }
        const totalMs = performance.now() - started;
        samples.push({ model, lang: prompt.lang, ttftMs, totalMs });
        console.log(
          `${model}  ${prompt.lang}  run ${run}  ttft ${Math.round(ttftMs)}ms  total ${Math.round(totalMs)}ms  ${JSON.stringify(text.slice(0, 80))}`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        samples.push({ model, lang: prompt.lang, ttftMs: null, totalMs: null, error: message });
        console.log(`${model}  ${prompt.lang}  run ${run}  ERROR ${message.slice(0, 220)}`);
      }
    }
  }
}

console.log("\nMedian time to first speakable token (lower is better; switch if the one you use stays over 2000ms):");
for (const model of models) {
  const times = samples.filter((sample) => sample.model === model && sample.ttftMs !== null).map((sample) => sample.ttftMs ?? 0);
  if (times.length === 0) {
    console.log(`  ${model}  no successful runs`);
    continue;
  }
  times.sort((a, b) => a - b);
  const median = (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2;
  const mark = median > 2000 ? "  OVER 2s — try another model" : "";
  console.log(`  ${model}  median ${Math.round(median)}ms  max ${Math.round(times[times.length - 1])}ms  under 1s ${times.filter(t => t < 1000).length}/${times.length}${mark}`);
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

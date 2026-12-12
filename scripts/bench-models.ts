import { loadEnvFile } from "../src/env.js";
import { NvidiaLlm } from "../src/llm.js";
import { DEFAULT_MODEL, FALLBACK_MODELS } from "../src/models.js";

loadEnvFile();

/**
 * Time-to-first-token for the default model and the small fallbacks.
 * Usage:
 *   npm run bench
 *   NVIDIA_BENCH_MODELS=google/gemma-3-4b-it npm run bench
 */

const key = process.env.NVIDIA_API_KEY ?? "";
if (!key) {
  console.log("NVIDIA_API_KEY is not set. Skipping the model benchmark.");
  process.exit(0);
}

const baseUrl = (process.env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1").replace(/\/$/, "");
const models = (process.env.NVIDIA_BENCH_MODELS
  ? process.env.NVIDIA_BENCH_MODELS.split(",")
  : [process.env.NVIDIA_MODEL || DEFAULT_MODEL, ...FALLBACK_MODELS.map((model) => model.id)]
)
  .map((model) => model.trim())
  .filter((model, index, all) => model && all.indexOf(model) === index);

const prompts = [
  { lang: "en", text: "Ask me, in one short spoken sentence, if I have eaten yet." },
  { lang: "th", text: "ถามเป็นภาษาไทยหนึ่งประโยคสั้น ๆ ว่ากินข้าวยัง" },
];

type Sample = { model: string; lang: string; ttftMs: number | null; totalMs: number | null; error?: string };

const samples: Sample[] = [];

for (const model of models) {
  const llm = new NvidiaLlm({
    apiKey: key,
    model,
    baseUrl,
    temperature: 0.7,
    maxTokens: 40,
  });
  for (const prompt of prompts) {
    for (let run = 1; run <= 2; run += 1) {
      const started = performance.now();
      let ttftMs: number | null = null;
      let text = "";
      try {
        const signal = AbortSignal.timeout(25_000);
        for await (const token of llm.stream([{ role: "user", content: prompt.text }], signal)) {
          if (ttftMs === null) ttftMs = performance.now() - started;
          text += token;
        }
        const totalMs = performance.now() - started;
        samples.push({ model, lang: prompt.lang, ttftMs, totalMs });
        console.log(
          `${model}  ${prompt.lang}  run ${run}  ttft ${Math.round(ttftMs ?? totalMs)}ms  total ${Math.round(totalMs)}ms  ${JSON.stringify(text.slice(0, 80))}`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        samples.push({ model, lang: prompt.lang, ttftMs: null, totalMs: null, error: message });
        console.log(`${model}  ${prompt.lang}  run ${run}  ERROR ${message.slice(0, 180)}`);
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
  const median = times[Math.floor(times.length / 2)] ?? 0;
  const mark = median > 2000 ? "  OVER 2s — try another model" : "";
  console.log(`  ${model}  median ${Math.round(median)}ms${mark}`);
}

const anyOk = samples.some((sample) => sample.ttftMs !== null);
process.exit(anyOk ? 0 : 1);

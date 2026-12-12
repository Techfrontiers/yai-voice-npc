/**
 * Small models on the free NVIDIA API (https://integrate.api.nvidia.com/v1/models).
 * The default is the smallest catalog model that is actually built for Thai.
 * Switch by setting NVIDIA_MODEL and restarting. Never point this at a 100B+ model.
 */

export const DEFAULT_MODEL = "google/gemma-3-4b-it";

export const DEFAULT_MODEL_WHY =
  "Gemma 3 4B is on the free NVIDIA catalog, small enough that a one-to-three sentence reply should start speaking in under two seconds, and trained for 140+ languages including Thai. The 1B Gemma is English-only, so 4B is the smallest Gemma that can answer a Thai test call. Faster English-first models are listed as fallbacks, not the default, because the owner tests in Thai.";

export type FallbackModel = {
  id: string;
  why: string;
};

export const FALLBACK_MODELS: readonly FallbackModel[] = [
  {
    id: "nvidia/nemotron-3.5-bolt-e4b",
    why: "Fastest small model on the free API in public probes (about 120ms to the first token). English-first; the model card also lists Spanish, French, German, Italian, and Japanese. Switch to it when English turns average over 2 seconds. Listen to a Thai call before leaving it on for judging — Thai is not its design target.",
  },
  {
    id: "thinkingmachines/inkling-2-mini",
    why: "Smallest-named general model on the current catalog. Benchmark it before relying on it, and run a Thai simulate. Drop it if the catalog returns 404.",
  },
  {
    id: "google/gemma-3-12b-it",
    why: "Same Gemma 3 family as the default, 12B instead of 4B, with stronger multilingual scores. Still far from the largest catalog models. Use it only when the 4B voice sounds thin and the benchmark shows time-to-first-token under 2 seconds.",
  },
];

export const BUDGET_MS = 2000;

export function fallbackLines(): string[] {
  return FALLBACK_MODELS.map((model) => `${model.id} — ${model.why}`);
}

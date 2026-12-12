/**
 * Models on the free NVIDIA API (https://integrate.api.nvidia.com/v1).
 * /v1/models lists more than a key can call. Switch with NVIDIA_MODEL and a
 * restart, and benchmark the candidate on this key first. Never use a 100B+ model.
 */

export const DEFAULT_MODEL = "nvidia/nemotron-3.5-bolt-e4b";

export const DEFAULT_MODEL_WHY =
  "Measured on the owner's free NVIDIA key with the full persona (commit cf02f51, before this prompt change). Thai time-to-first-token averaged 742ms (556–1238). English averaged 1263ms, or 963ms without one 5169ms outlier. Language switching and in-call memory worked. Gemma 3 4B and 12B are listed by /v1/models but return 404 on this key.";

export type ModelNote = {
  id: string;
  why: string;
};

/** Candidates that produced reply text. Benchmark again before switching. */
export const FALLBACK_MODELS: readonly ModelNote[] = [
  {
    id: "poolside/laguna-xs-2.1",
    why: "Produced a real reply on the owner's key. Time-to-first-token was about 2.2s, over the 2 second line. Benchmark it again before switching.",
  },
  {
    id: "thinkingmachines/inkling-2-small",
    why: "Produced a real reply, but about 6.9s to the first token. Benchmark it again before switching. Too slow to leave on for a phone call.",
  },
];

/**
 * Listed or tried, and not usable on the measured free key.
 * Kept so nobody switches to them without a fresh bench that succeeds.
 */
export const UNAVAILABLE_MODELS: readonly ModelNote[] = [
  {
    id: "google/gemma-3-4b-it",
    why: "Listed in /v1/models, but this key gets 404 Function not found.",
  },
  {
    id: "google/gemma-3-12b-it",
    why: "Listed in /v1/models, but this key gets 404 Function not found.",
  },
  {
    id: "thinkingmachines/inkling-2-mini",
    why: "Streams only reasoning_content and never produces reply text within max_tokens.",
  },
  {
    id: "minimaxai/minimax-m3.1-flash",
    why: "Reasoning only, no reply text, on the owner's bench.",
  },
  {
    id: "nvidia/nemotron-3.5-lightning-30b-a3b",
    why: "Reasoning only, no reply text, on the owner's bench.",
  },
  {
    id: "stepfun-ai/step-5-preview",
    why: "Reasoning only, no reply text, on the owner's bench.",
  },
  {
    id: "z-ai/glm-5.3-flash",
    why: "Timed out on the owner's bench.",
  },
  {
    id: "nvidia/riva-translate-4b-instruct-v2",
    why: "Translated the prompt instead of answering as Yai.",
  },
];

export const BUDGET_MS = 2000;

export function fallbackLines(): string[] {
  return FALLBACK_MODELS.map(
    (model) => `${model.id} — ${model.why} Benchmark it on this key before switching.`,
  );
}

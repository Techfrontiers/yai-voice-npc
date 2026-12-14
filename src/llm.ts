import { contentFromChunk, hasReasoning, iterateSseData, SpokenFilter, streamError, stripMarkup } from "./sse.js";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export interface LlmClient {
  stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string>;
  warmup?(): void;
}

export type LlmOptions = {
  apiKey: string;
  model: string;
  baseUrl: string;
  temperature?: number;
  maxTokens: number;
  reasoningEffort?: string;
  warmupCooldownMs?: number;
  fetchImpl?: typeof fetch;
};

const EXPLICIT_EFFORTS = new Set(["none", "minimal", "low", "medium", "high"]);

export function isGeminiOpenAiEndpoint(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname.toLowerCase() === "generativelanguage.googleapis.com";
  } catch {
    return false;
  }
}

function normalizedModelName(model: string): string {
  return model.trim().toLowerCase().replace(/^models\//, "");
}

/**
 * Pick the lowest valid reasoning effort for latency-critical voice turns.
 * Explicit LLM_REASONING_EFFORT wins; "default" omits the field.
 * Note: gemini-3.8-flash rejects "minimal" and requires at least "low".
 */
export function resolveReasoningEffort(
  baseUrl: string,
  model: string,
  configured?: string,
): string | undefined {
  const value = configured?.trim().toLowerCase();
  if (value === "default") return undefined;
  if (value && EXPLICIT_EFFORTS.has(value)) return value;
  if (!isGeminiOpenAiEndpoint(baseUrl)) return undefined;
  const name = normalizedModelName(model);
  if (/^gemini-2\.5-flash/.test(name)) return "none";
  if (/^gemini-(?:3\.1-flash-lite|3\.5-flash-lite|3\.6-flash|3-flash)/.test(name)) return "minimal";
  if (/^gemini-(?:3\.5-flash|3\.7-flash|3\.8-flash|4-)/.test(name)) return "low";
  return undefined;
}

/** Gemini 3.5+ and 4 deprecate sampling parameters such as temperature. */
export function shouldOmitTemperature(baseUrl: string, model: string): boolean {
  if (!isGeminiOpenAiEndpoint(baseUrl)) return false;
  return /^gemini-(?:3\.[5-9]|4)/.test(normalizedModelName(model));
}

/**
 * Streaming chat on the configured OpenAI-compatible endpoint, including Gemini.
 * Reasoning traces are dropped. Only speakable text is yielded.
 */
export class StreamingLlm implements LlmClient {
  private readonly fetchImpl: typeof fetch;
  private readonly warmupCooldownMs: number;
  private lastActivityAt = 0;
  private warming = false;

  constructor(private readonly options: LlmOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.warmupCooldownMs = options.warmupCooldownMs ?? 10_000;
  }

  /** Pre-warm DNS/TCP/TLS during the greeting so Turn 1 skips cold-start handshake. */
  warmup(): void {
    if (this.warming) return;
    const now = Date.now();
    if (now - this.lastActivityAt < this.warmupCooldownMs) return;
    let origin: string;
    try {
      const parsed = new URL(this.options.baseUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
      origin = parsed.origin;
    } catch {
      return;
    }
    this.warming = true;
    this.lastActivityAt = now;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3_000);
    timer.unref?.();
    void Promise.resolve(this.fetchImpl(origin, { method: "HEAD", signal: ac.signal }))
      .then((res) => res.body?.cancel())
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        this.lastActivityAt = Date.now();
        this.warming = false;
      });
  }

  async *stream(messages: ChatMessage[], signal: AbortSignal): AsyncGenerator<string> {
    this.lastActivityAt = Date.now();
    const reasoningEffort = resolveReasoningEffort(
      this.options.baseUrl,
      this.options.model,
      this.options.reasoningEffort,
    );
    const includeTemperature =
      this.options.temperature !== undefined &&
      !shouldOmitTemperature(this.options.baseUrl, this.options.model);
    const response = await this.fetchImpl(`${this.options.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        model: this.options.model,
        messages,
        stream: true,
        ...(includeTemperature ? { temperature: this.options.temperature } : {}),
        max_tokens: this.options.maxTokens,
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      }),
      signal,
    });
    this.lastActivityAt = Date.now();

    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => "");
      throw new Error(`LLM ${response.status}: ${detail.slice(0, 300)}`);
    }

    const filter = new SpokenFilter();
    let sawReasoning = false;
    let yielded = false;
    for await (const data of iterateSseData(response.body)) {
      if (signal.aborted) return;
      if (data.trim() === "[DONE]") break;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }
      const failure = streamError(parsed);
      if (failure) throw new Error(`LLM stream: ${failure}`);
      if (hasReasoning(parsed)) sawReasoning = true;
      const token = contentFromChunk(parsed);
      if (!token) continue;
      const spoken = stripMarkup(filter.push(token));
      if (spoken) {
        yielded = true;
        yield spoken;
      }
    }
    if (signal.aborted) return;
    const tail = stripMarkup(filter.flush());
    if (tail) {
      yielded = true;
      yield tail;
    }
    if (!yielded && sawReasoning) {
      throw new Error(
        `LLM stream: reasoning only, no reply text from ${this.options.model}`,
      );
    }
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === "AbortError" || err.message === "aborted");
}

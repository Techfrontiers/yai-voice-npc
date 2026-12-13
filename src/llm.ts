import { contentFromChunk, hasReasoning, iterateSseData, SpokenFilter, streamError, stripMarkup } from "./sse.js";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export interface LlmClient {
  stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string>;
}

export type LlmOptions = {
  apiKey: string;
  model: string;
  baseUrl: string;
  temperature: number;
  maxTokens: number;
  fetchImpl?: typeof fetch;
};

/**
 * OpenAI-compatible streaming chat against NVIDIA's free API
 * (https://integrate.api.nvidia.com/v1/chat/completions).
 * Reasoning traces are dropped. Only speakable text is yielded.
 */
export class NvidiaLlm implements LlmClient {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: LlmOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async *stream(messages: ChatMessage[], signal: AbortSignal): AsyncGenerator<string> {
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
        temperature: this.options.temperature,
        max_tokens: this.options.maxTokens,
        ...(process.env.LLM_REASONING_EFFORT ? { reasoning_effort: process.env.LLM_REASONING_EFFORT } : {}),
      }),
      signal,
    });

    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => "");
      throw new Error(`NVIDIA ${response.status}: ${detail.slice(0, 300)}`);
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
      if (failure) throw new Error(`NVIDIA stream: ${failure}`);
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
        `NVIDIA stream: reasoning only, no reply text from ${this.options.model}`,
      );
    }
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === "AbortError" || err.message === "aborted");
}

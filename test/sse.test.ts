import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveReasoningEffort,
  shouldOmitTemperature,
  StreamingLlm,
  type ChatMessage,
} from "../src/llm.js";
import { SpokenFilter, iterateSseData } from "../src/sse.js";

test("spoken filter drops think traces split across chunks and keeps token spaces", () => {
  const filter = new SpokenFilter();
  assert.equal(filter.push("<thi"), "");
  assert.equal(filter.push("nk>secret</thi"), "");
  assert.equal(filter.push("nk>Hello"), "Hello");
  assert.equal(filter.push(" there"), " there");
  assert.equal(filter.flush(), "");
});

test("SSE frames can be split and still yield content tokens", async () => {
  const payload =
    'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n' +
    'data: {"choices":[{"delta":{"reasoning_content":"hidden","content":"lo"}}]}\n\n' +
    "data: [DONE]\n\n";
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const bytes = new TextEncoder().encode(payload);
      controller.enqueue(bytes.slice(0, 12));
      controller.enqueue(bytes.slice(12));
      controller.close();
    },
  });
  const events: string[] = [];
  for await (const event of iterateSseData(stream)) events.push(event);
  assert.deepEqual(events, [
    '{"choices":[{"delta":{"content":"Hel"}}]}',
    '{"choices":[{"delta":{"reasoning_content":"hidden","content":"lo"}}]}',
    "[DONE]",
  ]);
});

test("Gemini uses the configured compatible endpoint, streams content and skips reasoning", async () => {
  const frames = [
    chunk({ content: "<think>plan</think>" }),
    chunk({ content: "**Hello**" }),
    chunk({ content: " there" }),
    "data: [DONE]\n\n",
  ];
  const llm = new StreamingLlm({
    apiKey: "test",
    model: "gemini-3.8-flash",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    temperature: 0.7,
    maxTokens: 40,
    fetchImpl: async (url, init) => {
      assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, "gemini-3.8-flash");
      assert.equal(body.stream, true);
      return new Response(streamOf(frames.join("")), {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    },
  });
  const messages: ChatMessage[] = [{ role: "user", content: "hi" }];
  const tokens: string[] = [];
  for await (const token of llm.stream(messages, new AbortController().signal)) tokens.push(token);
  assert.deepEqual(tokens, ["Hello", " there"]);
});

test("a stream of only reasoning_content is an error", async () => {
  const llm = new StreamingLlm({
    apiKey: "test",
    model: "thinkingmachines/inkling-2-mini",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    temperature: 0.7,
    maxTokens: 40,
    fetchImpl: async () =>
      new Response(
        streamOf(
          [
            chunk({ reasoning_content: "planning a reply" }),
            chunk({ reasoning_content: " still planning" }),
            "data: [DONE]\n\n",
          ].join(""),
        ),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      ),
  });
  await assert.rejects(
    () => collect(llm),
    /reasoning only, no reply text/,
  );
});

test("resolveReasoningEffort picks the lowest valid level per Gemini model and respects overrides", () => {
  const gemini = "https://generativelanguage.googleapis.com/v1beta/openai";
  const nvidia = "https://integrate.api.nvidia.com/v1";

  assert.equal(resolveReasoningEffort(gemini, "gemini-3.8-flash"), "low");
  assert.equal(resolveReasoningEffort(gemini, "gemini-3.5-flash-lite"), "minimal");
  assert.equal(resolveReasoningEffort(gemini, "gemini-3.1-flash-lite"), "minimal");
  assert.equal(resolveReasoningEffort(gemini, "gemini-3.6-flash"), "minimal");
  assert.equal(resolveReasoningEffort(gemini, "gemini-2.5-flash-lite"), "none");
  assert.equal(resolveReasoningEffort(gemini, "gemini-3.8-flash", "default"), undefined);
  assert.equal(resolveReasoningEffort(gemini, "gemini-3.8-flash", "high"), "high");
  assert.equal(resolveReasoningEffort(nvidia, "nvidia/nemotron-3.5-bolt-e4b"), undefined);
  assert.equal(resolveReasoningEffort(nvidia, "nvidia/nemotron-3.5-bolt-e4b", "low"), "low");
});

test("StreamingLlm omits temperature on Gemini 3.5+ and sends temperature on NVIDIA", async () => {
  const gemini = "https://generativelanguage.googleapis.com/v1beta/openai";
  const nvidia = "https://integrate.api.nvidia.com/v1";

  assert.equal(shouldOmitTemperature(gemini, "gemini-3.5-flash-lite"), true);
  assert.equal(shouldOmitTemperature(gemini, "gemini-3.6-flash"), true);
  assert.equal(shouldOmitTemperature(gemini, "gemini-3.8-flash"), true);
  assert.equal(shouldOmitTemperature(nvidia, "nvidia/nemotron-3.5-bolt-e4b"), false);

  const bodies: Array<Record<string, unknown>> = [];
  const capture = async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(streamOf(chunk({ content: "ok" }) + "data: [DONE]\n\n"), {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };

  const gem = new StreamingLlm({
    apiKey: "test",
    model: "gemini-3.5-flash-lite",
    baseUrl: gemini,
    temperature: 0.7,
    maxTokens: 40,
    fetchImpl: capture,
  });
  await collect(gem);
  assert.equal(bodies[0]?.reasoning_effort, "minimal");
  assert.equal("temperature" in (bodies[0] ?? {}), false);

  const nv = new StreamingLlm({
    apiKey: "test",
    model: "nvidia/nemotron-3.5-bolt-e4b",
    baseUrl: nvidia,
    temperature: 0.7,
    maxTokens: 40,
    fetchImpl: capture,
  });
  await collect(nv);
  assert.equal(bodies[1]?.temperature, 0.7);
  assert.equal("reasoning_effort" in (bodies[1] ?? {}), false);
});

test("StreamingLlm.warmup sends one HEAD to origin, deduplicates within cooldown, and swallows errors", async () => {
  const hits: Array<{ url: string; method?: string }> = [];
  const llm = new StreamingLlm({
    apiKey: "test",
    model: "gemini-3.5-flash-lite",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    maxTokens: 40,
    warmupCooldownMs: 60_000,
    fetchImpl: async (url, init) => {
      hits.push({ url: String(url), method: init?.method });
      throw new Error("network down");
    },
  });
  llm.warmup();
  llm.warmup();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(hits, [{ url: "https://generativelanguage.googleapis.com", method: "HEAD" }]);
});

async function collect(llm: StreamingLlm): Promise<string[]> {
  const tokens: string[] = [];
  for await (const token of llm.stream([{ role: "user", content: "hi" }], new AbortController().signal)) {
    tokens.push(token);
  }
  return tokens;
}

function chunk(delta: Record<string, string>): string {
  return `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
}

function streamOf(payload: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(payload));
      controller.close();
    },
  });
}

import assert from "node:assert/strict";
import test from "node:test";
import { NvidiaLlm, type ChatMessage } from "../src/llm.js";
import { SpokenFilter, iterateSseData } from "../src/sse.js";

test("spoken filter drops think traces split across chunks and keeps token spaces", () => {
  const filter = new SpokenFilter();
  assert.equal(filter.push("<thi"), "");
  assert.equal(filter.push("nk>secret</thi"), "");
  assert.equal(filter.push("nk>Hello"), "Hello");
  assert.equal(filter.push(" look-oei"), " look-oei");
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

test("NVIDIA streaming yields speakable tokens and skips reasoning", async () => {
  const frames = [
    chunk({ content: "<think>plan</think>" }),
    chunk({ content: "**Hello**" }),
    chunk({ content: " look-oei" }),
    "data: [DONE]\n\n",
  ];
  const llm = new NvidiaLlm({
    apiKey: "test",
    model: "nvidia/nemotron-3.5-bolt-e4b",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    temperature: 0.7,
    maxTokens: 40,
    fetchImpl: async () =>
      new Response(streamOf(frames.join("")), {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
  });
  const messages: ChatMessage[] = [{ role: "user", content: "hi" }];
  const tokens: string[] = [];
  for await (const token of llm.stream(messages, new AbortController().signal)) tokens.push(token);
  assert.deepEqual(tokens, ["Hello", " look-oei"]);
});

test("a stream of only reasoning_content is an error", async () => {
  const llm = new NvidiaLlm({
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

async function collect(llm: NvidiaLlm): Promise<string[]> {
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

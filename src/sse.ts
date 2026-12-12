/**
 * Pull `data:` payloads out of an OpenAI-style server-sent stream.
 * A single leading space after the colon is discarded (SSE spec). Further
 * spaces belong to the token and are kept.
 */
export async function* iterateSseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");
      let splitAt = buffer.indexOf("\n\n");
      while (splitAt !== -1) {
        const raw = buffer.slice(0, splitAt);
        buffer = buffer.slice(splitAt + 2);
        const payload = eventData(raw);
        if (payload !== undefined) yield payload;
        splitAt = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode();
    buffer = buffer.replace(/\r\n/g, "\n");
    if (buffer.trim()) {
      const payload = eventData(buffer);
      if (payload !== undefined) yield payload;
    }
  } finally {
    reader.releaseLock();
  }
}

function eventData(raw: string): string | undefined {
  const lines: string[] = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const value = line.slice(5);
    lines.push(value.startsWith(" ") ? value.slice(1) : value);
  }
  if (lines.length === 0) return undefined;
  return lines.join("\n");
}

/** Drop `<think>...</think>` traces so they are never spoken. */
export class SpokenFilter {
  private pending = "";
  private inThink = false;

  push(chunk: string): string {
    this.pending += chunk;
    let spoken = "";
    while (this.pending.length > 0) {
      if (this.inThink) {
        const end = this.pending.indexOf("</think>");
        if (end === -1) {
          const hold = partialTagSuffix(this.pending, "</think>");
          this.pending = this.pending.slice(this.pending.length - hold);
          return spoken;
        }
        this.pending = this.pending.slice(end + "</think>".length);
        this.inThink = false;
        continue;
      }
      const start = this.pending.indexOf("<think>");
      if (start === -1) {
        const hold = partialTagSuffix(this.pending, "<think>");
        spoken += this.pending.slice(0, this.pending.length - hold);
        this.pending = this.pending.slice(this.pending.length - hold);
        return spoken;
      }
      spoken += this.pending.slice(0, start);
      this.pending = this.pending.slice(start + "<think>".length);
      this.inThink = true;
    }
    return spoken;
  }

  flush(): string {
    if (this.inThink) {
      this.pending = "";
      this.inThink = false;
      return "";
    }
    const rest = this.pending;
    this.pending = "";
    return rest;
  }
}

function partialTagSuffix(text: string, tag: string): number {
  const max = Math.min(text.length, tag.length - 1);
  for (let len = max; len > 0; len -= 1) {
    if (tag.startsWith(text.slice(-len))) return len;
  }
  return 0;
}

export function hasReasoning(parsed: unknown): boolean {
  const delta = deltaOf(parsed);
  if (!delta) return false;
  const reasoning =
    (delta as { reasoning_content?: unknown; reasoning?: unknown }).reasoning_content ??
    (delta as { reasoning?: unknown }).reasoning;
  return typeof reasoning === "string" && reasoning.trim().length > 0;
}

function deltaOf(parsed: unknown): object | undefined {
  if (!parsed || typeof parsed !== "object") return undefined;
  const choice = (parsed as { choices?: unknown[] }).choices?.[0];
  if (!choice || typeof choice !== "object") return undefined;
  const delta =
    (choice as { delta?: unknown; message?: unknown }).delta ??
    (choice as { message?: unknown }).message;
  if (!delta || typeof delta !== "object") return undefined;
  return delta;
}

export function contentFromChunk(parsed: unknown): string {
  const delta = deltaOf(parsed);
  if (!delta) return "";
  const content = (delta as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

export function streamError(parsed: unknown): string | undefined {
  if (!parsed || typeof parsed !== "object" || !("error" in parsed)) return undefined;
  const error = (parsed as { error?: unknown }).error;
  if (!error || typeof error !== "object") return "NVIDIA stream error";
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" ? message : "NVIDIA stream error";
}

/** Asterisks and hashes are markdown, not speech. */
export function stripMarkup(text: string): string {
  return text.replace(/[*#`]/g, "");
}

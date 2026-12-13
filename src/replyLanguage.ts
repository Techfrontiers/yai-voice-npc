import type { CallerLanguage } from "./language.js";

// The old English prompt taught the model a romanized Thai address. Hold
// only a possible prefix of that phrase, even across multiple SSE chunks.
const address = /(?:look|luuk|luk)[\s‐‑–-]?(?:oei|oey|oeuy)/gi;
const partial = /[,\s]{0,8}(?:l|lo|loo|lu|luu|(?:look|luuk|luk)[\s‐‑–-]?(?:o|oe|oeu)?)$|[,\s]{1,8}$/i;

/** Stream in the selected script. Names should be spelled in that script by the model. */
export class ReplyLanguage {
  private pending = "";
  private started = false;
  filtered = false;

  constructor(private readonly lang: CallerLanguage) {}

  push(chunk: string, last = false): string {
    const input = this.pending + chunk;
    this.pending = "";
    let text = this.lang === "th"
      ? input.replace(/\p{Script=Latin}+/gu, "")
      : input.replace(/\p{Script=Thai}+/gu, "").replace(address, "");
    if (text !== input) this.filtered = true;
    if (this.filtered) {
      text = text.replace(/[, ]+([.?!,])/g, "$1").replace(/ {2,}/g, " ");
    }
    if (!last && this.lang === "en") {
      this.pending = text.match(partial)?.[0] ?? "";
      text = text.slice(0, text.length - this.pending.length);
    }
    // Never start synthesis with leftover punctuation from a rejected reply.
    if (!this.started) {
      if (!/[\p{L}\p{N}]/u.test(text)) return "";
      this.started = true;
      if (this.filtered) text = text.replace(/^[\s.,!?‐‑–-]+/, "");
    }
    return text;
  }
}

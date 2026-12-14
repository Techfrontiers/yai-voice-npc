import type { CallerLanguage, LanguageMode } from "./language.js";
import type { ChatMessage } from "./llm.js";

export type ChatTurn = {
  role: "user" | "assistant";
  content: string;
};

/**
 * In-call memory. An interrupt keeps only the words the caller actually heard
 * (`utteranceUntilInterrupt`), so the next turn does not "remember" a sentence
 * that was cut off.
 */
export class Session {
  readonly history: ChatTurn[] = [];
  language: CallerLanguage;
  /** BCP-47 language for the relay voice. Starts at multi. */
  relayLanguage = "multi";
  private playbackOpen = false;
  private interruptedFlag = false;

  constructor(language: CallerLanguage, greeting: string, readonly mode: LanguageMode = "auto") {
    this.language = language;
    const text = greeting.trim();
    if (text) {
      this.history.push({ role: "assistant", content: text });
      this.playbackOpen = true;
    }
  }

  noteUser(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.playbackOpen = false;
    this.history.push({ role: "user", content: trimmed });
  }

  commitAssistant(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.history.push({ role: "assistant", content: trimmed });
    this.playbackOpen = true;
  }

  /**
   * Caller barged in.
   * If the latest line is still playing, keep only what was heard.
   * An empty interrupt means none of it was played, so that line is dropped.
   * If a reply is still being generated, store `heard` when there is any.
   */
  hearOnly(heard: string): void {
    this.interruptedFlag = true;
    const text = heard.trim();
    const last = this.history[this.history.length - 1];
    if (this.playbackOpen && last?.role === "assistant") {
      if (text) last.content = text;
      else this.history.pop();
      this.playbackOpen = false;
      return;
    }
    if (!text) return;
    if (last?.role === "assistant" && last.content === text) return;
    this.history.push({ role: "assistant", content: text });
    this.playbackOpen = false;
  }

  consumeInterrupted(): boolean {
    const was = this.interruptedFlag;
    this.interruptedFlag = false;
    return was;
  }

  messagesForModel(system: string, limit = 30): ChatMessage[] {
    return [{ role: "system", content: system }, ...this.history.slice(-limit)];
  }
}

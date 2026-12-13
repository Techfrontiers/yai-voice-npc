export type SpeakerEvent = "clientStart" | "clientStop" | "agentStart" | "agentStop" | "unparsed" | "other";

export function speakerEvent(name: unknown, value: unknown): SpeakerEvent {
  if (name !== "clientSpeaking" && name !== "agentSpeaking") return "other";
  if (value && typeof value === "object" && "speaking" in value) value = value.speaking;
  if (typeof value === "string") value = value.toLowerCase();
  if (value === true || value === "true" || value === "on" || value === "start") {
    return name === "clientSpeaking" ? "clientStart" : "agentStart";
  }
  if (value === false || value === "false" || value === "off" || value === "stop") {
    return name === "clientSpeaking" ? "clientStop" : "agentStop";
  }
  return "unparsed";
}

// Arrival times of Relay events at this WebSocket. The handset's network and
// speaker delay are outside this measurement. Keep no audio, tokens or IDs.
export class SpeakerTiming {
  private stop?: number;
  private reply?: { stop: number; prompt: number; sent?: number };

  startPrompt(at: number): void {
    this.reply = this.stop !== undefined && at >= this.stop && at - this.stop < 10_000
      ? { stop: this.stop, prompt: at } : undefined;
    this.stop = undefined;
  }

  firstText(at: number): void {
    if (this.reply && this.reply.sent === undefined) this.reply.sent = at;
  }

  interrupt(): void {
    this.reply = undefined;
    this.stop = undefined;
  }

  event(name: unknown, value: unknown, at: number) {
    return this.observe(speakerEvent(name, value), at);
  }

  observe(event: SpeakerEvent, at: number) {
    if (event === "clientStart") this.interrupt();
    if (event === "clientStop" && !this.reply) this.stop ??= at;
    if (event !== "agentStart") return;
    const turn = this.reply;
    this.interrupt();
    if (turn?.sent === undefined || at < turn.sent || at - turn.stop > 30_000) return;
    return {
      gapMs: at - turn.stop,
      promptMs: turn.prompt - turn.stop,
      appMs: turn.sent - turn.prompt,
      playbackMs: at - turn.sent,
    };
  }
}

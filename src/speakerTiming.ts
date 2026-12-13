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
    const on = value === true || value === "true";
    const off = value === false || value === "false";
    if (name === "clientSpeaking") {
      if (on) this.interrupt();
      if (off && !this.reply) this.stop ??= at;
    }
    if (name !== "agentSpeaking" || !on) return;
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

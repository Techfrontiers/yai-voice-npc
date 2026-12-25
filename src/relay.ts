import type { WebSocket } from "ws";
import type { Config } from "./config.js";
import { closingPrompt, FarewellTimer, isFarewell, isSignOffReply, quickReply } from "./farewell.js";
import { bcp47, callLanguage, detectCallerLanguage, type CallerLanguage } from "./language.js";
import { isAbortError, type LlmClient } from "./llm.js";
import { LatencyTracker, roundMs } from "./latency.js";
import { busyLine, fallbackLine, goodbyeLine, HINTS, silenceNudge, SWITCH_RECAP_CUE, systemPrompt } from "./persona.js";
import { ReplyLanguage } from "./replyLanguage.js";
import { maskCaller } from "./rateLimit.js";
import { speakerEvent, SpeakerTiming } from "./speakerTiming.js";
import { Session } from "./session.js";

const SILENCE_NUDGE_MS = 30_000;
const SILENCE_HANGUP_MS = 25_000;

export type LiveCall = {
  session: Session;
  caller: string;
  callSid: string;
};

type SetupMessage = {
  type: "setup";
  sessionId?: string;
  callSid?: string;
  from?: string;
  to?: string;
  connectionType?: string;
  customParameters?: Record<string, string>;
};

type PromptMessage = {
  type: "prompt";
  voicePrompt?: string;
  lang?: string;
  last?: boolean;
};

type InterruptMessage = {
  type: "interrupt";
  utteranceUntilInterrupt?: string;
  durationUntilInterruptMs?: number;
};

type DtmfMessage = {
  type: "dtmf";
  digit?: string;
};

export type RelayDeps = {
  config: Config;
  llm: LlmClient;
  tracker: LatencyTracker;
  log: (line: string) => void;
  calls: Map<string, LiveCall>;
  onAdopt: (callSid: string, from: string | undefined, reserved: boolean) => boolean;
  onRelease: (callSid: string) => void;
};

type Outbound = {
  type: string;
  token?: string;
  last?: boolean;
  lang?: string;
  ttsLanguage?: string;
  transcriptionLanguage?: string;
  hints?: string;
  handoffData?: string;
};

function warnModel(deps: RelayDeps, summary: { avgFirstSpokenMs: number; failures: number; empties: number }): void {
  if (deps.tracker.consumeWarning()) {
    deps.log(
      `[yai] average time to send the first text token is ${roundMs(summary.avgFirstSpokenMs)}ms, over 2000ms. Compare modelFirstToken with relayGap in /health.`,
    );
  }
  if (deps.tracker.consumeBrokenWarning()) {
    deps.log(
      `[yai] model ${deps.config.nvidiaModel} is broken on this key (failed=${summary.failures} empty=${summary.empties}). Compare modelFirstToken with relayGap in /health.`,
    );
  }
}

export function attachRelay(ws: WebSocket, deps: RelayDeps): void {
  const speakers = new SpeakerTiming();
  let chain: Promise<void> = Promise.resolve();
  let call: LiveCall | undefined;
  let inflight: AbortController | undefined;
  let clearSilence: (() => void) | undefined;
  let clearDuration: (() => void) | undefined;
  let nudged = false;
  let closed = false;
  let waitingForText = false;
  let closingTurn = false;
  let awaitingSignOff = false;
  let recapAbortProtectedUntil = 0;
  const farewell = new FarewellTimer(() => endCall("goodbye"));

  const send = (message: Outbound): void => {
    if (ws.readyState !== ws.OPEN) return;
    ws.send(JSON.stringify(message));
  };

  const stopSilence = (): void => {
    clearSilence?.();
    clearSilence = undefined;
  };

  const armSilence = (): void => {
    stopSilence();
    const lang = call?.session.language ?? "th";
    const wait = nudged ? SILENCE_HANGUP_MS : SILENCE_NUDGE_MS;
    const timer = setTimeout(() => {
      if (closed || !call) return;
      if (!nudged) {
        awaitingSignOff = false;
        nudged = true;
        const line = silenceNudge(lang);
        send({ type: "text", token: line, last: true, lang: bcp47(lang) });
        call.session.commitAssistant(line);
        armSilence();
        return;
      }
      // An unattended line should not read personal details aloud.
      const line = goodbyeLine(lang);
      farewell.begin();
      send({ type: "text", token: line, last: true, lang: bcp47(lang) });
      call.session.commitAssistant(line);
      farewell.sent();
    }, wait);
    timer.unref?.();
    clearSilence = () => clearTimeout(timer);
  };

  function endCall(reason: string): void {
    if (closed || !call) return;
    closed = true;
    inflight?.abort();
    farewell.cancel();
    stopSilence();
    clearDuration?.();
    send({ type: "end", handoffData: JSON.stringify({ reason }) });
    ws.close();
  }

  // Suspend before transcription finishes so a last-second correction wins.
  function resumeConversation(): void {
    if (closed || (!farewell.active && !closingTurn)) return;
    awaitingSignOff = farewell.active;
    farewell.cancel();
    if (closingTurn) inflight?.abort();
    closingTurn = false;
    nudged = false;
    armSilence();
  }

  const handleInterrupt = (message: InterruptMessage): void => {
    const heard = message.utteranceUntilInterrupt ?? "";
    if (performance.now() < recapAbortProtectedUntil) {
      deps.log(
        `[yai] interrupt ignored during dtmf recap call=${call?.callSid ?? "?"} playedChars=${heard.length} after=${message.durationUntilInterruptMs ?? "?"}ms`,
      );
      return;
    }
    resumeConversation();
    deps.tracker.interrupts += 1;
    deps.log(
      `[yai] interrupt call=${call?.callSid ?? "?"} playedChars=${heard.length} after=${message.durationUntilInterruptMs ?? "?"}ms`,
    );
    inflight?.abort();
    speakers.interrupt();
    call?.session.hearOnly(heard);
    if (call && !closed) armSilence();
  };

  const handleSetup = (message: SetupMessage): void => {
    const sessionId = message.sessionId || message.callSid || `local-${Date.now()}`;
    const callSid = message.callSid || sessionId;
    const reserved = message.customParameters?.rateReserved === "1";
    const previous = message.connectionType === "reconnect" ? deps.calls.get(sessionId) : undefined;
    const params = message.customParameters;
    const profile = callLanguage(message.from, params?.YaiLanguage);
    // Use the sanitized TwiML selection even if the setup omits the browser identity.
    const mode = params?.YaiLanguage === "th" || params?.YaiLanguage === "en" ? params.YaiLanguage : "auto";
    const initial = mode !== "auto" ? mode
      : params?.YaiInitial === "th" || params?.YaiInitial === "en" ? params.YaiInitial : profile.initial;
    if (!deps.onAdopt(callSid, message.from, reserved)) {
      const lang = previous?.session.language ?? initial;
      deps.log(`[yai] rejected ${previous ? "reconnect" : "websocket"} from=${maskCaller(message.from)} reason=rate-limit`);
      send({ type: "text", token: busyLine(lang), last: true, lang: bcp47(lang) });
      send({ type: "end", handoffData: JSON.stringify({ reason: "rate-limit" }) });
      ws.close();
      return;
    }
    if (previous) {
      call = previous;
      deps.log(`[yai] reconnect session=${sessionId} from=${maskCaller(message.from)}`);
    } else {
      call = {
        session: new Session(initial, deps.config.welcomeGreeting[initial], mode),
        caller: message.from ?? "anonymous",
        callSid,
      };
      call.session.relayLanguage = bcp47(initial);
      deps.calls.set(sessionId, call);
      deps.log(`[yai] setup session=${sessionId} from=${maskCaller(message.from)}`);
    }
    if (!call) return;
    deps.llm.warmup?.();
    const minutes = deps.config.maxCallMinutes;
    if (minutes > 0) {
      const timer = setTimeout(() => {
        deps.log(`[yai] max call length reached call=${callSid}`);
        endCall("max-duration");
      }, minutes * 60 * 1000);
      timer.unref?.();
      clearDuration = () => clearTimeout(timer);
    }
    armSilence();
  };

  function applyLanguage(detected: CallerLanguage): "th-TH" | "en-US" {
    const target = bcp47(detected);
    if (!call) return target;
    call.session.language = detected;
    if (target !== call.session.relayLanguage) {
      if (call.session.relayLanguage !== "multi") deps.tracker.languageSwitches += 1;
      const sttProvider = detected === "th" ? deps.config.sttProviderTh : "Deepgram";
      send({
        type: "language",
        ttsLanguage: target,
        ...(deps.config.multilingualStt
          ? {}
          : {
              transcriptionLanguage: target,
              ...(sttProvider === "Google" ? {} : { hints: HINTS[detected] }),
            }),
      });
      call.session.relayLanguage = target;
      deps.log(`[yai] language ${target} call=${call.callSid}`);
    }
    return target;
  }

  const handleDtmf = (message: DtmfMessage): void => {
    if (closed || !call) return;
    const digit = String(message.digit ?? "").trim();
    if (digit !== "1" && digit !== "2") return;
    resumeConversation();
    stopSilence();
    inflight?.abort();
    speakers.interrupt();
    const detected: CallerLanguage = digit === "1" ? "th" : "en";
    if (call.session.mode !== "auto") call.session.mode = detected;
    const target = applyLanguage(detected);
    const ack = detected === "th"
      ? "กลับมาคุยภาษาไทยแล้วนะจ๊ะ"
      : "Alright sweetheart, let's speak English now!";
    const hasContext = call.session.history.some(turn => turn.role === "user");
    deps.log(`[yai] dtmf=${digit} forced language=${target} recap=${hasContext} call=${call.callSid}`);
    if (!hasContext) {
      send({ type: "text", token: ack, last: true, lang: target });
      call.session.commitAssistant(ack);
      armSilence();
      return;
    }
    const generation = performance.now();
    recapAbortProtectedUntil = generation + 1_500;
    chain = chain
      .then(async () => {
        if (closed || !call || call.session.language !== detected) return;
        await streamReply({
          text: "",
          detected,
          target,
          closing: false,
          started: generation,
          cue: SWITCH_RECAP_CUE[detected],
          prefixAck: ack,
        });
      })
      .catch((err: unknown) => {
        const detail = err instanceof Error ? err.message : String(err);
        deps.log(`[yai] ERROR dtmf recap handler: ${detail}`);
      });
  };

  type StreamTurn = {
    text: string;
    detected: CallerLanguage;
    target: "th-TH" | "en-US";
    closing: boolean;
    started: number;
    cue?: string;
    prefixAck?: string;
  };

  const streamReply = async ({
    text,
    detected,
    target,
    closing,
    started,
    cue,
    prefixAck,
  }: StreamTurn): Promise<void> => {
    if (closed || !call) return;
    const ac = new AbortController();
    inflight = ac;
    waitingForText = !prefixAck;
    closingTurn = closing;
    let llmFirst: number | undefined;
    let spokenAt: number | undefined;
    let chunks = 0;
    let full = "";
    let pending = "";
    let sentAny = false;

    const speak = (token: string, last: boolean): void => {
      if (ac.signal.aborted) return;
      const outbound: Outbound = { type: "text", token, last };
      if (!sentAny) {
        outbound.lang = target;
        waitingForText = false;
        if (closing) farewell.begin();
      }
      sentAny = true;
      if (spokenAt === undefined && token) {
        spokenAt = performance.now();
        speakers.firstText(spokenAt);
      }
      send(outbound);
      if (closing && last) farewell.sent();
    };

    const commitText = (reply: string): string => (prefixAck ? `${prefixAck} ${reply}`.trim() : reply);

    if (prefixAck) {
      speak(`${prefixAck} `, false);
    }

    // Aborting the fetch also releases a pending SSE read. Callers who
    // interrupt or hang up must never hear the timeout recovery line.
    const idle = new AbortController();
    const signal = AbortSignal.any([ac.signal, idle.signal]);
    const armDeadline = () => setTimeout(() => idle.abort(), deps.config.modelIdleTimeoutMs);
    let deadline = armDeadline();
    try {
      const filter = new ReplyLanguage(detected);
      const emit = (chunkText: string): void => {
        if (!chunkText) return;
        full += chunkText;
        speak(chunkText, false);
      };
      const takeBoundary = (): string => {
        if (!pending) return "";
        if (detected === "th") {
          // Hold Thai replies together so ElevenLabs receives complete sentences
          // instead of mid-word fragments; split only on whitespace if very long.
          if (pending.length < 140) return "";
          const cut = Math.max(pending.lastIndexOf(" "), pending.lastIndexOf("\n"));
          if (cut <= 0) return "";
          const out = pending.slice(0, cut + 1);
          pending = pending.slice(cut + 1);
          return out;
        }
        // Flush English at sentence boundaries to keep barge-in fast
        // without feeding mid-word chunks to TTS.
        const match = pending.match(/^([\s\S]*[.!?\n]+(?:\s+|$))/);
        if (!match) return "";
        const out = match[1];
        pending = pending.slice(out.length);
        return out;
      };
      const forward = (chunkText: string): void => {
        if (!chunkText) return;
        pending += chunkText;
        emit(takeBoundary());
      };
      const interrupted = prefixAck ? false : call.session.consumeInterrupted();
      const baseMessages = closing
        ? call.session.messagesForModel(closingPrompt(detected), 120)
        : call.session.messagesForModel(systemPrompt(detected, { interrupted }));
      // Gemini rejects requests ending on an assistant/model turn (HTTP 400),
      // so a keypad-triggered recap sends its instruction as the trailing user turn.
      const messages = cue ? [...baseMessages, { role: "user" as const, content: cue }] : baseMessages;
      for await (const chunk of deps.llm.stream(messages, signal)) {
        signal.throwIfAborted();
        clearTimeout(deadline);
        deadline = armDeadline();
        if (llmFirst === undefined) llmFirst = performance.now();
        chunks += 1;
        forward(filter.push(chunk));
      }
      signal.throwIfAborted();
      forward(filter.push("", true));
      const tail = pending;
      pending = "";
      const combined = full + tail;
      if (filter.filtered) deps.log(`[yai] filtered reply language lang=${detected} fallback=${!combined.trim()}`);
      if (!combined.trim() && filter.filtered) {
        if (prefixAck) {
          speak("", true);
          call.session.commitAssistant(prefixAck);
        } else {
          const line = closing ? goodbyeLine(detected) : fallbackLine(detected);
          speak(line, true);
          call.session.commitAssistant(line);
        }
      } else if (!combined.trim()) {
        const summary = deps.tracker.recordEmpty();
        deps.log(
          `[yai] ERROR empty reply from ${deps.config.nvidiaModel}. No speakable text. failed=${summary.failures} empty=${summary.empties}`,
        );
        warnModel(deps, summary);
        if (prefixAck) {
          speak("", true);
          call.session.commitAssistant(prefixAck);
        } else {
          const line = closing ? goodbyeLine(detected) : fallbackLine(detected);
          speak(line, true);
          call.session.commitAssistant(line);
        }
      } else {
        full = combined;
        speak(tail, true);
        call.session.commitAssistant(commitText(full));
      }
      if (llmFirst !== undefined && spokenAt !== undefined) {
        const timing = {
          llmFirstTokenMs: llmFirst - started,
          firstSpokenMs: spokenAt - started,
          totalMs: performance.now() - started,
        };
        const summary = deps.tracker.record(timing);
        deps.log(
          `[yai] turn lang=${detected} model=${deps.config.nvidiaModel} inChars=${text.length} outChars=${full.length} chunks=${chunks} llmTtft=${roundMs(timing.llmFirstTokenMs)}ms firstSpoken=${roundMs(timing.firstSpokenMs)}ms total=${roundMs(timing.totalMs)}ms avgFirstSpoken=${roundMs(summary.avgFirstSpokenMs)}ms n=${summary.n} failed=${summary.failures} empty=${summary.empties}`,
        );
        warnModel(deps, summary);
      }
      if (!closing) armSilence();
    } catch (err) {
      if (ac.signal.aborted || closed || (isAbortError(err) && !idle.signal.aborted)) return;
      const detail = err instanceof Error ? err.message : String(err);
      const summary = deps.tracker.recordFailure();
      if (idle.signal.aborted) {
        deps.log(`[yai] ERROR model idle timeout after ${deps.config.modelIdleTimeoutMs}ms`);
      } else if (/(?:NVIDIA|LLM) 404\b/.test(detail)) {
        deps.log(
          `[yai] ERROR model ${deps.config.nvidiaModel} returned 404. Check the configured endpoint and model ID. failed=${summary.failures} empty=${summary.empties}`,
        );
      } else if (/reasoning only/i.test(detail)) {
        deps.log(
          `[yai] ERROR model ${deps.config.nvidiaModel} streamed only reasoning_content and no reply text. failed=${summary.failures} empty=${summary.empties}`,
        );
      } else {
        deps.log(
          `[yai] ERROR model turn failed=${summary.failures} empty=${summary.empties}`,
        );
      }
      warnModel(deps, summary);
      const spoken = (full + pending).trim();
      if (spoken) {
        const rest = pending;
        pending = "";
        full = spoken;
        speak(rest, true);
        call.session.commitAssistant(commitText(spoken));
      } else if (prefixAck) {
        speak("", true);
        call.session.commitAssistant(prefixAck);
      } else {
        const line = closing ? goodbyeLine(detected) : fallbackLine(detected);
        speak(line, true);
        call.session.commitAssistant(line);
      }
      if (!closed && !closing) armSilence();
    } finally {
      clearTimeout(deadline);
      if (inflight === ac) {
        inflight = undefined;
        waitingForText = false;
        closingTurn = false;
        recapAbortProtectedUntil = 0;
      }
    }
  };

  const handlePrompt = async (message: PromptMessage, receivedAt: number): Promise<void> => {
    if (closed || !call) return;
    if (message.last === false) return;
    const text = (message.voicePrompt ?? "").trim();
    if (!text) return;

    stopSilence();
    nudged = false;
    const acknowledge = awaitingSignOff && isSignOffReply(text);
    awaitingSignOff = false;
    if (acknowledge) {
      speakers.interrupt();
      farewell.acknowledge();
      return;
    }
    speakers.startPrompt(receivedAt);
    const closing = isFarewell(text);

    const { mode, language, history } = call.session;
    const hasContext = history.some(turn => turn.role === "user");
    const detected = mode === "auto"
      ? detectCallerLanguage(text, message.lang, language, !hasContext)
      : mode;
    const target = applyLanguage(detected);

    call.session.noteUser(text);
    const direct = closing ? (!hasContext ? goodbyeLine(detected) : undefined) : quickReply(text, detected);
    if (direct) {
      if (closing) farewell.begin();
      speakers.firstText(performance.now());
      send({ type: "text", token: direct, last: true, lang: target });
      call.session.commitAssistant(direct);
      if (closing) farewell.sent();
      else armSilence();
      return;
    }

    await streamReply({ text, detected, target, closing, started: performance.now() });
  };

  ws.on("message", (data) => {
    const receivedAt = performance.now();
    let message: { type?: string; name?: unknown; value?: unknown };
    try {
      message = JSON.parse(data.toString()) as { type?: string };
    } catch {
      deps.log("[yai] ignored non-json websocket message");
      return;
    }
    // Process events immediately, even while the model is streaming.
    const direct = message.type === "clientSpeaking" || message.type === "agentSpeaking";
    if (direct || message.type === "info" || message.type === "debug") {
      // Count only fixed categories. Never persist a provider payload.
      const event = speakerEvent(direct ? message.type : message.name, message.value);
      deps.tracker.speakerEvents[event]++;
      if (event === "clientStart") resumeConversation();
      if (event === "agentStart" || event === "agentStop") farewell.playback(event === "agentStart");
      const gap = speakers.observe(event, receivedAt);
      if (gap) {
        deps.tracker.recordGap(gap);
        deps.log(
          `[yai] relay gapMs=${roundMs(gap.gapMs)} promptMs=${roundMs(gap.promptMs)} appMs=${roundMs(gap.appMs)} playbackMs=${roundMs(gap.playbackMs)}`,
        );
      }
      return;
    }
    if (message.type === "interrupt") {
      handleInterrupt(message as InterruptMessage);
      return;
    }
    if (message.type === "dtmf") {
      handleDtmf(message as DtmfMessage);
      return;
    }
    if (message.type === "prompt") {
      const prompt = message as PromptMessage;
      if (typeof prompt.voicePrompt !== "string" || !prompt.voicePrompt.trim()) return;
      resumeConversation();
      if (prompt.last === false) return;
      // The caller continued while the model was still thinking. The new
      // request includes their earlier words, so do not wait for a stale reply.
      if (waitingForText) inflight?.abort();
    }
    chain = chain
      .then(async () => {
        if (closed) return;
        if (message.type === "setup") handleSetup(message as SetupMessage);
        else if (message.type === "prompt") await handlePrompt(message as PromptMessage, receivedAt);
        else if (message.type === "error") {
          deps.log("[yai] conversation relay error");
        }
      })
      .catch((err: unknown) => {
        const detail = err instanceof Error ? err.message : String(err);
        deps.log(`[yai] ERROR websocket handler: ${detail}`);
      });
  });

  ws.on("close", () => {
    closed = true;
    farewell.cancel();
    inflight?.abort();
    stopSilence();
    clearDuration?.();
    if (call) deps.onRelease(call.callSid);
  });

  ws.on("error", (err) => {
    deps.log(`[yai] websocket error: ${err.message}`);
  });
}

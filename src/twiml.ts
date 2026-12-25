import type { Config } from "./config.js";
import { bcp47, callLanguage, type CallLanguage, type CallerLanguage } from "./language.js";
import { HINTS, busyLine } from "./persona.js";

const VOICE_MODEL_RE = /-(v4_turbo|v4|v3_conversational|v3|flash_v2_5|flash_v2|turbo_v2_5|turbo_v2)(?:-|$)/;

/**
 * ElevenLabs model suffix active for this voice string, without exposing the voice id.
 */
export function voiceModelOf(voiceId: string, defaultModel = "v4"): string {
  const match = voiceId.trim().match(VOICE_MODEL_RE);
  return match?.[1] ?? defaultModel;
}

/**
 * ElevenLabs voice string: VOICE_ID-MODEL, or VOICE_ID-MODEL-SETTINGS.
 * v4 / v4_turbo do not take a speed value. A model suffix already on the id is kept.
 */
export function voiceAttribute(voiceId: string, settings: string, defaultModel = "v4"): string {
  const trimmed = voiceId.trim();
  const voice = VOICE_MODEL_RE.test(trimmed) ? trimmed : `${trimmed}-${defaultModel}`;
  const extra = settings.trim();
  return extra ? `${voice}-${extra}` : voice;
}

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function conversationRelayTwiml(config: Config, profile: CallLanguage = callLanguage()): string {
  const voice = voiceAttribute(
    config.elevenLabsVoiceId,
    config.elevenLabsVoiceSettings,
    config.elevenLabsVoiceModel,
  );
  const url = config.publicWsUrl || `wss://localhost:${config.port}/ws`;
  const v = escapeXml(voice);
  const { initial, mode } = profile;
  const fixed = mode !== "auto" || !config.multilingualStt;
  const listen = fixed ? bcp47(initial) : "multi";
  const transcriptionProvider = listen === "th-TH" ? config.sttProviderTh : "Deepgram";
  const speechModel = fixed ? (initial === "th" ? config.sttModelTh : config.sttModelEn) : config.sttModelMulti;
  const hints = transcriptionProvider === "Google" ? "" : HINTS[fixed ? initial : "multi"];
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay
      url="${escapeXml(url)}"
      welcomeGreeting="${escapeXml(config.welcomeGreeting[initial])}"
      welcomeGreetingInterruptible="any"
      language="${bcp47(initial)}"
      ttsLanguage="${bcp47(initial)}"
      transcriptionLanguage="${listen}"
      ttsProvider="ElevenLabs"
      transcriptionProvider="${escapeXml(transcriptionProvider)}"${speechModel ? `\n      speechModel="${escapeXml(speechModel)}"` : ""}
      voice="${v}"
      interruptible="any"
      interruptSensitivity="medium"
      dtmfDetection="true"
      echoPromptFiltering="true"
      applicationReconnect="true"
      elevenlabsTextNormalization="off"
      events="speaker-events"${config.turnDetection ? ` turnDetection="true" turnMinSilence="${config.turnMinSilenceMs}"` : ""}${config.speechTimeoutMs === null ? "" : ` speechTimeout="${config.speechTimeoutMs}"`}${hints ? `\n      hints="${escapeXml(hints)}"` : ""}>
      <Language code="th-TH" ttsProvider="ElevenLabs" voice="${v}" transcriptionProvider="${escapeXml(config.sttProviderTh)}"${config.sttModelTh ? ` speechModel="${escapeXml(config.sttModelTh)}"` : ""}/>
      <Language code="en-US" ttsProvider="ElevenLabs" voice="${v}" transcriptionProvider="Deepgram" speechModel="${escapeXml(config.sttModelEn)}"/>
      <Language code="multi" ttsProvider="ElevenLabs" voice="${v}" transcriptionProvider="Deepgram" speechModel="${escapeXml(config.sttModelMulti)}"/>
      <Parameter name="rateReserved" value="1"/>
      <Parameter name="YaiLanguage" value="${mode}"/>
      <Parameter name="YaiInitial" value="${initial}"/>
    </ConversationRelay>
  </Connect>
  <Hangup/>
</Response>
`;
}

export function sayAndHangup(message: string, language = "en-US"): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say language="${escapeXml(language)}">${escapeXml(message)}</Say>
  <Hangup/>
</Response>
`;
}

export function busyTwiml(lang: CallerLanguage): string {
  return sayAndHangup(busyLine(lang), bcp47(lang));
}

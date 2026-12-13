import type { Config } from "./config.js";
import { HINTS, busyLine } from "./persona.js";

/**
 * ElevenLabs v4 voice string: VOICE_ID-v4, or VOICE_ID-v4-STABILITY_SIMILARITY.
 * v4 does not take a speed value. A model suffix already on the id is kept.
 */
export function voiceAttribute(voiceId: string, settings: string): string {
  const trimmed = voiceId.trim();
  const hasModel = /-(?:v4_turbo|v4|v3_conversational|v3|flash_v2_5|flash_v2|turbo_v2_5|turbo_v2)(?:-|$)/.test(
    trimmed,
  );
  const voice = hasModel ? trimmed : `${trimmed}-v4`;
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

export function conversationRelayTwiml(config: Config, options?: { owner?: boolean }): string {
  const voice = voiceAttribute(config.elevenLabsVoiceId, config.elevenLabsVoiceSettings);
  const url = config.publicWsUrl || `wss://localhost:${config.port}/ws`;
  const v = escapeXml(voice);
  const owner = !config.multilingualStt && options?.owner === true;
  const listen = owner ? "th-TH" : "multi";
  const speechModel = owner ? config.sttModelTh : config.sttModelMulti;
  const hints = owner ? HINTS.th : HINTS.multi;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay
      url="${escapeXml(url)}"
      welcomeGreeting="${escapeXml(config.welcomeGreeting)}"
      welcomeGreetingInterruptible="any"
      language="th-TH"
      ttsLanguage="${listen}"
      transcriptionLanguage="${listen}"
      ttsProvider="ElevenLabs"
      transcriptionProvider="Deepgram"
      speechModel="${escapeXml(speechModel)}"
      voice="${v}"
      interruptible="any"
      interruptSensitivity="medium"
      echoPromptFiltering="true"
      applicationReconnect="true"
      elevenlabsTextNormalization="off"
      events="speaker-events"${config.speechTimeoutMs === null ? "" : ` speechTimeout="${config.speechTimeoutMs}"`}
      hints="${escapeXml(hints)}">
      <Language code="th-TH" ttsProvider="ElevenLabs" voice="${v}" transcriptionProvider="Deepgram" speechModel="${escapeXml(config.sttModelTh)}"/>
      <Language code="en-US" ttsProvider="ElevenLabs" voice="${v}" transcriptionProvider="Deepgram" speechModel="${escapeXml(config.sttModelEn)}"/>
      <Language code="multi" ttsProvider="ElevenLabs" voice="${v}" transcriptionProvider="Deepgram" speechModel="${escapeXml(config.sttModelMulti)}"/>
      <Parameter name="rateReserved" value="1"/>
    </ConversationRelay>
  </Connect>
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

export function busyTwiml(): string {
  return sayAndHangup(busyLine());
}

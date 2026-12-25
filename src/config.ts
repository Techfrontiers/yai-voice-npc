import { DEFAULT_GREETING } from "./persona.js";
import { DEFAULT_MODEL } from "./models.js";

export const VOICE_PLACEHOLDER = "PLACEHOLDER_OLDER_FEMALE_VOICE_ID";

export type Config = {
  host: string;
  port: number;
  twilioAccountSid: string;
  nvidiaApiKey: string;
  nvidiaModel: string;
  nvidiaBaseUrl: string;
  temperature: number | undefined;
  maxTokens: number;
  reasoningEffort: string;
  twilioAuthToken: string;
  skipSignatureValidation: boolean;
  publicHttpUrl: string;
  publicWsUrl: string;
  elevenLabsVoiceId: string;
  elevenLabsVoiceModel: string;
  elevenLabsVoiceSettings: string;
  welcomeGreeting: typeof DEFAULT_GREETING;
  maxCallsPerNumberPerHour: number;
  maxConcurrentCalls: number;
  maxConcurrentPerNumber: number;
  maxCallMinutes: number;
  turnDetection: boolean;
  turnMinSilenceMs: number;
  speechTimeoutMs: number | null;
  modelIdleTimeoutMs: number;
  multilingualStt: boolean;
  sttProviderTh: "Google" | "Deepgram";
  sttModelTh: string;
  sttModelEn: string;
  sttModelMulti: string;
  callPagePasscode: string;
  twilioApiKeySid: string;
  twilioApiKeySecret: string;
  twilioTwimlAppSid: string;
  callTokenTtlSeconds: number;
  trustProxy: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const twilioAuthToken = strFrom(env, "TWILIO_AUTH_TOKEN");
  const skipFlag = strFrom(env, "SKIP_SIGNATURE_VALIDATION") === "true";
  return {
    host: strFrom(env, "HOST", "0.0.0.0"),
    port: numFrom(env, "PORT", 8080),
    twilioAccountSid: strFrom(env, "TWILIO_ACCOUNT_SID"),
    nvidiaApiKey: strFrom(env, "NVIDIA_API_KEY"),
    nvidiaModel: strFrom(env, "NVIDIA_MODEL", DEFAULT_MODEL),
    nvidiaBaseUrl: strFrom(env, "NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1").replace(/\/$/, ""),
    temperature: optionalTempFrom(env, "NVIDIA_TEMPERATURE", 0.7),
    maxTokens: numFrom(env, "NVIDIA_MAX_TOKENS", 512),
    reasoningEffort: enumFrom(env, "LLM_REASONING_EFFORT", REASONING_EFFORTS, ""),
    twilioAuthToken,
    skipSignatureValidation: skipFlag || twilioAuthToken === "",
    publicHttpUrl: strFrom(env, "PUBLIC_HTTP_URL").replace(/\/$/, ""),
    publicWsUrl: strFrom(env, "PUBLIC_WS_URL"),
    elevenLabsVoiceId: strFrom(env, "ELEVENLABS_VOICE_ID", VOICE_PLACEHOLDER),
    elevenLabsVoiceModel: enumFrom(env, "ELEVENLABS_VOICE_MODEL", VOICE_MODELS, "v4", false),
    elevenLabsVoiceSettings: strFrom(env, "ELEVENLABS_VOICE_SETTINGS"),
    welcomeGreeting: {
      th: strFrom(env, "WELCOME_GREETING_TH", DEFAULT_GREETING.th),
      en: strFrom(env, "WELCOME_GREETING_EN", DEFAULT_GREETING.en),
    },
    maxCallsPerNumberPerHour: numFrom(env, "MAX_CALLS_PER_NUMBER_PER_HOUR", 8),
    maxConcurrentCalls: numFrom(env, "MAX_CONCURRENT_CALLS", 4),
    maxConcurrentPerNumber: numFrom(env, "MAX_CONCURRENT_PER_NUMBER", 1),
    maxCallMinutes: numFrom(env, "MAX_CALL_MINUTES", 10),
    turnDetection: env.RELAY_TURN_DETECTION !== "false" && env.SPEECH_TIMEOUT_MS !== "provider",
    turnMinSilenceMs: boundedMs(env, "TURN_MIN_SILENCE_MS", 200, 1500, 500),
    speechTimeoutMs: env.SPEECH_TIMEOUT_MS === "provider"
      ? null : boundedMs(env, "SPEECH_TIMEOUT_MS", 600, 5000, 1000),
    modelIdleTimeoutMs: boundedMs(env, "MODEL_IDLE_TIMEOUT_MS", 1000, 30000, 4500),
    multilingualStt: env.RELAY_STT_MODE === "multi",
    sttProviderTh: sttProviderFrom(env, "STT_PROVIDER_TH"),
    sttModelTh: sttModelThFrom(env, sttProviderFrom(env, "STT_PROVIDER_TH")),
    sttModelEn: strFrom(env, "STT_MODEL_EN", "nova-3-general"),
    sttModelMulti: strFrom(env, "STT_MODEL_MULTI", "nova-3-general"),
    callPagePasscode: strFrom(env, "CALL_PAGE_PASSCODE"),
    twilioApiKeySid: strFrom(env, "TWILIO_API_KEY_SID"),
    twilioApiKeySecret: strFrom(env, "TWILIO_API_KEY_SECRET"),
    twilioTwimlAppSid: strFrom(env, "TWILIO_TWIML_APP_SID"),
    callTokenTtlSeconds: numFrom(env, "CALL_TOKEN_TTL_SECONDS", 600),
    trustProxy: strFrom(env, "TRUST_PROXY") === "true",
  };
}

/** Browser calling needs every one of these. Missing any of them hides /call. */
export function isCallPageEnabled(config: Config): boolean {
  return Boolean(
    config.callPagePasscode &&
      config.twilioAccountSid &&
      config.twilioApiKeySid &&
      config.twilioApiKeySecret &&
      config.twilioTwimlAppSid,
  );
}

function sttProviderFrom(env: NodeJS.ProcessEnv, name: string): "Google" | "Deepgram" {
  return env[name]?.trim().toLowerCase() === "google" ? "Google" : "Deepgram";
}

function sttModelThFrom(env: NodeJS.ProcessEnv, provider: "Google" | "Deepgram"): string {
  const raw = env.STT_MODEL_TH?.trim() ?? "";
  if (raw.toLowerCase() === "auto" || raw.toLowerCase() === "none") return "";
  if (raw) return raw;
  return provider === "Google" ? "" : "nova-2-general";
}

function strFrom(env: NodeJS.ProcessEnv, name: string, fallback = ""): string {
  const value = env[name];
  return value === undefined || value === "" ? fallback : value;
}

const REASONING_EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "default"]);
const VOICE_MODELS = new Set([
  "v4",
  "v4_turbo",
  "flash_v2_5",
  "flash_v2",
  "turbo_v2_5",
  "turbo_v2",
  "v3_conversational",
  "v3",
]);

function enumFrom(
  env: NodeJS.ProcessEnv,
  name: string,
  allowed: Set<string>,
  fallback: string,
  lowercase = true,
): string {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const normalized = lowercase ? raw.toLowerCase() : raw;
  return allowed.has(normalized) ? normalized : fallback;
}

function optionalTempFrom(env: NodeJS.ProcessEnv, name: string, fallback: number): number | undefined {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === "unset" || raw === "none" || raw === "off") return undefined;
  return numFrom(env, name, fallback);
}

function numFrom(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function boundedMs(env: NodeJS.ProcessEnv, name: string, min: number, max: number, fallback: number): number {
  const ms = numFrom(env, name, fallback);
  return Number.isInteger(ms) && ms >= min && ms <= max ? ms : fallback;
}

export function isVoiceConfigured(voiceId: string): boolean {
  const trimmed = voiceId.trim();
  if (!trimmed || trimmed === VOICE_PLACEHOLDER) return false;
  return /^[A-Za-z0-9]{20}(?:-|$)/.test(trimmed);
}

export function productionProblems(config: Config): string[] {
  const problems: string[] = [];
  if (!config.nvidiaApiKey) problems.push("NVIDIA_API_KEY is empty");
  if (!config.twilioAuthToken) problems.push("TWILIO_AUTH_TOKEN is empty");
  if (!isVoiceConfigured(config.elevenLabsVoiceId)) {
    problems.push(
      "ELEVENLABS_VOICE_ID is still the placeholder. Pick an older female voice. See .env.example.",
    );
  }
  if (!config.publicHttpUrl) problems.push("PUBLIC_HTTP_URL is empty");
  if (!config.publicWsUrl) problems.push("PUBLIC_WS_URL is empty");
  if (config.skipSignatureValidation) {
    problems.push("Signature checks are off. Unset SKIP_SIGNATURE_VALIDATION and set TWILIO_AUTH_TOKEN.");
  }
  return problems;
}

export function devWarnings(config: Config): string[] {
  const warnings: string[] = [];
  if (!config.nvidiaApiKey) {
    warnings.push("NVIDIA_API_KEY is empty. Text simulation will fail until you set it.");
  }
  if (!isVoiceConfigured(config.elevenLabsVoiceId)) {
    warnings.push(
      "ELEVENLABS_VOICE_ID is still the placeholder. Phone calls will not connect until you pick an older female ElevenLabs voice. See .env.example.",
    );
  }
  if (!config.twilioAuthToken) {
    warnings.push(
      "TWILIO_AUTH_TOKEN is empty, so webhook and WebSocket signatures are NOT checked. Set it before exposing this server.",
    );
  } else if (config.skipSignatureValidation) {
    warnings.push("SKIP_SIGNATURE_VALIDATION is true. Do not run this on the public server.");
  }
  if (!config.publicWsUrl) {
    warnings.push("PUBLIC_WS_URL is empty. Twilio needs the exact wss:// URL that will be signed.");
  }
  return warnings;
}

import { isClientCaller } from "./rateLimit.js";

export type CallerLanguage = "th" | "en";
export type LanguageMode = CallerLanguage | "auto";

export function bcp47(lang: CallerLanguage): "th-TH" | "en-US" {
  return lang === "th" ? "th-TH" : "en-US";
}

export type CallLanguage = { mode: LanguageMode; initial: CallerLanguage; owner: boolean };

/** Only the browser can pick a fixed language. Phone calls always allow switching. */
export function callLanguage(from?: string, requested?: string): CallLanguage {
  const owner = isClientCaller(from);
  const mode = owner && (requested === "th" || requested === "en") ? requested : "auto";
  const initial = mode === "auto" ? (owner || from?.startsWith("+66") ? "th" : "en") : mode;
  return { mode, initial, owner };
}

function requestedLanguage(text: string): CallerLanguage | undefined {
  // Match a request, not a mention like "I'm studying English" or "ไม่ต้องพูดอังกฤษ".
  if (!/\b(?:don'?t|do not|not|never|learning|studying)\b/i.test(text)) {
    const en = text.match(
      /^(?:(?:okay|ok|alright|hey|now|please|yai|grandma)[, ]+)*(?:(?:can (?:you|we) |could you |let'?s |please )?(?:try )?(?:switch(?: back)?|go back|change(?: back)?|speak|speaking|talk|talking|reply|answer|say (?:hi|hello|that|something)) (?:to |in |with me in )?)?(thai|english)(?: again| please|[, ]+please| now)*[.?!]*$/i,
    );
    if (en) return en[1].toLowerCase() === "thai" ? "th" : "en";
  }
  const compact = text.replace(/\s+/g, "");
  if (/(?:ไม่(?:ต้อง)?|อย่า)/.test(compact)) return undefined;
  const th = compact.match(
    /^(?:(?:คุณ)?ยาย)?(?:เดี๋ยว)?(?:ช่วย|ขอ|ลอง|รบกวน)?(?:พูด|คุย|ตอบ|เปลี่ยน|สลับ|ทักทาย|ทัก)(?:กรรมการ|เพื่อน|เขา)?(?:เป็น|มาใช้|มา|ด้วย)?(?:ภาษา)?(อังกฤษ|ไทย)(?:ให้(?:กรรมการ|เพื่อน|หนู|ผม|เขา)?ฟัง)?(?:หน่อย|ได้ไหม|ได้มั้ย|นะ|น้า|ค่ะ|คะ|ครับ|จ้ะ|จ๊ะ|สิ|จ้า|ที)*[.?!]*$/,
  );
  if (th) return th[1] === "ไทย" ? "th" : "en";
}

/** A recognizer hint, a name, or a pause alone is never a language request. */
export function detectCallerLanguage(
  transcript: string,
  langHint: string | undefined,
  current: CallerLanguage,
  firstTurn = false,
): CallerLanguage {
  const text = transcript.trim();
  const request = requestedLanguage(text);
  if (request) return request;

  const thai = text.match(/[ก-ฮ]/g)?.length ?? 0;
  const words = text.toLowerCase().match(/[a-z]+(?:['’][a-z]+)*/g) ?? [];
  if (/^(?:ok(?:ay)?|yes|no|yeah|thanks|thank you|no thanks|yes please|uh|um|อือ|อืม|อ่า|เออ|โอเค|อ๋อ|ค่ะ|คะ|ครับ)[.!?,… ]*$/i.test(text)) {
    return current;
  }
  if (firstTurn && /^(?:hello|hi|hey)(?:[, ]+(?:yai|grandma))?[.!? ]*$/i.test(text)) return "en";
  if (thai && words.length <= 2) return "th";
  const hasEnglishCue = /\b(?:i|we|you|he|she|it|my|the|is|are|what|why|where|how|when|can|could|tell|please|thank|need|help)\b/i.test(text);
  if (thai) return hasEnglishCue && words.length >= 4 && thai <= 4 ? "en" : "th";
  if (words.length >= 2 && hasEnglishCue) return "en";
  if (words.length >= 4 || (firstTurn && words.length >= 2 && langHint?.startsWith("en"))) return "en";
  return current;
}

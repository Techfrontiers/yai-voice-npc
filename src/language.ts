export type CallerLanguage = "th" | "en";

export function bcp47(lang: CallerLanguage): "th-TH" | "en-US" {
  return lang === "th" ? "th-TH" : "en-US";
}

/**
 * Decide the caller's language for this turn.
 * Thai script wins, then a clearly Latin sentence, then Conversation Relay's
 * `lang` hint. A short "ค่ะ" or a number does not flip the language.
 */
export function detectCallerLanguage(
  transcript: string,
  langHint: string | undefined,
  current: CallerLanguage,
): CallerLanguage {
  const text = transcript.trim();
  const thaiChars = text.match(/[\u0E00-\u0E7F]/g)?.length ?? 0;
  const latinLetters = text.match(/[A-Za-z]/g)?.length ?? 0;

  if (thaiChars > 0 && latinLetters < 8) return "th";
  if (thaiChars > 0 && latinLetters >= 8) {
    return thaiChars >= latinLetters ? "th" : "en";
  }
  if (latinLetters >= 2) return "en";

  const hint = (langHint ?? "").toLowerCase();
  if (hint.startsWith("th")) return "th";
  if (hint.startsWith("en")) return "en";
  return current;
}

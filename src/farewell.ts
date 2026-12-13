import type { CallerLanguage } from "./language.js";

// Use the whole final utterance. A quoted farewell, a question about leaving,
// or "don't hang up" must not end a call.
function phrase(text: string): string {
  return text.trim().toLowerCase().replaceAll("’", "'")
    .replace(/[.,!…。،]+/gu, " ").replace(/\s+/g, " ").trim();
}

export function isFarewell(text: string): boolean {
  const words = phrase(text);
  const thai = words.replaceAll(" ", "");
  const start = thai
    .replace(/^(?:โอเค|ได้จ้ะ|ขอบคุณ(?:มาก)?(?:นะ)?(?:คะ|ค่ะ|ครับ)?(?:ยาย)?)?/, "")
    .replace(/^(?:งั้น|ถ้างั้น|ถ้าอย่างนั้น)?(?:คุณยาย|ยาย)?(?:งั้น)?(?:เดี๋ยว)?(?:หนู|ผม|เรา|ฉัน|หลาน)?/, "");
  if (/^(?:แค่นี้(?:ก่อน|นะ|จ้ะ|จ้า|ค่ะ|ครับ)|พอแค่นี้ก่อน|(?:ขอ|จะ|ต้อง|ขออนุญาต)?วางสาย(?:ก่อน|แล้ว|ละ|เลย)?|(?:ขอ|จะ|ต้อง)?วาง(?:ก่อน|แล้ว|ละ)|(?:ขอ|จะ|ต้อง)?ไป(?:นอน|ทำงาน)?ก่อน(?:แล้ว)?|(?:ขอ|จะ|ต้อง)ไปแล้ว|ไว้คุยกันใหม่|ลาก่อน|บ๊ายบาย|บายบาย|บาย|ฝันดี)(?:นะ|น้า|จ้ะ|จ๊ะ|จ้า|ค่ะ|คะ|ครับ|คุณยาย|ยาย|แล้ว|ละ|บ๊ายบาย|บาย)*$/u.test(start)) return true;

  const en = words.replace(/^(?:ok(?:ay)? |alright |well )?/, "")
    .replace(/^(?:thank you|thanks)(?: grandma| yai)? /, "")
    .replace(/^(?:grandma|yai) /, "").replace(/ (?:grandma|yai)$/, "");
  return /^(?:good ?bye|bye(?:[ -]bye)?|good ?night|see you(?: later| tomorrow)?|talk to you (?:soon|later)|that's (?:all|it)(?: for (?:today|now))?|(?:i (?:have to|need to|gotta|must)|i've got to|i'm going to|i'll|gotta) (?:go|hang up)|(?:please )?(?:hang up|end (?:the|this) call))(?: now)?(?: bye)?$/.test(en);
}

// A short sign-off in reply to the recap should not start another recap.
export function isSignOffReply(text: string): boolean {
  const words = phrase(text);
  return isFarewell(text) || /^(?:ok(?:ay)?|thanks|thank you|love you(?: too)?)(?: grandma| yai)?$/.test(words)
    || /^(?:โอเค|ขอบคุณ(?:มาก)?|รักยาย|จ้ะ|จ้า|ค่ะ|ครับ|อืม)(?:นะ|คะ|ค่ะ|ครับ|จ้ะ|จ้า|ยาย)*$/u.test(words.replaceAll(" ", ""));
}

export function closingPrompt(lang: CallerLanguage): string {
  return lang === "th"
    ? `คุณคือยาย ตัวละครคุณยายไทยที่เป็นเอไอ หลานกำลังจะวางสาย ลาอย่างอบอุ่นด้วยภาษาไทยพูดเท่านั้น เขียนชื่อด้วยอักษรไทย ห้ามใช้ ครับ
พูดสั้น ๆ ไม่เกินสองประโยค ฝากเรื่องสำคัญที่สุดที่หลานเล่าจริงในสายนี้หนึ่งเรื่องว่ามีอะไรเกิดขึ้น แล้วทวนสิ่งที่ตกลงจะทำต่อหนึ่งอย่างหรือแนะนำขั้นตอนง่าย ๆ ที่เหมาะถ้ามี ปิดท้ายด้วยคำลาในประโยคเดียวกัน
ยึดคำแก้ไขล่าสุด ห้ามเดา อย่าทวนข้อมูลลับหรือรายละเอียดส่วนตัว ถ้าไม่มีเรื่องให้สรุปหรือเขาขอไม่ให้ทวน ให้ลาอย่างเดียว ไม่ทักใหม่ ไม่ถามต่อ ไม่อ่านเป็นรายการ`
    : `You are Yai, a fictional Thai AI grandmother. The caller is leaving. Speak only natural English, with English spellings of names and no Thai endearments.
In at most two short spoken sentences, recall one important thing the caller actually shared in this call and one agreed next step or a simple low-risk suggestion if useful. End warmly with a goodbye. Use their latest correction. Never invent facts, repeat sensitive details, ask questions, or list topics. If there is nothing to recap or they prefer no recap, just say goodbye.`;
}

export function quickReply(text: string, lang: CallerLanguage): string | undefined {
  const words = phrase(text).replace(/[?？]$/, "").trim();
  const thai = words.replaceAll(" ", "");
  if (/^(?:คุณยาย|ยาย)?(?:ได้ยิน(?:เสียง)?(?:หนู|ผม)?|ยังอยู่)(?:ไหม|มั้ย|หรือเปล่า)(?:จ๊ะ|คะ|ครับ|ยาย)*$/.test(thai)
    || /^(?:hello |hey )?(?:(?:grandma|yai) )?(?:can you hear me|are you (?:still )?there)(?: grandma| yai)?$/.test(words)) {
    return lang === "th" ? "ได้ยินจ้ะ ยายฟังอยู่" : "I can hear you. I'm here.";
  }
}

// The last text token is not the end of audio. Wait for playback, then
// allow four seconds to reply. Missing speaker events get a bounded wait.
export class FarewellTimer {
  private timer?: ReturnType<typeof setTimeout>;
  private started = false;
  private complete = false;
  private pending = false;

  constructor(private readonly hangUp: () => void) {}

  get active(): boolean { return this.pending; }

  begin(): void {
    this.cancel();
    this.pending = true;
  }

  sent(): void {
    if (!this.pending) return;
    this.complete = true;
    this.after(20_000);
  }

  playback(speaking: boolean): void {
    if (!this.pending) return;
    if (speaking) {
      this.started = true;
      if (this.complete) this.after(20_000);
    } else if (this.started && this.complete) {
      this.started = false;
      this.after(4_000);
    }
  }

  acknowledge(): void {
    this.begin();
    this.complete = true;
    this.after(4_000);
  }

  cancel(): void {
    clearTimeout(this.timer);
    this.pending = this.started = this.complete = false;
  }

  private after(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.cancel();
      this.hangUp();
    }, ms);
    this.timer.unref?.();
  }
}

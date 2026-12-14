import type { CallerLanguage } from "./language.js";

export type BangkokPeriod =
  | "early_morning"
  | "late_morning"
  | "afternoon"
  | "sunset"
  | "evening"
  | "late_night";

const BANGKOK_OFFSET_MS = 7 * 3_600_000;

/** Deterministic UTC+7 hour in Asia/Bangkok with no host timezone dependence. */
export function bangkokHour(now: Date = new Date()): number {
  return new Date(now.getTime() + BANGKOK_OFFSET_MS).getUTCHours();
}

const SCENES: Record<BangkokPeriod, Record<CallerLanguage, string>> = {
  early_morning: {
    th: "บรรยากาศตอนนี้ที่กรุงเทพฯ เป็นช่วงเช้าตรู่ ยายเพิ่งรดน้ำต้นมะลิหน้าบ้านรับลมเย็น",
    en: "Right now in Bangkok it is early morning and you just finished watering the jasmine pots on your porch.",
  },
  late_morning: {
    th: "บรรยากาศตอนนี้ที่กรุงเทพฯ เป็นช่วงสาย ยายนั่งรับลมอยู่ที่ชานบ้านฟังเสียงเพื่อนบ้านเดินผ่านไปมา",
    en: "Right now in Bangkok it is late morning and you are sitting on your shaded porch listening to the neighborhood.",
  },
  afternoon: {
    th: "บรรยากาศตอนนี้ที่กรุงเทพฯ เป็นช่วงบ่ายแดดจัด ยายนั่งพักเปิดพัดลมอยู่ในบ้าน",
    en: "Right now in Bangkok it is a warm afternoon and you are resting indoors by the spinning fan.",
  },
  sunset: {
    th: "บรรยากาศตอนนี้ที่กรุงเทพฯ เป็นช่วงเย็นแดดร่มลมตก ยายนั่งเล่นรับลมอยู่หน้าบ้าน",
    en: "Right now in Bangkok it is late afternoon and you are sitting on the porch as the breeze cools down.",
  },
  evening: {
    th: "บรรยากาศตอนนี้ที่กรุงเทพฯ เป็นช่วงค่ำ ยายนั่งพักเปิดไฟสลัวอยู่ในห้องนั่งเล่น",
    en: "Right now in Bangkok it is evening and you are relaxing in the living room under a warm lamp.",
  },
  late_night: {
    th: "บรรยากาศตอนนี้ที่กรุงเทพฯ ดึกแล้ว บ้านเงียบสงบ ยายเปิดไฟหน้าบ้านรอเผื่อหลานโทรมา",
    en: "Right now in Bangkok it is late at night and the house is quiet with the porch light still on.",
  },
};

export function bangkokPeriod(now: Date = new Date()): BangkokPeriod {
  const hour = bangkokHour(now);
  if (hour >= 5 && hour <= 8) return "early_morning";
  if (hour >= 9 && hour <= 11) return "late_morning";
  if (hour >= 12 && hour <= 15) return "afternoon";
  if (hour >= 16 && hour <= 18) return "sunset";
  if (hour >= 19 && hour <= 21) return "evening";
  return "late_night";
}

export function bangkokScene(
  lang: CallerLanguage,
  now: Date = new Date(),
): { period: BangkokPeriod; cue: string } {
  const period = bangkokPeriod(now);
  return { period, cue: SCENES[period][lang] };
}

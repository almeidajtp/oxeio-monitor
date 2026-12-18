/**
 * Asia/Dhaka = UTC+06:00, কোনো DST নেই — তাই অফসেট ধ্রুবক ধরে হিসাব করা নিরাপদ।
 *
 * ⚠️ v1-এ শুধু Asia/Dhaka সাপোর্টেড। `work_policies.timezone` কলামটা আছে ভবিষ্যতের
 *    জন্য, কিন্তু অন্য টাইমজোনে যেতে হলে এখানে একটা আসল tz লাইব্রেরি
 *    (যেমন Temporal বা luxon) বসাতে হবে — DST থাকলে এই সরল হিসাব ভাঙবে।
 */
/**
 * Work timezone is configurable per deploy (fixed offset, no DST — the same
 * constraint as above). Defaults keep the original Asia/Dhaka behaviour, so
 * tests and existing installs are unchanged.
 *   WORK_TZ            IANA name used in SQL and cron (e.g. America/Sao_Paulo)
 *   WORK_TZ_OFFSET_MIN offset from UTC in minutes   (e.g. -180)
 *   WORK_TZ_LABEL      short label shown in digests  (e.g. Brasília)
 */
function offsetFromEnv(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return 360;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < -720 || value > 840) {
    throw new Error(`WORK_TZ_OFFSET_MIN must be an integer between -720 and 840, got "${raw}"`);
  }
  return value;
}

export const DHAKA_OFFSET_MIN = offsetFromEnv(process.env.WORK_TZ_OFFSET_MIN);
export const WORK_TZ = process.env.WORK_TZ?.trim() || 'Asia/Dhaka';
export const WORK_TZ_LABEL = process.env.WORK_TZ_LABEL?.trim() || 'Dhaka';

/** `+06:00` / `-03:00` — for building ISO strings at local midnight. */
export const WORK_TZ_ISO_OFFSET = (() => {
  const abs = Math.abs(DHAKA_OFFSET_MIN);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${DHAKA_OFFSET_MIN < 0 ? '-' : '+'}${hh}:${mm}`;
})();

const DAY_MS = 24 * 60 * 60 * 1000;
const OFFSET_MS = DHAKA_OFFSET_MIN * 60 * 1000;

/**
 * কোনো instant ঢাকার সময়ে কোন তারিখে পড়ে।
 * ফেরত আসে ওই তারিখের UTC-midnight — Prisma-র `@db.Date` ঠিক এটাই চায়।
 */
export function workDateOf(instant: Date): Date {
  const shifted = new Date(instant.getTime() + OFFSET_MS);
  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ),
  );
}

/**
 * ⭐⭐⭐ **ওই instant-এর ঢাকা-দিনটা যে মুহূর্তে শুরু হয়েছে** *(G166)*।
 *
 * ⚠️⚠️ <b>`workDateOf()` নয়।</b> ওটা একটা **লেবেল** — ঢাকার দিনটাকে
 * UTC-মধ্যরাত হিসেবে লেখা। ওই মানটাকে সরাসরি মুহূর্ত ধরে ব্যবহার করলে
 * সীমানাটা **৬ ঘণ্টা দেরিতে** বসে, অর্থাৎ ঢাকার ভোর ৬টায়। এই প্রকল্পে
 * এই একটা ভুলই সবচেয়ে বেশিবার হয়েছে, তাই সংখ্যাটা আর কোথাও হাতে কষা
 * হয় না — সবাই এখান থেকে নেয়।
 */
export function localMidnightOf(instant: Date): Date {
  return new Date(workDateOf(instant).getTime() - OFFSET_MS);
}

/** ওই instant-এর ঠিক পরের **স্থানীয়** মধ্যরাত, UTC instant হিসেবে (§ ২.১-ক) */
export function nextLocalMidnight(instant: Date): Date {
  return new Date(localMidnightOf(instant).getTime() + DAY_MS);
}

/**
 * ওই instant ঢাকার সময়ে কত ঘণ্টায় (০–২৩)।
 *
 * ⚠️ `getHours()` সার্ভারের টাইমজোন ধরে — সার্ভার UTC-তে চললে ঢাকার রাত
 * ২টা এখানে সন্ধ্যা ৮টা দেখাত। retention আর দিন-ক্লোজ দুটোই এই সংখ্যার
 * উপর দাঁড়ানো, তাই ভুল হলে জব ভুল সময়ে চলত।
 */
export function dhakaHourOf(instant: Date): number {
  return new Date(instant.getTime() + OFFSET_MS).getUTCHours();
}

/**
 * ঢাকার ঘড়ি, `HH:MM` — যেমন `18:30`।
 *
 * ⚠️ `dhakaHourOf`-এর মতোই একই কৌশলে (offset যোগ করে UTC পড়া), আর একই
 * কারণে: `getHours()` সার্ভারের টাইমজোন ধরত, আর কনটেইনার UTC-তে চলে।
 * ⭐ দৈনিক রিপোর্টে এটা লেখা থাকে যাতে পাঠক জানেন সংখ্যাগুলো **কোন
 * মুহূর্তের** — সন্ধ্যা ৬:৩০-এর হিসাবে অনেকেই তখনো কাজে।
 */
export function dhakaClock(instant: Date): string {
  const local = new Date(instant.getTime() + OFFSET_MS);
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');

  return `${hh}:${mm}`;
}

export function sameWorkDate(a: Date, b: Date): boolean {
  return workDateOf(a).getTime() === workDateOf(b).getTime();
}

/** ফাইলের পাথ বানাতে — ঢাকার তারিখ অনুযায়ী YYYY/MM/DD */
export function dhakaPathParts(instant: Date): {
  year: string;
  month: string;
  day: string;
  hhmmss: string;
} {
  const s = new Date(instant.getTime() + OFFSET_MS);
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  return {
    year: String(s.getUTCFullYear()),
    month: pad(s.getUTCMonth() + 1),
    day: pad(s.getUTCDate()),
    hhmmss: `${pad(s.getUTCHours())}${pad(s.getUTCMinutes())}${pad(s.getUTCSeconds())}`,
  };
}

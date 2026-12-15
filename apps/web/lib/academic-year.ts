// Academic year (session) for KAP Connect, the same rule as the ERP
// (unacademy-nashik-erp src/utils/academicYear.js): a session runs
// 1 December to 30 November and is named by both years, e.g. Dec 2025 -
// Nov 2026 is "2025-26". ERP roll numbers carry the year the session ENDS in
// (110 26 xxxx = Nashik Road, 2025-26). Older KAP Connect numbers start with
// the calendar year (25xxxxxxx = 2025), which is the same thing for
// admissions made January to November.

export const SESSION_START_MONTH = 12; // December

export function sessionKey(endYear: number): string {
  return `${endYear - 1}-${String(endYear).slice(-2)}`;
}

/** Session a date falls in, e.g. "2026-27" for 15 Dec 2026. */
export function sessionFor(date: Date = new Date()): string {
  const y = date.getFullYear();
  return sessionKey(date.getMonth() + 1 >= SESSION_START_MONTH ? y + 1 : y);
}

/** Session of a student from the enrollment number, or null if it can't be told. */
export function sessionOfRoll(roll: string | null | undefined, now: Date = new Date()): string | null {
  const r = (roll ?? "").trim();
  const latest = Number(sessionFor(now).slice(-2));
  const ok = (yy: number) => yy >= 20 && yy <= latest;
  // ERP: centre (110 / 111 / 112) + YY + 4-digit serial.
  const erp = r.match(/^11[0-2](\d{2})\d{4}$/);
  if (erp && ok(Number(erp[1]))) return sessionKey(2000 + Number(erp[1]));
  // Older KAP Connect numbers: YY + 7 digits.
  const old = r.match(/^(\d{2})\d{7}$/);
  if (old && ok(Number(old[1]))) return sessionKey(2000 + Number(old[1]));
  return null;
}

/** Sessions found in a list of rolls, newest first, always with the current one. */
export function sessionsIn(rolls: string[], now: Date = new Date()): string[] {
  const keys = new Set([sessionFor(now)]);
  for (const r of rolls) { const k = sessionOfRoll(r, now); if (k) keys.add(k); }
  return [...keys].sort().reverse();
}

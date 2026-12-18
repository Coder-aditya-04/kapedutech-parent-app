// Result maker: marks every OMR response against the answer key.
//
// Pure functions (no DB, no React), so the same code runs on the server,
// in the browser preview and in tests. Inputs are the test's template
// (sections of questions with marking), its answer key and each student's
// responses; output is marks per subject, total, rank and percentile.

export type QType = "single" | "multi" | "numeric";

export type Section = {
  subject: string;     // e.g. "Physics". Sections with the same subject add up.
  from: number;        // first question number (1-based, inclusive)
  to: number;          // last question number (inclusive)
  type: QType;
  correct: number;     // marks for a correct answer, e.g. 4
  wrong: number;       // marks for a wrong answer, e.g. -1 (negative or 0)
  partial?: number;    // multi only: marks per correct option when no wrong option is marked (JEE Adv style). 0 = off
  maxAttempt?: number | null; // only the first N attempted questions count (e.g. any 5 of 10)
};

/** "all": a bonus question gives full marks to everyone. "attempted": only to those who answered it. */
export type BonusPolicy = "all" | "attempted";

export type TestSettings = {
  bonusPolicy: BonusPolicy;
};

export const DEFAULT_SETTINGS: TestSettings = { bonusPolicy: "all" };

/** Answer key: question number -> "A", "AC" (multi), "A/B" (either is right), "12.5", "1.5:1.7" (range), "BONUS", "DROP". */
export type AnswerKey = Record<string, string>;

export type QStatus = "correct" | "wrong" | "partial" | "unattempted" | "bonus" | "dropped" | "ignored" | "nokey";

export type SubjectScore = {
  marks: number; max: number;
  correct: number; wrong: number; partial: number; unattempted: number;
};

export type StudentResult = {
  rollNo: string;
  name: string;
  subjects: Record<string, SubjectScore>;
  total: number;
  maxTotal: number;
  percentage: number;
  rank: number;
  percentile: number;
  statuses: QStatus[]; // index = question number - 1
};

export type QuestionStat = {
  q: number;
  subject: string;
  key: string;
  attempted: number;
  correct: number;
  /** most chosen answer and how many chose it */
  topAnswer: string;
  topCount: number;
  /** The top quarter of students mostly picked another answer: the key may be wrong. */
  suspect: boolean;
};

// ---------------------------------------------------------------------------
// Answers

const BLANKS = new Set(["", "-", "--", "_", "NA", "N/A", "BLANK", "NIL", "NONE", "U", "UNATTEMPTED", "NOT ATTEMPTED", "."]);
const DIGIT_TO_LETTER: Record<string, string> = { "1": "A", "2": "B", "3": "C", "4": "D", "5": "E" };

/**
 * One response cell -> a clean answer. "" = not attempted.
 * Choice questions: "a", "1", "A " -> "A"; "A,C" / "1 3" / "CA" -> "AC". "*" (two
 * bubbles on a single-answer question, as most OMR software writes it) stays "*".
 */
export function cleanAnswer(raw: unknown, type: QType): string {
  let v = raw === null || raw === undefined ? "" : String(raw);
  v = v.trim().toUpperCase();
  if (BLANKS.has(v)) return "";
  if (type === "numeric") {
    const n = Number(v.replace(/\s+/g, ""));
    return Number.isFinite(n) ? String(n) : v;
  }
  if (v.includes("*")) return "*";
  // Choice: letters or digits 1-5, any separators.
  const parts = v.replace(/[^A-E1-5]/g, "").split("").map(c => DIGIT_TO_LETTER[c] ?? c);
  return Array.from(new Set(parts)).sort().join("");
}

/** Key cell -> canonical key text for that question type. */
export function cleanKey(raw: unknown, type: QType): string {
  const v = (raw === null || raw === undefined ? "" : String(raw)).trim().toUpperCase();
  if (!v) return "";
  if (/^(BONUS|B0NUS|ALL)$/.test(v)) return "BONUS";
  if (/^(DROP|DROPPED|DELETE|DELETED|CANCEL|CANCELLED)$/.test(v)) return "DROP";
  const alts = v.split(/\s*(?:\/|\||\bOR\b)\s*/).filter(Boolean);
  if (type === "numeric") {
    return alts.map(a => {
      const range = a.split(/\s*(?::|\bTO\b)\s*/);
      if (range.length === 2) {
        const lo = Number(range[0]), hi = Number(range[1]);
        if (Number.isFinite(lo) && Number.isFinite(hi)) return `${Math.min(lo, hi)}:${Math.max(lo, hi)}`;
      }
      const n = Number(a);
      return Number.isFinite(n) ? String(n) : a;
    }).join("/");
  }
  return alts.map(a => cleanAnswer(a, type)).filter(Boolean).join("/");
}

// ---------------------------------------------------------------------------
// Template helpers

export function questionCount(sections: Section[]): number {
  return sections.reduce((m, s) => Math.max(m, s.to), 0);
}

export function sectionOf(sections: Section[], q: number): Section | null {
  return sections.find(s => q >= s.from && q <= s.to) ?? null;
}

/** Problems with a template, in plain words. Empty = fine. */
export function templateProblems(sections: Section[]): string[] {
  const out: string[] = [];
  if (!sections.length) out.push("Add at least one section.");
  const seen = new Map<number, string>();
  sections.forEach((s, i) => {
    const label = s.subject || `Section ${i + 1}`;
    if (!s.subject.trim()) out.push(`Section ${i + 1}: enter the subject.`);
    if (!Number.isInteger(s.from) || !Number.isInteger(s.to) || s.from < 1 || s.to < s.from) {
      out.push(`${label}: questions must go from a lower to a higher number.`);
      return;
    }
    if (s.to > 500) out.push(`${label}: at most 500 questions.`);
    if (!(s.correct > 0)) out.push(`${label}: marks for a correct answer must be more than 0.`);
    if (s.wrong > 0) out.push(`${label}: marks for a wrong answer should be 0 or negative.`);
    if (s.maxAttempt != null && (s.maxAttempt < 1 || s.maxAttempt > s.to - s.from + 1)) {
      out.push(`${label}: "count only first" must be between 1 and ${s.to - s.from + 1}.`);
    }
    for (let q = s.from; q <= Math.min(s.to, 500); q++) {
      const other = seen.get(q);
      if (other !== undefined) { out.push(`Question ${q} is in both ${other} and ${label}.`); break; }
      seen.set(q, label);
    }
  });
  return out;
}

export function subjectsOf(sections: Section[]): string[] {
  const out: string[] = [];
  for (const s of sections) if (!out.includes(s.subject)) out.push(s.subject);
  return out;
}

// ---------------------------------------------------------------------------
// Marking one question

function numericMatch(ans: string, keyAlt: string): boolean {
  const a = Number(ans);
  if (!Number.isFinite(a)) return false;
  if (keyAlt.includes(":")) {
    const [lo, hi] = keyAlt.split(":").map(Number);
    return a >= (lo as number) - 1e-9 && a <= (hi as number) + 1e-9;
  }
  const k = Number(keyAlt);
  return Number.isFinite(k) && Math.abs(a - k) < 1e-6;
}

export function markQuestion(
  answer: string, key: string, sec: Section, policy: BonusPolicy,
): { marks: number; status: QStatus } {
  if (key === "DROP") return { marks: 0, status: "dropped" };
  if (key === "BONUS") {
    if (policy === "attempted" && !answer) return { marks: 0, status: "unattempted" };
    return { marks: sec.correct, status: "bonus" };
  }
  if (!answer) return { marks: 0, status: "unattempted" };
  if (!key) return { marks: 0, status: "nokey" };
  const alts = key.split("/");
  if (sec.type === "numeric") {
    return alts.some(k => numericMatch(answer, k)) ? { marks: sec.correct, status: "correct" } : { marks: sec.wrong, status: "wrong" };
  }
  if (answer === "*") return { marks: sec.wrong, status: "wrong" };
  if (sec.type === "single") {
    // A single-answer question with two bubbles filled is wrong.
    return alts.includes(answer) ? { marks: sec.correct, status: "correct" } : { marks: sec.wrong, status: "wrong" };
  }
  // multi
  if (alts.includes(answer)) return { marks: sec.correct, status: "correct" };
  const partial = sec.partial ?? 0;
  if (partial > 0) {
    for (const k of alts) {
      const chosen = answer.split("");
      if (chosen.every(c => k.includes(c))) return { marks: partial * chosen.length, status: "partial" };
    }
  }
  return { marks: sec.wrong, status: "wrong" };
}

// ---------------------------------------------------------------------------
// Whole test

export type ResponseRow = { rollNo: string; name: string; answers: string[] };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function maxMarks(sections: Section[], key: AnswerKey): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sections) {
    let live = 0;
    for (let q = s.from; q <= s.to; q++) if (cleanKey(key[String(q)], s.type) !== "DROP") live++;
    const counted = s.maxAttempt ? Math.min(live, s.maxAttempt) : live;
    out[s.subject] = (out[s.subject] ?? 0) + counted * s.correct;
  }
  return out;
}

export function scoreStudent(
  row: ResponseRow, sections: Section[], key: AnswerKey, settings: TestSettings = DEFAULT_SETTINGS,
): Omit<StudentResult, "rank" | "percentile"> {
  const subjects: Record<string, SubjectScore> = {};
  const maxes = maxMarks(sections, key);
  for (const subj of subjectsOf(sections)) {
    subjects[subj] = { marks: 0, max: maxes[subj] ?? 0, correct: 0, wrong: 0, partial: 0, unattempted: 0 };
  }
  const statuses: QStatus[] = new Array(questionCount(sections)).fill("ignored");

  for (const s of sections) {
    const sub = subjects[s.subject]!;
    let counted = 0;
    for (let q = s.from; q <= s.to; q++) {
      const k = cleanKey(key[String(q)], s.type);
      const ans = cleanAnswer(row.answers[q - 1], s.type);
      // "Answer any N": once N attempted questions are counted, the rest are skipped.
      if (s.maxAttempt && ans && k !== "DROP" && counted >= s.maxAttempt) { statuses[q - 1] = "ignored"; continue; }
      const r = markQuestion(ans, k, s, settings.bonusPolicy);
      if (ans && k !== "DROP") counted++;
      statuses[q - 1] = r.status;
      sub.marks += r.marks;
      if (r.status === "correct" || r.status === "bonus") sub.correct++;
      else if (r.status === "wrong") sub.wrong++;
      else if (r.status === "partial") sub.partial++;
      else if (r.status === "unattempted") sub.unattempted++;
    }
    sub.marks = round2(sub.marks);
  }
  const total = round2(Object.values(subjects).reduce((a, s) => a + s.marks, 0));
  const maxTotal = Object.values(subjects).reduce((a, s) => a + s.max, 0);
  return {
    rollNo: row.rollNo, name: row.name, subjects, total, maxTotal,
    percentage: maxTotal > 0 ? round2((total / maxTotal) * 100) : 0,
    statuses,
  };
}

/**
 * Ranks: highest total first; equal totals share a rank (1, 2, 2, 4).
 * Percentile, NTA style: share of students who scored the same or less,
 * so the topper is 100.
 */
export function rankAll<T extends { total: number }>(rows: T[]): (T & { rank: number; percentile: number })[] {
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  const n = sorted.length;
  const out: (T & { rank: number; percentile: number })[] = [];
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && sorted[j + 1]!.total === sorted[i]!.total) j++;
    const atOrBelow = n - i;
    const percentile = round2((atOrBelow / n) * 100);
    for (let k = i; k <= j; k++) out.push({ ...sorted[k]!, rank: i + 1, percentile });
    i = j + 1;
  }
  return out;
}

export function computeResults(
  rows: ResponseRow[], sections: Section[], key: AnswerKey, settings: TestSettings = DEFAULT_SETTINGS,
): StudentResult[] {
  return rankAll(rows.map(r => scoreStudent(r, sections, key, settings)));
}

/** Per question: how many got it right, the most picked answer, and keys that look wrong. */
export function questionStats(
  rows: ResponseRow[], results: StudentResult[], sections: Section[], key: AnswerKey,
): QuestionStat[] {
  const byRoll = new Map(rows.map(r => [r.rollNo, r]));
  const topN = Math.max(Math.min(results.length, 5), Math.ceil(results.length / 4));
  const top = results.slice(0, topN).map(r => byRoll.get(r.rollNo)).filter((r): r is ResponseRow => !!r);
  const out: QuestionStat[] = [];
  for (const s of sections) {
    for (let q = s.from; q <= s.to; q++) {
      const k = cleanKey(key[String(q)], s.type);
      let attempted = 0, correct = 0;
      const counts = new Map<string, number>();
      for (const r of results) {
        const st = r.statuses[q - 1];
        if (st === "correct" || st === "wrong" || st === "partial" || st === "bonus") {
          if (st !== "bonus" || cleanAnswer(byRoll.get(r.rollNo)?.answers[q - 1], s.type)) attempted++;
        }
        if (st === "correct") correct++;
      }
      for (const r of rows) {
        const a = cleanAnswer(r.answers[q - 1], s.type);
        if (a) counts.set(a, (counts.get(a) ?? 0) + 1);
      }
      let topAnswer = "", topCount = 0;
      for (const [a, c] of counts) if (c > topCount) { topAnswer = a; topCount = c; }
      // Suspect key: among the top quarter (at least the top 5), at least 3 answered and more than half
      // agree on one answer that the key marks wrong.
      let suspect = false;
      if (k && k !== "BONUS" && k !== "DROP" && top.length >= 3) {
        const tc = new Map<string, number>();
        let ta = 0;
        for (const r of top) {
          const a = cleanAnswer(r.answers[q - 1], s.type);
          if (!a) continue;
          ta++;
          tc.set(a, (tc.get(a) ?? 0) + 1);
        }
        for (const [a, c] of tc) {
          if (ta >= 3 && c / ta > 0.5 && markQuestion(a, k, s, "all").status === "wrong") suspect = true;
        }
      }
      out.push({ q, subject: s.subject, key: k, attempted, correct, topAnswer, topCount, suspect });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Ready-made templates (editable before use)

export const PRESETS: { id: string; name: string; sections: Section[] }[] = [
  {
    id: "neet",
    name: "NEET (180 Q, +4 / -1)",
    sections: [
      { subject: "Physics", from: 1, to: 45, type: "single", correct: 4, wrong: -1 },
      { subject: "Chemistry", from: 46, to: 90, type: "single", correct: 4, wrong: -1 },
      { subject: "Botany", from: 91, to: 135, type: "single", correct: 4, wrong: -1 },
      { subject: "Zoology", from: 136, to: 180, type: "single", correct: 4, wrong: -1 },
    ],
  },
  {
    id: "jee-main",
    name: "JEE Main (75 Q: 20 MCQ + 5 numeric per subject)",
    sections: [
      { subject: "Physics", from: 1, to: 20, type: "single", correct: 4, wrong: -1 },
      { subject: "Physics", from: 21, to: 25, type: "numeric", correct: 4, wrong: -1 },
      { subject: "Chemistry", from: 26, to: 45, type: "single", correct: 4, wrong: -1 },
      { subject: "Chemistry", from: 46, to: 50, type: "numeric", correct: 4, wrong: -1 },
      { subject: "Mathematics", from: 51, to: 70, type: "single", correct: 4, wrong: -1 },
      { subject: "Mathematics", from: 71, to: 75, type: "numeric", correct: 4, wrong: -1 },
    ],
  },
  {
    id: "mht-cet-pcm",
    name: "MHT-CET PCM (150 Q, no negative)",
    sections: [
      { subject: "Physics", from: 1, to: 50, type: "single", correct: 1, wrong: 0 },
      { subject: "Chemistry", from: 51, to: 100, type: "single", correct: 1, wrong: 0 },
      { subject: "Mathematics", from: 101, to: 150, type: "single", correct: 2, wrong: 0 },
    ],
  },
];

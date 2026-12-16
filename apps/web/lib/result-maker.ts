// Result maker, server side: loads a test, marks it (lib/result-engine.ts),
// matches roll numbers to KAP Connect students and publishes the marks into
// TestResult, which the parent app and the Results page already read.
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { auditAdmin } from "@/lib/admin-audit";
import { sendBatchPushNotifications } from "@/lib/notifications";
import {
  cleanKey, computeResults, questionCount, questionStats, sectionOf, subjectsOf, templateProblems,
  DEFAULT_SETTINGS, type AnswerKey, type QuestionStat, type ResponseRow, type Section, type StudentResult,
  type TestSettings,
} from "@/lib/result-engine";

export const auditTarget = (id: string, name: string) => `resulttest:${id} ${name}`.slice(0, 200);

export function readSections(raw: unknown): Section[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s): Section[] => {
    if (!s || typeof s !== "object") return [];
    const o = s as Record<string, unknown>;
    const type = o["type"] === "multi" || o["type"] === "numeric" ? o["type"] : "single";
    const maxAttempt = Number(o["maxAttempt"]);
    return [{
      subject: String(o["subject"] ?? "").replace(/\s+/g, " ").trim().slice(0, 40),
      from: Math.trunc(Number(o["from"])),
      to: Math.trunc(Number(o["to"])),
      type,
      correct: Number(o["correct"]) || 0,
      wrong: Number(o["wrong"]) || 0,
      partial: type === "multi" ? Math.max(0, Number(o["partial"]) || 0) : 0,
      maxAttempt: Number.isInteger(maxAttempt) && maxAttempt > 0 ? maxAttempt : null,
    }];
  });
}

export function readKey(raw: unknown): AnswerKey {
  const out: AnswerKey = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (/^\d{1,3}$/.test(k) && (typeof v === "string" || typeof v === "number")) out[k] = String(v).slice(0, 40);
    }
  }
  return out;
}

export function readSettings(raw: unknown): TestSettings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { bonusPolicy: o["bonusPolicy"] === "attempted" ? "attempted" : DEFAULT_SETTINGS.bonusPolicy };
}

export type MatchedStudent = { id: string; name: string; batch: string; center: string };

export type ResultRow = StudentResult & {
  student: MatchedStudent | null;
  /** problems with the match: not in KAP Connect, two students with this roll, name differs */
  flag: "" | "not_found" | "duplicate_roll" | "name_differs";
  batchRank: number | null;
};

export type ComputedTest = {
  test: {
    id: string; name: string; testDate: string; status: string; publishedAt: Date | null;
    sections: Section[]; answerKey: AnswerKey; settings: TestSettings; updatedAt: Date;
    publishedName: string | null; publishedDate: string | null;
  };
  subjects: string[];
  questionCount: number;
  responses: number;
  results: ResultRow[];
  stats: QuestionStat[];
  problems: string[];
  missingKeys: number[];
};

function nameTokens(s: string) {
  return s.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter(t => t.length > 1);
}
function namesAgree(a: string, b: string) {
  if (!a || !b) return true;
  const x = nameTokens(a), y = new Set(nameTokens(b));
  return x.some(t => y.has(t));
}

export async function loadComputed(id: string): Promise<ComputedTest | null> {
  const t = await prisma.resultTest.findUnique({ where: { id }, include: { responses: true } });
  if (!t) return null;
  const sections = readSections(t.sections);
  const answerKey = readKey(t.answerKey);
  const settings = readSettings(t.settings);
  const count = questionCount(sections);
  const rows: ResponseRow[] = t.responses.map(r => ({
    rollNo: r.rollNo, name: r.name,
    answers: Array.isArray(r.answers) ? (r.answers as unknown[]).map(a => (a == null ? "" : String(a))) : [],
  }));
  const problems = templateProblems(sections);
  const results = problems.length ? [] : computeResults(rows, sections, answerKey, settings);

  const rolls = rows.map(r => r.rollNo);
  const students = rolls.length
    ? await prisma.student.findMany({
        where: { enrollmentNo: { in: rolls } },
        select: { id: true, name: true, batch: true, center: true, enrollmentNo: true },
      })
    : [];
  const byRoll = new Map<string, typeof students>();
  for (const s of students) byRoll.set(s.enrollmentNo, [...(byRoll.get(s.enrollmentNo) ?? []), s]);

  const withMatch: ResultRow[] = results.map(r => {
    const found = byRoll.get(r.rollNo) ?? [];
    const s = found[0] ?? null;
    let flag: ResultRow["flag"] = "";
    if (!s) flag = "not_found";
    else if (found.length > 1) flag = "duplicate_roll";
    else if (!namesAgree(r.name, s.name)) flag = "name_differs";
    return {
      ...r,
      student: s ? { id: s.id, name: s.name, batch: s.batch, center: s.center } : null,
      flag,
      batchRank: null,
    };
  });
  // Rank inside each batch (same tie rule as the overall rank).
  const byBatch = new Map<string, ResultRow[]>();
  for (const r of withMatch) if (r.student) byBatch.set(r.student.batch, [...(byBatch.get(r.student.batch) ?? []), r]);
  for (const list of byBatch.values()) {
    list.sort((a, b) => b.total - a.total);
    list.forEach((r, i) => { r.batchRank = i > 0 && list[i - 1]!.total === r.total ? list[i - 1]!.batchRank : i + 1; });
  }

  const missingKeys: number[] = [];
  for (let q = 1; q <= count; q++) {
    const sec = sectionOf(sections, q);
    if (sec && !cleanKey(answerKey[String(q)], sec.type)) missingKeys.push(q);
  }

  return {
    test: {
      id: t.id, name: t.name, testDate: t.testDate, status: t.status, publishedAt: t.publishedAt,
      sections, answerKey, settings, updatedAt: t.updatedAt,
      publishedName: t.publishedName, publishedDate: t.publishedDate,
    },
    subjects: subjectsOf(sections),
    questionCount: count,
    responses: rows.length,
    results: withMatch,
    stats: problems.length ? [] : questionStats(rows, results, sections, answerKey),
    problems,
    missingKeys,
  };
}

/** Why this test cannot be published yet ("" = it can). */
export function publishBlocker(c: ComputedTest): string {
  if (c.problems.length) return c.problems[0]!;
  if (!c.responses) return "Upload the students' responses first.";
  if (c.missingKeys.length) return `Answer key is missing for ${c.missingKeys.length} question${c.missingKeys.length > 1 ? "s" : ""} (first: Q${c.missingKeys[0]}).`;
  if (!c.results.some(r => r.student && r.flag !== "duplicate_roll")) return "No roll number matches a KAP Connect student.";
  return "";
}

/**
 * Copy the marks into TestResult (what parents see). Replaces what this test
 * published before, also under an old name/date. Students whose roll is not
 * in KAP Connect, or is on two students, are left out.
 */
export async function publishTest(
  request: NextRequest, c: ComputedTest, opts: { notify: boolean; reason: string },
): Promise<{ published: number; skipped: number }> {
  const t = c.test;
  const prev = await prisma.resultTest.findUnique({ where: { id: t.id }, select: { publishedIds: true } });
  const rows = c.results.filter(r => r.student && r.flag !== "duplicate_roll");
  const total = c.results.length;
  const subjectMaxes = Object.fromEntries(c.subjects.map(s => [s, c.results[0]?.subjects[s]?.max ?? 0]));
  const ids = rows.map(r => r.student!.id);
  const oldIds = Array.from(new Set([...(prev?.publishedIds ?? []), ...ids]));

  await prisma.$transaction([
    ...(t.publishedName && t.publishedDate
      ? [prisma.testResult.deleteMany({ where: { testName: t.publishedName, testDate: t.publishedDate, studentId: { in: oldIds } } })]
      : []),
    prisma.testResult.deleteMany({ where: { testName: t.name, testDate: t.testDate, studentId: { in: oldIds } } }),
    prisma.testResult.createMany({
      data: rows.map(r => ({
        testName: t.name,
        testDate: t.testDate,
        studentId: r.student!.id,
        rank: r.rank,
        totalInBatch: total,
        scores: Object.fromEntries(c.subjects.map(s => [s, r.subjects[s]?.marks ?? 0])),
        subjectMaxes,
        total: r.total,
        percentage: r.percentage,
        percentile: r.percentile,
      })),
    }),
    prisma.resultTest.update({
      where: { id: t.id },
      data: {
        status: "published", publishedAt: new Date(),
        publishedName: t.name, publishedDate: t.testDate, publishedIds: ids,
      },
    }),
  ]);

  await auditAdmin(request, "resultmaker.publish", auditTarget(t.id, t.name), {
    reason: opts.reason, students: rows.length, leftOut: total - rows.length, notify: opts.notify,
  });

  if (opts.notify && rows.length) {
    const fmtDate = new Date(t.testDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    prisma.student.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, parent: { select: { pushToken: true } } },
    }).then(students => {
      const pct = new Map(rows.map(r => [r.student!.id, r.percentage]));
      return sendBatchPushNotifications(students.filter(s => s.parent.pushToken).map(s => ({
        to: s.parent.pushToken!,
        title: "Test Result Available",
        body: `${s.name}'s result for ${t.name} (${fmtDate}) is ready: ${pct.get(s.id)?.toFixed(1)}%`,
      })));
    }).catch(err => console.error("[result-maker] notify failed", err));
  }
  return { published: rows.length, skipped: total - rows.length };
}

/** Take a published test back out of the parent app. */
export async function unpublishTest(id: string): Promise<number> {
  const t = await prisma.resultTest.findUnique({ where: { id } });
  if (!t || !t.publishedName || !t.publishedDate) return 0;
  const [del] = await prisma.$transaction([
    prisma.testResult.deleteMany({ where: { testName: t.publishedName, testDate: t.publishedDate, studentId: { in: t.publishedIds } } }),
    prisma.resultTest.update({
      where: { id },
      data: { status: "draft", publishedAt: null, publishedName: null, publishedDate: null, publishedIds: [] },
    }),
  ]);
  return del.count;
}

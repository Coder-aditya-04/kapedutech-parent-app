import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { sessionFromRequest } from "@/lib/admin-session";
import { canManageResults } from "@/lib/admin-roles";
import { loadComputed } from "@/lib/result-maker";

// Rank list / result cards of a result-maker test, for the print view.
// Every admin role may read a PUBLISHED test (faculty use it for PTM);
// a draft only by those who make results. No phone numbers or answers.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const c = await loadComputed(id);
  if (!c) return NextResponse.json({ message: "Test not found." }, { status: 404 });
  const session = await sessionFromRequest(request);
  const maker = !session || canManageResults(session.role);
  if (c.test.status !== "published" && !maker) {
    return NextResponse.json({ message: "This result is not published yet." }, { status: 403 });
  }
  return NextResponse.json({
    test: { id: c.test.id, name: c.test.name, testDate: c.test.testDate, status: c.test.status },
    subjects: c.subjects,
    maxTotal: c.results[0]?.maxTotal ?? 0,
    subjectMaxes: Object.fromEntries(c.subjects.map(s => [s, c.results[0]?.subjects[s]?.max ?? 0])),
    rows: c.results.map(r => ({
      rank: r.rank, batchRank: r.batchRank, rollNo: r.rollNo,
      name: r.student?.name || r.name, batch: r.student?.batch ?? "", center: r.student?.center ?? "",
      subjects: r.subjects, total: r.total, percentage: r.percentage, percentile: r.percentile,
    })),
  });
}

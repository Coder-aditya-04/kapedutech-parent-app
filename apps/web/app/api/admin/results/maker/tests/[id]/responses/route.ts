import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";
import { questionCount } from "@/lib/result-engine";
import { auditTarget, readSections } from "@/lib/result-maker";

type Ctx = { params: Promise<{ id: string }> };
const MAX_ROWS = 5000;

// PUT { rows: [{ rollNo, name, answers[] }], mode: "replace" | "merge", file? }
// The browser reads the OMR export and sends the rows; "merge" adds or
// updates those roll numbers and keeps the rest (e.g. a late batch).
export async function PUT(request: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const t = await prisma.resultTest.findUnique({ where: { id }, select: { id: true, name: true, sections: true } });
  if (!t) return NextResponse.json({ message: "Test not found." }, { status: 404 });
  const count = questionCount(readSections(t.sections));

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = body["mode"] === "merge" ? "merge" : "replace";
  const raw = Array.isArray(body["rows"]) ? (body["rows"] as unknown[]) : [];
  if (!raw.length) return NextResponse.json({ message: "No rows to save." }, { status: 400 });
  if (raw.length > MAX_ROWS) return NextResponse.json({ message: `At most ${MAX_ROWS} students per upload.` }, { status: 400 });

  const rows = new Map<string, { rollNo: string; name: string; answers: string[] }>();
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const rollNo = String(o["rollNo"] ?? "").trim().slice(0, 30);
    if (!rollNo) continue;
    const answers = (Array.isArray(o["answers"]) ? (o["answers"] as unknown[]) : [])
      .slice(0, count).map(a => (a == null ? "" : String(a).slice(0, 20)));
    while (answers.length < count) answers.push("");
    rows.set(rollNo, { rollNo, name: String(o["name"] ?? "").trim().slice(0, 80), answers });
  }
  if (!rows.size) return NextResponse.json({ message: "No row has a roll number." }, { status: 400 });

  const list = Array.from(rows.values());
  await prisma.$transaction(async tx => {
    if (mode === "replace") await tx.resultResponse.deleteMany({ where: { testId: id } });
    else await tx.resultResponse.deleteMany({ where: { testId: id, rollNo: { in: list.map(r => r.rollNo) } } });
    await tx.resultResponse.createMany({ data: list.map(r => ({ testId: id, ...r })) });
  }, { timeout: 30_000 });

  await auditAdmin(request, "resultmaker.responses", auditTarget(id, t.name), {
    mode, rows: list.length, file: String(body["file"] ?? "").slice(0, 120),
  });
  return NextResponse.json({ message: `${list.length} students' responses saved (${mode === "merge" ? "added to the list" : "replaced the list"}).` });
}

// DELETE ?roll=110250001 removes one student's responses (e.g. a wrong sheet).
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const roll = request.nextUrl.searchParams.get("roll") ?? "";
  const t = await prisma.resultTest.findUnique({ where: { id }, select: { name: true } });
  if (!t || !roll) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const r = await prisma.resultResponse.deleteMany({ where: { testId: id, rollNo: roll } });
  await auditAdmin(request, "resultmaker.responses.remove", auditTarget(id, t.name), { roll });
  return NextResponse.json({ removed: r.count });
}

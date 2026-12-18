import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";
import { auditTarget, loadComputed, publishBlocker, publishTest, unpublishTest } from "@/lib/result-maker";

type Ctx = { params: Promise<{ id: string }> };

// POST { notify }: publish to the parent app (TestResult).
export async function POST(request: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const c = await loadComputed(id);
  if (!c) return NextResponse.json({ message: "Test not found." }, { status: 404 });
  const blocker = publishBlocker(c);
  if (blocker) return NextResponse.json({ message: blocker }, { status: 400 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await publishTest(request, c, { notify: body["notify"] === true, reason: c.test.status === "published" ? "re-published" : "published" });
  return NextResponse.json({
    message: `Published: ${r.published} students${r.skipped ? `, ${r.skipped} left out (roll not in KAP Connect or on two students)` : ""}.`,
    ...r,
  });
}

// DELETE: take the marks back out of the parent app; the test stays here.
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const c = await loadComputed(id);
  if (!c) return NextResponse.json({ message: "Test not found." }, { status: 404 });
  const removed = await unpublishTest(id);
  await auditAdmin(request, "resultmaker.unpublish", auditTarget(id, c.test.name), { removed });
  return NextResponse.json({ message: `Unpublished. ${removed} results removed from the parent app.` });
}

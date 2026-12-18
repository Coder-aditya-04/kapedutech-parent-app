import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";
import { cleanKey, sectionOf, templateProblems } from "@/lib/result-engine";
import {
  auditTarget, loadComputed, publishBlocker, publishTest, readKey, readSections, readSettings, unpublishTest,
} from "@/lib/result-maker";

type Ctx = { params: Promise<{ id: string }> };

async function history(id: string) {
  const rows = await prisma.adminAuditLog.findMany({
    where: { target: { startsWith: `resulttest:${id} ` } },
    orderBy: { at: "desc" },
    take: 100,
    select: { at: true, action: true, actorName: true, detail: true },
  }).catch(() => []);
  return rows;
}

async function full(id: string) {
  const c = await loadComputed(id);
  if (!c) return null;
  return { ...c, blocker: publishBlocker(c), history: await history(id) };
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const data = await full(id);
  if (!data) return NextResponse.json({ message: "Test not found." }, { status: 404 });
  return NextResponse.json(data);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// PATCH { name?, testDate?, sections?, answerKey?, settings?, reason? }
// Every answer-key change is written to the test's history. A published
// test is re-marked and re-published at once, so parents see the fix.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const t = await prisma.resultTest.findUnique({ where: { id } });
  if (!t) return NextResponse.json({ message: "Test not found." }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = String(body["reason"] ?? "").trim().slice(0, 200);
  const data: Record<string, unknown> = {};
  const changes: Record<string, unknown> = {};

  if (body["name"] !== undefined) {
    const name = String(body["name"]).replace(/\s+/g, " ").trim().slice(0, 80);
    if (name.length < 2) return NextResponse.json({ message: "Enter the test name." }, { status: 400 });
    if (name !== t.name) { data["name"] = name; changes["name"] = [t.name, name]; }
  }
  if (body["testDate"] !== undefined) {
    const d = String(body["testDate"]);
    if (!DATE_RE.test(d)) return NextResponse.json({ message: "Pick the test date." }, { status: 400 });
    if (d !== t.testDate) { data["testDate"] = d; changes["testDate"] = [t.testDate, d]; }
  }
  let sections = readSections(t.sections);
  if (body["sections"] !== undefined) {
    const next = readSections(body["sections"]);
    const problems = templateProblems(next);
    if (problems.length) return NextResponse.json({ message: problems[0] }, { status: 400 });
    if (JSON.stringify(next) !== JSON.stringify(sections)) { data["sections"] = next; changes["sections"] = "changed"; }
    sections = next;
  }
  if (body["answerKey"] !== undefined) {
    const oldKey = readKey(t.answerKey);
    const incoming = readKey(body["answerKey"]);
    const merged = body["replaceKey"] === true ? incoming : { ...oldKey, ...incoming };
    const diff: { q: number; from: string; to: string }[] = [];
    const clean: Record<string, string> = {};
    for (const [q, v] of Object.entries(merged)) {
      const sec = sectionOf(sections, Number(q));
      const k = sec ? cleanKey(v, sec.type) : "";
      if (k) clean[q] = k;
    }
    const all = new Set([...Object.keys(oldKey), ...Object.keys(clean)]);
    for (const q of all) {
      const sec = sectionOf(sections, Number(q));
      const before = sec ? cleanKey(oldKey[q], sec.type) : (oldKey[q] ?? "");
      const after = clean[q] ?? "";
      if (before !== after) diff.push({ q: Number(q), from: before, to: after });
    }
    if (diff.length) {
      data["answerKey"] = clean;
      diff.sort((a, b) => a.q - b.q);
      changes["key"] = diff.length > 40 ? { count: diff.length, first: diff.slice(0, 40) } : diff;
    }
  }
  if (body["settings"] !== undefined) {
    const s = readSettings(body["settings"]);
    if (JSON.stringify(s) !== JSON.stringify(readSettings(t.settings))) { data["settings"] = s; changes["settings"] = s; }
  }

  if (!Object.keys(data).length) {
    const same = await full(id);
    return NextResponse.json({ ...same, message: "Nothing changed." });
  }

  await prisma.resultTest.update({ where: { id }, data });
  await auditAdmin(request, "resultmaker.edit", auditTarget(id, String(data["name"] ?? t.name)), { ...changes, ...(reason ? { reason } : {}) });

  let message = "Saved.";
  if (t.status === "published") {
    const c = await loadComputed(id);
    const blocker = c ? publishBlocker(c) : "Test not found.";
    if (c && !blocker) {
      const r = await publishTest(request, c, { notify: false, reason: reason || "updated after publishing" });
      message = `Saved and re-published: ${r.published} parents see the new marks.`;
    } else {
      message = `Saved. Not re-published: ${blocker}`;
    }
  }
  return NextResponse.json({ ...(await full(id)), message });
}

// DELETE ?results=1 also removes the published marks from the parent app.
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const t = await prisma.resultTest.findUnique({ where: { id } });
  if (!t) return NextResponse.json({ message: "Test not found." }, { status: 404 });
  const alsoResults = request.nextUrl.searchParams.get("results") === "1";
  if (t.status === "published" && !alsoResults) {
    return NextResponse.json({ message: "This test is published. Unpublish it first, or delete it together with its results." }, { status: 409 });
  }
  const removed = alsoResults ? await unpublishTest(id) : 0;
  await prisma.resultTest.delete({ where: { id } });
  await auditAdmin(request, "resultmaker.delete", auditTarget(id, t.name), { removedResults: removed });
  return NextResponse.json({ ok: true, removedResults: removed });
}

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";
import { sessionFromRequest } from "@/lib/admin-session";
import { templateProblems } from "@/lib/result-engine";
import { auditTarget, readSections } from "@/lib/result-maker";

// Result maker tests, newest first.
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const tests = await prisma.resultTest.findMany({
      orderBy: [{ testDate: "desc" }, { createdAt: "desc" }],
      select: {
        id: true, name: true, testDate: true, status: true, publishedAt: true, updatedAt: true, createdBy: true,
        _count: { select: { responses: true } },
      },
    });
    return NextResponse.json({
      ready: true,
      tests: tests.map(t => ({ ...t, responses: t._count.responses, _count: undefined })),
    });
  } catch (err) {
    console.error("[result-maker] list failed", err);
    return NextResponse.json({ ready: false, tests: [] });
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// POST { name, testDate, sections }: new test from a template.
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = String(body["name"] ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const testDate = String(body["testDate"] ?? "");
  const sections = readSections(body["sections"]);
  if (name.length < 2) return NextResponse.json({ message: "Enter the test name, e.g. CRT - 03." }, { status: 400 });
  if (!DATE_RE.test(testDate)) return NextResponse.json({ message: "Pick the test date." }, { status: 400 });
  const problems = templateProblems(sections);
  if (problems.length) return NextResponse.json({ message: problems[0] }, { status: 400 });
  const who = (await sessionFromRequest(request))?.name ?? "";
  const t = await prisma.resultTest.create({ data: { name, testDate, sections, createdBy: who } });
  await auditAdmin(request, "resultmaker.create", auditTarget(t.id, name), { testDate, sections: sections.length });
  return NextResponse.json({ id: t.id }, { status: 201 });
}

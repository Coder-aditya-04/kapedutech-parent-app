import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";
import { sessionFromRequest } from "@/lib/admin-session";
import { PRESETS, templateProblems } from "@/lib/result-engine";
import { readSections } from "@/lib/result-maker";

// Saved test templates (OMR pattern + marking) and the built-in presets.
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const saved = await prisma.resultTemplate.findMany({ orderBy: { name: "asc" } }).catch(() => null);
  return NextResponse.json({
    presets: PRESETS,
    templates: (saved ?? []).map(t => ({ id: t.id, name: t.name, sections: readSections(t.sections), createdBy: t.createdBy })),
    ready: saved !== null,
  });
}

// POST { name, sections }: save a template (same name = overwrite).
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = String(body["name"] ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const sections = readSections(body["sections"]);
  if (name.length < 2) return NextResponse.json({ message: "Give the template a name." }, { status: 400 });
  const problems = templateProblems(sections);
  if (problems.length) return NextResponse.json({ message: problems[0] }, { status: 400 });
  const who = (await sessionFromRequest(request))?.name ?? "";
  const t = await prisma.resultTemplate.upsert({
    where: { name },
    create: { name, sections, createdBy: who },
    update: { sections },
  });
  await auditAdmin(request, "resultmaker.template.save", `template:${name}`, { sections: sections.length });
  return NextResponse.json({ id: t.id, name: t.name, sections }, { status: 201 });
}

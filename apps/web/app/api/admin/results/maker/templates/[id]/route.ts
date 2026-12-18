import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const t = await prisma.resultTemplate.delete({ where: { id } }).catch(() => null);
  if (!t) return NextResponse.json({ message: "Template not found." }, { status: 404 });
  await auditAdmin(request, "resultmaker.template.delete", `template:${t.name}`);
  return NextResponse.json({ ok: true });
}

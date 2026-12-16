import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const { id } = await params;
    const batchRecord = await prisma.batch.findUnique({ where: { id } });
    if (!batchRecord) return Response.json({ message: "Batch not found." }, { status: 404 });

    const count = await prisma.student.count({ where: { batch: batchRecord.name } });
    if (count > 0) {
      return Response.json({ message: `Cannot delete — ${count} student(s) are in this batch.` }, { status: 400 });
    }

    await prisma.batch.delete({ where: { id } });
    await auditAdmin(request, "batch.delete", `${batchRecord.name} (${batchRecord.center})`);
    return Response.json({ message: "Batch deleted." });
  } catch (e) {
    console.error("[admin-batch-delete]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

// Rename a batch. Its students move to the new name in the same step, and the
// old name is kept as an ERP name of this batch, so the ERP sync keeps placing
// students here until the ERP uses the new name too.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({})) as { name?: unknown };
    const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
    if (!name) return Response.json({ message: "Type the new batch name." }, { status: 400 });
    if (name.length > 60) return Response.json({ message: "Keep the name under 60 letters." }, { status: 400 });

    const batch = await prisma.batch.findUnique({ where: { id } });
    if (!batch) return Response.json({ message: "Batch not found." }, { status: 404 });
    if (batch.name === name) return Response.json({ message: "That is already the name." }, { status: 400 });

    const clash = await prisma.batch.findFirst({
      where: { center: batch.center, name: { equals: name, mode: "insensitive" }, id: { not: id } },
    });
    if (clash) {
      return Response.json({ message: `${batch.center} already has a batch called "${clash.name}".` }, { status: 409 });
    }

    const oldName = batch.name, center = batch.center;
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const erpNames = batch.erpNames.filter(n => !same(n, name));
    if (!erpNames.some(n => same(n, oldName)) && !same(oldName, name)) erpNames.push(oldName);

    const moved = await prisma.$transaction(async tx => {
      await tx.batch.update({ where: { id }, data: { name, erpNames } });
      const r = await tx.student.updateMany({ where: { center, batch: oldName }, data: { batch: name } });
      return r.count;
    });
    await auditAdmin(request, "batch.rename", `${oldName} -> ${name} (${center}), ${moved} students`);
    return Response.json({ message: `Renamed to ${name}`, name, moved });
  } catch (e) {
    console.error("[admin-batch-rename]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

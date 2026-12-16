import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";

// Settings > ERP batch names. Links an ERP batch name to a KAP Connect batch
// at one centre: students already in the ERP-named batch move into the KAP
// Connect batch, the emptied ERP batch is removed, and the ERP sync puts later
// students with that ERP name straight into the KAP Connect batch (and moves
// the ones waiting in "New from ERP" on its next run).

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const [batches, counts, lastRun] = await Promise.all([
      prisma.batch.findMany({ orderBy: [{ center: "asc" }, { name: "asc" }] }),
      prisma.student.groupBy({ by: ["center", "batch"], _count: { _all: true } }),
      prisma.erpSyncRun.findFirst({ where: { finishedAt: { not: null } }, orderBy: { startedAt: "desc" } }),
    ]);
    const count = new Map(counts.map(c => [`${c.center}|${c.batch}`, c._count._all]));
    // ERP batch names the last sync could not place (students wait in "New from ERP").
    const notes = Array.isArray(lastRun?.problems) ? lastRun.problems as { erpBatch?: string; center?: string; students?: number }[] : [];
    const waiting = notes.filter(n => n.erpBatch && n.center).map(n => ({ erpName: n.erpBatch!, center: n.center!, students: n.students ?? 0 }));
    return Response.json({
      batches: batches.map(b => ({
        id: b.id, name: b.name, center: b.center, erpNames: b.erpNames,
        students: count.get(`${b.center}|${b.name}`) ?? 0,
      })),
      waiting,
    });
  } catch (e) {
    console.error("[admin-erp-names-list]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const body = await request.json() as { center?: string; erpName?: string; targetId?: string };
    const center = body.center?.trim() ?? "";
    const erpName = body.erpName?.trim() ?? "";
    if (!center || !erpName || !body.targetId) {
      return Response.json({ message: "Pick the centre, the ERP batch and the KAP Connect batch." }, { status: 400 });
    }
    const target = await prisma.batch.findUnique({ where: { id: body.targetId } });
    if (!target || target.center !== center) {
      return Response.json({ message: "That KAP Connect batch is not at this centre." }, { status: 400 });
    }
    if (same(target.name, erpName)) {
      return Response.json({ message: "The ERP batch and the KAP Connect batch are the same." }, { status: 400 });
    }

    const result = await prisma.$transaction(async tx => {
      // One ERP name points to one batch per centre.
      const others = await tx.batch.findMany({ where: { center, id: { not: target.id } } });
      for (const b of others) {
        if (b.erpNames.some(n => same(n, erpName))) {
          await tx.batch.update({ where: { id: b.id }, data: { erpNames: b.erpNames.filter(n => !same(n, erpName)) } });
        }
      }
      if (!target.erpNames.some(n => same(n, erpName))) {
        await tx.batch.update({ where: { id: target.id }, data: { erpNames: [...target.erpNames, erpName] } });
      }
      const moved = await tx.student.updateMany({
        where: { center, batch: { equals: erpName, mode: "insensitive" } },
        data: { batch: target.name },
      });
      const removed = await tx.batch.deleteMany({
        where: { center, name: { equals: erpName, mode: "insensitive" }, id: { not: target.id } },
      });
      return { moved: moved.count, removed: removed.count };
    });
    await auditAdmin(request, "batch.erp_name_link", `${target.name}: ${erpName}`);
    return Response.json(result);
  } catch (e) {
    console.error("[admin-erp-names-link]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const { batchId, erpName } = await request.json() as { batchId?: string; erpName?: string };
    const b = batchId ? await prisma.batch.findUnique({ where: { id: batchId } }) : null;
    if (!b || !erpName) return Response.json({ message: "Not found." }, { status: 404 });
    await prisma.batch.update({ where: { id: b.id }, data: { erpNames: b.erpNames.filter(n => !same(n, erpName)) } });
    await auditAdmin(request, "batch.erp_name_unlink", `${b.name}: ${erpName}`);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("[admin-erp-names-unlink]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { auditAdmin } from "@/lib/admin-audit";
import { erpConfigured } from "@/lib/erp";
import { runErpSync, syncIfStale } from "@/lib/erp-sync";

export const maxDuration = 60;

// Last sync, for the admin portal's "Synced from ERP" bar.
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const last = await prisma.erpSyncRun.findFirst({ orderBy: { startedAt: "desc" } });
    return Response.json({ configured: erpConfigured(), last });
  } catch (e) {
    console.error("[erp-sync-status]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

// Runs the ERP -> KAP Connect student sync. Body { ifStale: true } runs it
// only when the last run is more than 2 minutes old (used when a page opens).
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  if (!erpConfigured()) {
    return Response.json({ message: "The ERP link is not set up (ERP_FIREBASE_SERVICE_ACCOUNT)." }, { status: 503 });
  }
  try {
    const body = (await request.json().catch(() => ({}))) as { ifStale?: boolean };
    const result = body.ifStale ? await syncIfStale("page-open", 2) : await runErpSync("admin");
    await auditAdmin(request, "erp.sync_run");
    return Response.json({ ran: !!result, result });
  } catch (e) {
    console.error("[erp-sync]", e);
    return Response.json({ message: "Sync failed. Please try again." }, { status: 500 });
  }
}

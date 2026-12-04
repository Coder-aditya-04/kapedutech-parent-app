import { NextRequest } from "next/server";
import { erpConfigured } from "@/lib/erp";
import { runErpSync } from "@/lib/erp-sync";
import { retryErpRecords } from "@/lib/online-payments";

export const maxDuration = 60;

// Vercel Cron backstop for the ERP -> KAP Connect student sync (the admin
// portal also syncs when its student pages open).
export async function GET(request: NextRequest) {
  const secret = process.env["CRON_SECRET"];
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  }
  if (!erpConfigured()) return Response.json({ message: "ERP link not configured" }, { status: 503 });
  try {
    const result = await runErpSync("cron");
    // Also re-send any app fee payment the ERP did not get the first time.
    await retryErpRecords().catch(e => console.error("[cron-erp-sync] payment retry", e));
    console.log("[cron-erp-sync]", { ...result, problems: result.problems.length });
    return Response.json({ success: true, ...result });
  } catch (e) {
    console.error("[cron-erp-sync]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

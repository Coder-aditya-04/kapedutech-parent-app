import { NextRequest } from "next/server";
import { erpConfigured } from "@/lib/erp";
import { sendFeeReminders } from "@/lib/fee-reminders";

export const maxDuration = 60;

// Vercel Cron, 10:30 AM IST daily: fee reminders to parents.
export async function GET(request: NextRequest) {
  const secret = process.env["CRON_SECRET"];
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  }
  if (!erpConfigured()) return Response.json({ message: "ERP link not configured" }, { status: 503 });
  try {
    const result = await sendFeeReminders();
    console.log("[cron-fee-reminders]", result);
    return Response.json({ success: true, ...result });
  } catch (e) {
    console.error("[cron-fee-reminders]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

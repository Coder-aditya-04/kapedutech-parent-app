import { NextRequest } from "next/server";
import { requireParentOwnsStudent } from "@/lib/auth";
import { erpConfigured } from "@/lib/erp";
import { razorpayConfigured } from "@/lib/razorpay";
import { pendingOnlinePayments, studentFeeAccounts } from "@/lib/online-payments";

// Fees for one of the signed-in parent's children, read live from the ERP,
// plus payments made in the app that Accounts has not confirmed yet.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ studentId: string }> }
) {
  try {
    const { studentId } = await params;
    const auth = await requireParentOwnsStudent(request, studentId);
    if (auth instanceof Response) return auth;

    if (!erpConfigured()) return Response.json({ available: false, accounts: [] });

    const fees = await studentFeeAccounts(studentId);
    if (!fees) return Response.json({ available: true, accounts: [] });
    const pending = await pendingOnlinePayments(studentId, fees.accounts.map(a => a.id)).catch(e => {
      console.error("[student-fees] pending online payments", e);
      return [];
    });
    return Response.json({ available: true, accounts: fees.accounts, pending, canPay: razorpayConfigured() });
  } catch (e) {
    console.error("[student-fees]", e);
    return Response.json({ available: false, accounts: [], message: "Fees are unavailable right now." }, { status: 502 });
  }
}

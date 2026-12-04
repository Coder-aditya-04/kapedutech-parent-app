import { NextRequest } from "next/server";
import { requireParentOwnsStudent } from "@/lib/auth";
import { erpConfigured } from "@/lib/erp";
import { razorpayConfigured } from "@/lib/razorpay";
import { PayError, startPayment } from "@/lib/online-payments";

// Starts a fee payment for one of the signed-in parent's children and returns
// the Razorpay page to open. Body: { accountId, amount } (amount in rupees).
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ studentId: string }> }
) {
  try {
    const { studentId } = await params;
    const auth = await requireParentOwnsStudent(request, studentId);
    if (auth instanceof Response) return auth;
    if (!erpConfigured() || !razorpayConfigured()) {
      return Response.json({ message: "Online payment is not available yet. Please pay at the centre." }, { status: 503 });
    }
    const body = (await request.json().catch(() => ({}))) as { accountId?: string; amount?: unknown };
    if (!body.accountId) return Response.json({ message: "accountId is required." }, { status: 400 });

    const origin = process.env["PUBLIC_BASE_URL"] ?? request.nextUrl.origin;
    const result = await startPayment({
      parentId: auth.parentId, studentId, accountId: body.accountId, amount: body.amount,
      callbackUrl: `${origin.replace(/\/$/, "")}/pay/done`,
    });
    return Response.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof PayError) return Response.json({ message: e.message }, { status: e.status });
    console.error("[fee-pay]", e);
    return Response.json({ message: "Could not start the payment. Please try again." }, { status: 502 });
  }
}

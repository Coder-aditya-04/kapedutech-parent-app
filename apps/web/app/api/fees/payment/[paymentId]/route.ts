import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireParentAuth } from "@/lib/auth";
import { refreshPayment } from "@/lib/online-payments";

// Status of a payment the parent started; asks Razorpay if it is still open.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ paymentId: string }> }
) {
  const auth = requireParentAuth(request);
  if (auth instanceof Response) return auth;
  try {
    const { paymentId } = await params;
    const row = await prisma.onlinePayment.findUnique({ where: { id: paymentId }, select: { parentId: true } });
    if (!row || row.parentId !== auth.parentId) return Response.json({ message: "Not found" }, { status: 404 });
    const p = await refreshPayment(paymentId);
    return Response.json({ id: paymentId, status: p?.status, amount: (p?.amountPaise ?? 0) / 100, paidAt: p?.paidAt ?? null });
  } catch (e) {
    console.error("[fee-payment-status]", e);
    return Response.json({ message: "Could not check the payment right now." }, { status: 502 });
  }
}

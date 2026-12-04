import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { webhookSignatureOk } from "@/lib/razorpay";
import { markPaid } from "@/lib/online-payments";

// Razorpay webhook (KAP Edutech dashboard -> Webhooks), events:
// payment_link.paid, payment_link.expired, payment_link.cancelled.
type Event = {
  event?: string;
  payload?: {
    payment_link?: { entity?: { id?: string; status?: string } };
    payment?: { entity?: { id?: string; method?: string } };
  };
};

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!webhookSignatureOk(raw, request.headers.get("x-razorpay-signature"))) {
    return Response.json({ message: "Bad signature" }, { status: 401 });
  }
  let ev: Event;
  try { ev = JSON.parse(raw) as Event; } catch { return Response.json({ message: "Bad JSON" }, { status: 400 }); }

  const linkId = ev.payload?.payment_link?.entity?.id;
  try {
    if (ev.event === "payment_link.paid" && linkId) {
      const paymentId = ev.payload?.payment?.entity?.id;
      if (!paymentId) return Response.json({ message: "No payment id" }, { status: 400 });
      const r = await markPaid({ linkId, paymentId, method: ev.payload?.payment?.entity?.method });
      return Response.json({ ok: true, ...r });
    }
    if ((ev.event === "payment_link.expired" || ev.event === "payment_link.cancelled") && linkId) {
      await prisma.onlinePayment.updateMany({
        where: { razorpayLinkId: linkId, status: "CREATED" },
        data: { status: ev.event === "payment_link.expired" ? "EXPIRED" : "CANCELLED" },
      });
    }
    return Response.json({ ok: true });
  } catch (e) {
    // 500 makes Razorpay retry later.
    console.error("[razorpay-webhook]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

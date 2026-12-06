import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const markPaid = vi.fn();
const updateMany = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { onlinePayment: { updateMany: (...a: unknown[]) => updateMany(...a) } } }));
vi.mock("@/lib/online-payments", async (orig) => ({
  ...(await orig<typeof import("@/lib/online-payments")>()),
  markPaid: (...a: unknown[]) => markPaid(...a),
}));

import { checkAmount, PayError } from "@/lib/online-payments";
import { webhookSignatureOk } from "@/lib/razorpay";
import { POST } from "@/app/api/integrations/razorpay/webhook/route";
import { req } from "./helpers";

process.env["RAZORPAY_WEBHOOK_SECRET"] = "whsec";
const sign = (raw: string, secret = "whsec") => createHmac("sha256", secret).update(raw).digest("hex");
const hook = (body: unknown, sig?: string) => {
  const raw = JSON.stringify(body);
  return req("/api/integrations/razorpay/webhook", { method: "POST", body: raw, headers: { "x-razorpay-signature": sig ?? sign(raw) } });
};

beforeEach(() => { markPaid.mockReset().mockResolvedValue({ found: true }); updateMany.mockReset(); });

describe("checkAmount", () => {
  it("takes whole rupees up to the balance, in paise", () => {
    expect(checkAmount({ balance: 50000 }, 25000)).toBe(2500000);
    expect(checkAmount({ balance: 50000 }, "50000")).toBe(5000000);
  });
  it("refuses more than the balance, zero, or paise", () => {
    expect(() => checkAmount({ balance: 50000 }, 50001)).toThrow(PayError);
    expect(() => checkAmount({ balance: 50000 }, 0)).toThrow(PayError);
    expect(() => checkAmount({ balance: 50000 }, 10.5)).toThrow(PayError);
    expect(() => checkAmount({ balance: 50000 }, "abc")).toThrow(PayError);
    expect(() => checkAmount({ balance: 0 }, 100)).toThrow("Nothing is due on this account.");
  });
});

describe("webhookSignatureOk", () => {
  it("accepts only the HMAC of the raw body with the webhook secret", () => {
    expect(webhookSignatureOk("{}", sign("{}"))).toBe(true);
    expect(webhookSignatureOk("{}", sign("{}", "other"))).toBe(false);
    expect(webhookSignatureOk("{}", null)).toBe(false);
  });
});

describe("POST /api/integrations/razorpay/webhook", () => {
  const paid = {
    event: "payment_link.paid",
    payload: { payment_link: { entity: { id: "plink_1", status: "paid" } }, payment: { entity: { id: "pay_1", method: "upi" } } },
  };

  it("refuses a wrong signature", async () => {
    expect((await POST(hook(paid, "bad"))).status).toBe(401);
    expect(markPaid).not.toHaveBeenCalled();
  });

  it("marks a paid link", async () => {
    expect((await POST(hook(paid))).status).toBe(200);
    expect(markPaid).toHaveBeenCalledWith({ linkId: "plink_1", paymentId: "pay_1", method: "upi" });
  });

  it("closes an expired link", async () => {
    await POST(hook({ event: "payment_link.expired", payload: { payment_link: { entity: { id: "plink_2" } } } }));
    expect(updateMany).toHaveBeenCalledWith({ where: { razorpayLinkId: "plink_2", status: "CREATED" }, data: { status: "EXPIRED" } });
  });

  it("answers 500 so Razorpay retries when recording fails", async () => {
    markPaid.mockRejectedValue(new Error("db down"));
    expect((await POST(hook(paid))).status).toBe(500);
  });
});

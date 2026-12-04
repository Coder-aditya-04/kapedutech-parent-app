import { createHmac, timingSafeEqual } from "node:crypto";

// Razorpay (KAP Edutech's account), Payment Links API.
//   RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET   API keys (test keys until go-live)
//   RAZORPAY_WEBHOOK_SECRET                 secret of the dashboard webhook
//   RAZORPAY_API_BASE                        optional, only for local tests

export function razorpayConfigured(): boolean {
  return !!(process.env["RAZORPAY_KEY_ID"] && process.env["RAZORPAY_KEY_SECRET"]);
}

function base(): string {
  return (process.env["RAZORPAY_API_BASE"] ?? "https://api.razorpay.com/v1").replace(/\/$/, "");
}

function authHeader(): string {
  const id = process.env["RAZORPAY_KEY_ID"]!;
  const secret = process.env["RAZORPAY_KEY_SECRET"]!;
  return `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
}

export type PaymentLink = {
  id: string;
  short_url: string;
  status: "created" | "partially_paid" | "expired" | "cancelled" | "paid";
  amount: number;
  amount_paid: number;
  reference_id?: string;
  notes?: Record<string, string> | null;
  payments?: { payment_id: string; amount: number; method?: string; status?: string }[] | null;
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    ...init,
    headers: { Authorization: authHeader(), "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
  if (!res.ok) throw new Error(`Razorpay ${res.status}: ${body.error?.description ?? "request failed"}`);
  return body;
}

export function createPaymentLink(input: {
  amountPaise: number;
  referenceId: string;
  description: string;
  customer: { name: string; contact: string };
  notes: Record<string, string>;
  callbackUrl: string;
  expireBy: number;
}): Promise<PaymentLink> {
  return call<PaymentLink>("/payment_links", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amountPaise,
      currency: "INR",
      accept_partial: false,
      reference_id: input.referenceId,
      description: input.description.slice(0, 2048),
      customer: input.customer,
      notify: { sms: false, email: false },
      reminder_enable: false,
      notes: input.notes,
      callback_url: input.callbackUrl,
      callback_method: "get",
      expire_by: input.expireBy,
    }),
  });
}

export function fetchPaymentLink(id: string): Promise<PaymentLink> {
  return call<PaymentLink>(`/payment_links/${encodeURIComponent(id)}`);
}

/** Checks X-Razorpay-Signature: HMAC-SHA256 of the raw body with the webhook secret. */
export function webhookSignatureOk(rawBody: string, signature: string | null): boolean {
  const secret = process.env["RAZORPAY_WEBHOOK_SECRET"];
  if (!secret || !signature) return false;
  const want = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(want);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

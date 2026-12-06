import admin from "firebase-admin";
import { prisma } from "@/lib/prisma";
import { erpDb, fetchFees, type FeeAccount } from "@/lib/erp";
import { createPaymentLink, fetchPaymentLink } from "@/lib/razorpay";
import { sendPushNotification } from "@/lib/notifications";

// Fee payments parents make in the app.
//
// 1. The app asks for a payment: we check the amount against the child's live
//    ERP balance and open a Razorpay Payment Link (KAP Edutech account).
// 2. Razorpay tells us it is paid (webhook, or we ask Razorpay when the app
//    comes back). We mark it PAID, tell the parent, and hand it to the ERP as
//    online_payments/{razorpayPaymentId} with status PENDING_VERIFICATION.
// 3. Accounts approves it in the ERP, which adds it to the admission's
//    payments and totalPaid. The ERP stays the only fee ledger; we never edit
//    an admission.

export const ERP_ONLINE_PAYMENTS = "online_payments";

export class PayError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** The child's fee accounts, from the ERP, with sibling rolls excluded. */
export async function studentFeeAccounts(studentId: string) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: {
      id: true, name: true, enrollmentNo: true, parentId: true,
      parent: { select: { name: true, phone: true, pushToken: true, students: { select: { id: true, enrollmentNo: true } } } },
    },
  });
  if (!student) return null;
  const phone = String(student.parent.phone ?? "").replace(/\D/g, "").slice(-10);
  const siblingRolls = student.parent.students.filter(s => s.id !== studentId).map(s => s.enrollmentNo.trim());
  const accounts = await fetchFees(student.enrollmentNo.trim(), phone, siblingRolls);
  return { student, phone, accounts };
}

export function checkAmount(account: Pick<FeeAccount, "balance">, rupees: unknown): number {
  const n = Number(rupees);
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw new PayError("Enter the amount in whole rupees.");
  if (account.balance <= 0) throw new PayError("Nothing is due on this account.");
  if (n < 1) throw new PayError("Enter an amount of at least ₹1.");
  if (n > account.balance) throw new PayError(`The balance is ₹${account.balance.toLocaleString("en-IN")}. Enter that or less.`);
  return n * 100;
}

export async function startPayment(opts: {
  parentId: string; studentId: string; accountId: string; amount: unknown; callbackUrl: string;
}) {
  const fees = await studentFeeAccounts(opts.studentId);
  if (!fees || fees.student.parentId !== opts.parentId) throw new PayError("Student not found.", 404);
  const account = fees.accounts.find(a => a.id === opts.accountId);
  if (!account) throw new PayError("This fee account was not found.", 404);
  // Money already paid in the app but not yet approved by Accounts still
  // counts, so a parent cannot pay the same balance twice.
  const pending = (await pendingOnlinePayments(fees.student.id, [account.id])).reduce((s, p) => s + p.amount, 0);
  if (pending > 0 && account.balance - pending <= 0) {
    throw new PayError("Your earlier payment covers the balance. The centre is confirming it.");
  }
  let amountPaise: number;
  try {
    amountPaise = checkAmount({ balance: account.balance - pending }, opts.amount);
  } catch (e) {
    if (e instanceof PayError && pending > 0) {
      throw new PayError(`You can pay up to ₹${(account.balance - pending).toLocaleString("en-IN")}. ₹${pending.toLocaleString("en-IN")} you paid in the app is being confirmed.`);
    }
    throw e;
  }

  const row = await prisma.onlinePayment.create({
    data: {
      studentId: fees.student.id, parentId: opts.parentId, admissionId: account.id,
      rollNumber: account.rollNumber ?? fees.student.enrollmentNo, amountPaise,
    },
  });
  const link = await createPaymentLink({
    amountPaise,
    referenceId: row.id,
    description: `Fees for ${fees.student.name} (Roll ${row.rollNumber})${account.program ? ` · ${account.program}` : ""}`,
    customer: { name: fees.student.parent.name || "Parent", contact: `+91${fees.phone}` },
    notes: { kc_payment_id: row.id, admission_id: account.id, roll_number: row.rollNumber, student_name: fees.student.name.slice(0, 200) },
    callbackUrl: opts.callbackUrl,
    expireBy: Math.floor(Date.now() / 1000) + 60 * 60, // 1 hour
  });
  await prisma.onlinePayment.update({ where: { id: row.id }, data: { razorpayLinkId: link.id, shortUrl: link.short_url } });
  return { paymentId: row.id, url: link.short_url, amount: amountPaise / 100 };
}

/** Razorpay says the link is paid. Safe to call more than once. */
export async function markPaid(p: { linkId: string; paymentId: string; method?: string | null }) {
  const row = await prisma.onlinePayment.findUnique({ where: { razorpayLinkId: p.linkId } });
  if (!row) return { found: false };
  if (row.status !== "PAID") {
    const changed = await prisma.onlinePayment.updateMany({
      where: { id: row.id, status: { not: "PAID" } },
      data: { status: "PAID", razorpayPaymentId: p.paymentId, method: p.method ?? null, paidAt: new Date() },
    });
    if (changed.count === 1) {
      const parent = await prisma.parent.findUnique({ where: { id: row.parentId }, select: { pushToken: true } });
      const student = await prisma.student.findUnique({ where: { id: row.studentId }, select: { name: true } });
      sendPushNotification(
        parent?.pushToken ?? null,
        "Payment received",
        `₹${(row.amountPaise / 100).toLocaleString("en-IN")} received for ${student?.name ?? "your child"}'s fees. Accounts will confirm it shortly.`
      ).catch(() => {});
    }
  }
  await recordInErp(row.id);
  return { found: true };
}

/** Hands a PAID payment to the ERP for Accounts to approve. Idempotent. */
export async function recordInErp(onlinePaymentId: string) {
  const row = await prisma.onlinePayment.findUnique({ where: { id: onlinePaymentId } });
  if (!row || row.status !== "PAID" || row.erpRecordedAt || !row.razorpayPaymentId) return;
  const student = await prisma.student.findUnique({ where: { id: row.studentId }, select: { name: true } });
  const ref = erpDb().collection(ERP_ONLINE_PAYMENTS).doc(row.razorpayPaymentId);
  try {
    await ref.create({
      admissionId: row.admissionId,
      rollNumber: row.rollNumber,
      studentName: student?.name ?? "",
      amount: row.amountPaise / 100,
      method: row.method ?? null,
      razorpayPaymentId: row.razorpayPaymentId,
      razorpayLinkId: row.razorpayLinkId,
      kcPaymentId: row.id,
      paidAt: admin.firestore.Timestamp.fromDate(row.paidAt ?? new Date()),
      status: "PENDING_VERIFICATION",
      source: "KAP Connect app",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (e) {
    // 6 = ALREADY_EXISTS: an earlier call got there first.
    if ((e as { code?: number }).code !== 6) throw e;
  }
  await prisma.onlinePayment.update({ where: { id: row.id }, data: { erpRecordedAt: new Date() } });
}

/** Asks Razorpay about a payment still open (the app calls this when the parent returns). */
export async function refreshPayment(onlinePaymentId: string) {
  const row = await prisma.onlinePayment.findUnique({ where: { id: onlinePaymentId } });
  if (!row) return null;
  if (row.status === "CREATED" && row.razorpayLinkId) {
    const link = await fetchPaymentLink(row.razorpayLinkId);
    const pay = link.payments?.find(x => x.status === "captured") ?? link.payments?.[0];
    if (link.status === "paid" && pay) await markPaid({ linkId: link.id, paymentId: pay.payment_id, method: pay.method });
    else if (link.status === "expired" || link.status === "cancelled") {
      await prisma.onlinePayment.update({ where: { id: row.id }, data: { status: link.status.toUpperCase() } });
    }
  } else if (row.status === "PAID" && !row.erpRecordedAt) {
    await recordInErp(row.id);
  }
  return prisma.onlinePayment.findUnique({ where: { id: onlinePaymentId } });
}

/** Retries handing paid payments to the ERP (for the daily cron). */
export async function retryErpRecords() {
  const rows = await prisma.onlinePayment.findMany({ where: { status: "PAID", erpRecordedAt: null }, select: { id: true }, take: 100 });
  for (const r of rows) await recordInErp(r.id).catch(e => console.error("[online-payments] ERP record failed", r.id, e));
  return rows.length;
}

export type PendingOnline = { id: string; admissionId: string; amount: number; paidAt: string | null };

/** Paid in the app but not yet approved by Accounts, so the app can show them. */
export async function pendingOnlinePayments(studentId: string, admissionIds: string[]): Promise<PendingOnline[]> {
  if (admissionIds.length === 0) return [];
  const [mine, erpSnap] = await Promise.all([
    prisma.onlinePayment.findMany({ where: { studentId, status: "PAID" }, orderBy: { paidAt: "desc" }, take: 20 }),
    erpDb().collection(ERP_ONLINE_PAYMENTS).where("admissionId", "in", admissionIds.slice(0, 10)).get(),
  ]);
  const erp = new Map(erpSnap.docs.map(d => [d.id, String(d.get("status") ?? "")]));
  return mine
    .filter(m => m.razorpayPaymentId && (erp.get(m.razorpayPaymentId) ?? "PENDING_VERIFICATION") === "PENDING_VERIFICATION")
    .map(m => ({ id: m.id, admissionId: m.admissionId, amount: m.amountPaise / 100, paidAt: m.paidAt?.toISOString() ?? null }));
}

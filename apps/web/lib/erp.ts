import admin from "firebase-admin";

// Read-only link to the Unacademy Nashik ERP (Firebase project
// "unacademy-nashik-erp"), which OWNS fees. The parent app never writes there
// and keeps no copy: each request reads the child's admission live.
//
//   ERP_FIREBASE_SERVICE_ACCOUNT   service-account JSON for unacademy-nashik-erp

const APP_NAME = "erp";

export function erpConfigured(): boolean {
  return !!process.env["ERP_FIREBASE_SERVICE_ACCOUNT"];
}

export function erpDb(): admin.firestore.Firestore {
  const existing = admin.apps.find(a => a?.name === APP_NAME);
  const app =
    existing ??
    admin.initializeApp(
      {
        credential: admin.credential.cert(
          JSON.parse(process.env["ERP_FIREBASE_SERVICE_ACCOUNT"]!) as admin.ServiceAccount
        ),
      },
      APP_NAME
    );
  return app.firestore();
}

export type FeePayment = { amount: number; mode: string | null; date: string | null; type: string | null };

// Course names: newer admissions save the fee-structure key ("JEE_2Y") as
// program; its readable name lives in fee_structures/{key}.name.
let courseCache: { at: number; names: Map<string, string> } | null = null;

export async function courseNames(): Promise<Map<string, string>> {
  if (courseCache && Date.now() - courseCache.at < 10 * 60_000) return courseCache.names;
  const snap = await erpDb().collection("fee_structures").get();
  const names = new Map<string, string>();
  for (const d of snap.docs) {
    const n = d.get("name");
    if (typeof n === "string" && n.trim()) names.set(d.id, n.trim());
  }
  courseCache = { at: Date.now(), names };
  return names;
}

/** Readable course name for an admission's program value. */
export function courseName(program: unknown, names: Map<string, string>): string | null {
  const p = typeof program === "string" ? program.trim() : "";
  if (!p) return null;
  return names.get(p) ?? (/^[A-Z0-9_]+$/.test(p) ? p.replace(/_/g, " ") : p);
}

export type FeeInstalment = { n: number; amount: number; dueDate: string | null; paid: boolean };

export type FeeAccount = {
  id: string;
  program: string | null;
  rollNumber: string | null;
  status: string | null;
  totalFee: number;
  paid: number;
  balance: number;
  nextDueDate: string | null; // YYYY-MM-DD
  /** Money was refunded (full or part): nothing more is due. */
  refunded: boolean;
  /** Marked as left (dropout) in the ERP: nothing more is due. */
  left: boolean;
  /** The instalment plan from the admission form (empty for older admissions). */
  instalments: FeeInstalment[];
  payments: FeePayment[];
};

type Raw = Record<string, unknown>;

function toIsoDay(v: unknown): string | null {
  if (!v) return null;
  let d: Date | null = null;
  if (v instanceof admin.firestore.Timestamp) d = v.toDate();
  else if (v instanceof Date) d = v;
  else if (typeof v === "object" && v && "seconds" in v) d = new Date(Number((v as { seconds: number }).seconds) * 1000);
  else if (typeof v === "string") {
    // The ERP stores both YYYY-MM-DD and DD/MM/YYYY.
    const dmY = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmY) return `${dmY[3]}-${dmY[2]!.padStart(2, "0")}-${dmY[1]!.padStart(2, "0")}`;
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    d = new Date(v);
  }
  if (!d || isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Only the money fields leave the ERP: no proof images, staff names, phones or notes.
// Same rule as the ERP's Recovery desk (utils/recovery.js): a part counts as
// paid once totalPaid reaches the running total, within ₹100.
export function instalmentPlan(d: Raw): FeeInstalment[] {
  const plan = Array.isArray(d["installments"]) ? (d["installments"] as Raw[]) : [];
  const paid = num(d["totalPaid"]);
  let upTo = 0;
  return plan.map((p, i) => {
    const amount = num(p["amount"]);
    upTo += amount;
    return { n: num(p["n"]) || i + 1, amount, dueDate: toIsoDay(p["dueDate"] ?? p["date"]), paid: paid >= upTo - 100 };
  });
}

export function toAccount(id: string, d: Raw): FeeAccount {
  const totalFee = num(d["amount"]);
  const paid = num(d["totalPaid"]);
  const payments = Array.isArray(d["payments"]) ? (d["payments"] as Raw[]) : [];
  const instalments = instalmentPlan(d);
  // A refunded or dropped-out (ERP "Mark as left") student owes nothing more:
  // no balance, no due date, so no reminders.
  const left = String(d["status"] ?? "").toUpperCase() === "DROPPED";
  const refunded = left || String(d["status"] ?? "").toUpperCase() === "REFUNDED" || num(d["refundAmount"]) > 0;
  // Next due: a date Accounts / Recovery set by hand wins, else the first
  // unpaid part of the plan (as in the ERP).
  const nextDueDate = refunded ? null : toIsoDay(d["nextPaymentDate"]) ?? instalments.find(x => !x.paid)?.dueDate ?? null;
  return {
    id,
    program: (d["program"] as string) ?? null,
    rollNumber: d["rollNumber"] != null ? String(d["rollNumber"]) : null,
    status: (d["status"] as string) ?? null,
    totalFee,
    paid,
    balance: refunded ? 0 : Math.max(0, totalFee - paid),
    nextDueDate,
    refunded: refunded && !left,
    left,
    instalments: refunded ? [] : instalments,
    payments: payments
      .map(p => ({
        amount: num(p["amount"]),
        mode: (p["mode"] as string) ?? null,
        date: toIsoDay(p["date"]),
        type: (p["type"] as string) ?? null,
      }))
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")),
  };
}

export const HIDDEN_STATUSES = new Set(["REJECTED", "CANCELLED", "DELETED"]);

/**
 * The child's fee account(s). Matched by roll number first (the parent app's
 * enrollmentNo); if nothing matches, by the parent's phone on the admission,
 * skipping admissions that carry a sibling's roll number.
 */
export async function fetchFees(
  rollNumber: string,
  parentPhone: string,
  siblingRolls: string[] = []
): Promise<FeeAccount[]> {
  const db = erpDb();
  const col = db.collection("admissions");
  let docs = rollNumber ? (await col.where("rollNumber", "==", rollNumber).limit(5).get()).docs : [];
  if (docs.length === 0 && /^\d{10}$/.test(parentPhone)) {
    const byPhone = await Promise.all([
      col.where("phone", "==", parentPhone).limit(5).get(),
      col.where("parentPhone", "==", parentPhone).limit(5).get(),
    ]);
    const seen = new Map<string, admin.firestore.QueryDocumentSnapshot>();
    for (const s of byPhone) for (const d of s.docs) seen.set(d.id, d);
    // A parent's phone is on every child's admission, so drop any that
    // belong to a sibling, or one child would show another's fees.
    const siblings = new Set(siblingRolls.filter(Boolean));
    docs = [...seen.values()].filter(d => !siblings.has(String(d.get("rollNumber") ?? "")));
  }
  const names = await courseNames().catch(() => new Map<string, string>());
  return docs
    .map(d => toAccount(d.id, d.data()))
    .map(a => ({ ...a, program: courseName(a.program, names) }))
    .filter(a => !HIDDEN_STATUSES.has(String(a.status ?? "").toUpperCase()));
}

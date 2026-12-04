import { prisma } from "@/lib/prisma";
import { erpDb, HIDDEN_STATUSES, toAccount, type FeeAccount } from "@/lib/erp";
import { sendBatchPushNotifications } from "@/lib/notifications";

// Fee reminders to parents, from the ERP's next due date.
// Starts 2 weeks before the due date (Aditya, 15 Nov 2026): 14, 7, 3 and 1
// days before, on the day, then 3 and 7 days after if still unpaid. Each one
// goes once per instalment (FeeReminder table).

const BEFORE = [14, 7, 3, 1, 0];
const AFTER = [3, 7];

function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000);
}

export function istToday(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function rupees(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function prettyDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m! - 1]} ${y}`;
}

/** Which reminder (if any) is due today for this account. */
export function reminderFor(a: Pick<FeeAccount, "balance" | "nextDueDate">, today: string): { kind: string; daysLeft: number } | null {
  if (a.balance <= 0 || !a.nextDueDate) return null;
  const left = daysBetween(today, a.nextDueDate);
  if (left >= 0 && BEFORE.includes(left)) return { kind: `before-${left}`, daysLeft: left };
  if (left < 0 && AFTER.includes(-left)) return { kind: `after-${-left}`, daysLeft: left };
  return null;
}

export function reminderText(name: string, a: Pick<FeeAccount, "balance" | "nextDueDate">, daysLeft: number): { title: string; body: string } {
  const due = prettyDay(a.nextDueDate!);
  const amt = rupees(a.balance);
  if (daysLeft > 1) return { title: "Fee reminder", body: `${name}'s next fee instalment is due on ${due} (${daysLeft} days left). Balance: ${amt}.` };
  if (daysLeft === 1) return { title: "Fee due tomorrow", body: `${name}'s fee instalment is due tomorrow, ${due}. Balance: ${amt}.` };
  if (daysLeft === 0) return { title: "Fee due today", body: `${name}'s fee instalment is due today. Balance: ${amt}.` };
  return { title: "Fee overdue", body: `${name}'s fee instalment was due on ${due}. Balance: ${amt}. Please pay or contact the centre.` };
}

export async function sendFeeReminders(today = istToday()) {
  const snap = await erpDb().collection("admissions").where("status", "in", ["ACTIVE", "TOKEN_PAID"]).get();
  const due: { roll: string; account: FeeAccount; kind: string; daysLeft: number }[] = [];
  for (const d of snap.docs) {
    const a = toAccount(d.id, d.data());
    if (!a.rollNumber || HIDDEN_STATUSES.has(String(a.status ?? "").toUpperCase())) continue;
    const r = reminderFor(a, today);
    if (r) due.push({ roll: a.rollNumber, account: a, ...r });
  }
  if (due.length === 0) return { checked: snap.size, sent: 0 };

  const students = await prisma.student.findMany({
    where: { enrollmentNo: { in: due.map(d => d.roll) } },
    select: { enrollmentNo: true, name: true, parent: { select: { pushToken: true } } },
  });
  const byRoll = new Map(students.map(s => [s.enrollmentNo, s]));

  const messages: { to: string; title: string; body: string }[] = [];
  for (const d of due) {
    const s = byRoll.get(d.roll);
    if (!s?.parent?.pushToken) continue;
    // Claim the reminder first; a second run the same day finds it taken.
    const claimed = await prisma.feeReminder
      .create({ data: { rollNumber: d.roll, dueDate: d.account.nextDueDate!, kind: d.kind } })
      .then(() => true, () => false);
    if (!claimed) continue;
    messages.push({ to: s.parent.pushToken, ...reminderText(s.name || d.roll, d.account, d.daysLeft) });
  }
  await sendBatchPushNotifications(messages);
  return { checked: snap.size, sent: messages.length };
}

import { describe, expect, it } from "vitest";
import { toAccount } from "@/lib/erp";

const plan = [
  { n: 1, amount: 50000, dueDate: "2026-12-10" },
  { n: 2, amount: 50000, dueDate: "2027-02-10" },
  { n: 3, amount: 50000, dueDate: "2027-04-10" },
];

describe("toAccount with the new admission form's instalment plan", () => {
  it("takes the next due date from the first unpaid part", () => {
    const a = toAccount("A", { status: "ACTIVE", amount: 150000, totalPaid: 50000, installments: plan });
    expect(a.nextDueDate).toBe("2027-02-10");
    expect(a.instalments.map(x => x.paid)).toEqual([true, false, false]);
    expect(a.balance).toBe(100000);
  });

  it("lets a date Accounts set by hand win over the plan", () => {
    const a = toAccount("A", { status: "ACTIVE", amount: 150000, totalPaid: 50000, installments: plan, nextPaymentDate: "15/01/2027" });
    expect(a.nextDueDate).toBe("2027-01-15");
  });

  it("counts a part paid within ₹100", () => {
    const a = toAccount("A", { status: "ACTIVE", amount: 150000, totalPaid: 99950, installments: plan });
    expect(a.nextDueDate).toBe("2027-04-10");
  });

  it("has no due date when fully paid, or for older admissions without a plan or date", () => {
    expect(toAccount("A", { status: "ACTIVE", amount: 150000, totalPaid: 150000, installments: plan }).nextDueDate).toBeNull();
    expect(toAccount("A", { status: "ACTIVE", amount: 150000, totalPaid: 10000 }).nextDueDate).toBeNull();
    expect(toAccount("A", { status: "ACTIVE", amount: 150000, totalPaid: 10000 }).instalments).toEqual([]);
  });

  it("shows nothing due on a refunded admission", () => {
    const a = toAccount("A", { status: "ACTIVE", amount: 150000, totalPaid: 30000, refundAmount: 20000, installments: plan });
    expect(a.balance).toBe(0);
    expect(a.nextDueDate).toBeNull();
    expect(a.refunded).toBe(true);
    expect(a.instalments).toEqual([]);
  });
  it("shows nothing due once the student is marked as left", () => {
    const a = toAccount("A", { status: "DROPPED", amount: 150000, totalPaid: 30000, installments: plan });
    expect(a).toMatchObject({ balance: 0, nextDueDate: null, left: true, refunded: false, instalments: [] });
  });
});

import { describe, expect, it } from "vitest";
import { reminderFor, reminderText } from "@/lib/fee-reminders";

const acc = (nextDueDate: string | null, balance = 50000) => ({ balance, nextDueDate });

describe("reminderFor", () => {
  it("starts two weeks before the due date", () => {
    expect(reminderFor(acc("2026-12-18"), "2026-12-04")).toEqual({ kind: "before-14", daysLeft: 14 });
    expect(reminderFor(acc("2026-12-19"), "2026-12-04")).toBeNull();
  });
  it("reminds 7, 3, 1 days before and on the day", () => {
    for (const d of [7, 3, 1, 0]) {
      const due = new Date(Date.UTC(2026, 11, 4 + d)).toISOString().slice(0, 10);
      expect(reminderFor(acc(due), "2026-12-04")?.kind).toBe(`before-${d}`);
    }
    expect(reminderFor(acc("2026-12-09"), "2026-12-04")).toBeNull();
  });
  it("follows up 3 and 7 days late, then stops", () => {
    expect(reminderFor(acc("2026-12-01"), "2026-12-04")?.kind).toBe("after-3");
    expect(reminderFor(acc("2026-11-27"), "2026-12-04")?.kind).toBe("after-7");
    expect(reminderFor(acc("2026-11-20"), "2026-12-04")).toBeNull();
  });
  it("says nothing when paid up or no due date", () => {
    expect(reminderFor(acc("2026-12-04", 0), "2026-12-04")).toBeNull();
    expect(reminderFor(acc(null), "2026-12-04")).toBeNull();
  });
  it("works across a month end", () => {
    expect(reminderFor(acc("2027-01-01"), "2026-12-25")?.kind).toBe("before-7");
  });
});

describe("reminderText", () => {
  it("names the child, the date and the balance", () => {
    expect(reminderText("Riya", acc("2026-12-18", 100000), 14).body).toBe("Riya's next fee instalment is due on 18 Dec 2026 (14 days left). Balance: ₹1,00,000.");
    expect(reminderText("Riya", acc("2026-12-04"), 0).title).toBe("Fee due today");
    expect(reminderText("Riya", acc("2026-12-01"), -3).title).toBe("Fee overdue");
  });
});

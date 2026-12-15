import { describe, expect, it } from "vitest";
import { findDuplicates, nearlySame, sameChild } from "@/lib/duplicates";
import { sessionFor, sessionOfRoll, sessionsIn } from "@/lib/academic-year";

const st = (id: string, name: string, roll: string, over: Record<string, unknown> = {}) => ({
  id, name, enrollmentNo: roll, batch: "B", center: "Nashik Road", erpAdmissionId: null as string | null,
  parentPhone: "9000000001", attendance: 0, results: 0, ...over,
});

describe("names", () => {
  it("allows one letter of difference", () => {
    expect(nearlySame("arav", "aarav")).toBe(true);
    expect(nearlySame("bise", "bhise")).toBe(true);
    expect(nearlySame("shreya", "shreyas")).toBe(true);
    expect(nearlySame("om", "on")).toBe(false);
    expect(sameChild("Arya Bise", "ARYA bhise")).toBe(true);
    expect(sameChild("Arya Jadhav", "Arya Patil")).toBe(false);
    expect(sameChild("Riya", "Riya Patil")).toBe(true);
  });
});

describe("findDuplicates", () => {
  it("pairs an older KAP record with its ERP copy, older first", () => {
    const g = findDuplicates([
      st("old", "Arya Bise", "262002402", { attendance: 40 }),
      st("erp", "Arya Bhise", "110264559", { erpAdmissionId: "A1" }),
      st("other", "Om Rao", "262002410"),
    ]);
    expect(g).toEqual([expect.objectContaining({ kind: "older-number", samePhone: true })]);
    expect(g[0]!.students.map(s => s.id)).toEqual(["old", "erp"]);
  });

  it("lists two students with one enrollment number, keeping the one with history first", () => {
    const g = findDuplicates([st("a", "Sakshi C", "110269855"), st("b", "Sakshi Choudhary", "110269855", { attendance: 3 })]);
    expect(g[0]).toMatchObject({ kind: "same-number" });
    expect(g[0]!.students[0]!.id).toBe("b");
  });

  it("does not guess when two older records fit", () => {
    const g = findDuplicates([
      st("o1", "Riya Patil", "262000001"), st("o2", "Riya Patil", "262000002"),
      st("e", "Riya Patil", "110260001", { erpAdmissionId: "A" }),
    ]);
    expect(g).toEqual([]);
  });

  it("keeps different centres apart", () => {
    expect(findDuplicates([
      st("o", "Arya Bise", "262002402", { center: "College Road" }),
      st("e", "Arya Bise", "110264559", { erpAdmissionId: "A1" }),
    ])).toEqual([]);
  });
});

describe("academic year", () => {
  const now = new Date(2026, 11, 15); // 15 Dec 2026
  it("runs December to November", () => {
    expect(sessionFor(now)).toBe("2026-27");
    expect(sessionFor(new Date(2026, 10, 30))).toBe("2025-26");
  });
  it("reads the year from the roll number", () => {
    expect(sessionOfRoll("110261612", now)).toBe("2025-26");
    expect(sessionOfRoll("111270001", now)).toBe("2026-27");
    expect(sessionOfRoll("252010743", now)).toBe("2024-25");
    expect(sessionOfRoll("4821", now)).toBeNull();
    expect(sessionOfRoll("175421234", now)).toBeNull();
    expect(sessionsIn(["110261612", "252010743"], now)).toEqual(["2026-27", "2025-26", "2024-25"]);
  });
});

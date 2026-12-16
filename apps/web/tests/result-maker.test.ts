import { describe, expect, it } from "vitest";
import {
  cleanAnswer, cleanKey, computeResults, markQuestion, maxMarks, questionStats, rankAll, scoreStudent,
  templateProblems, PRESETS, type Section,
} from "@/lib/result-engine";
import { detectColumns, parseCsv, parseKeyText, readResponses, splitAnswerString } from "@/lib/result-import";
import { canCallApi, canOpenPage, normaliseRole } from "@/lib/admin-roles";

const single: Section = { subject: "Physics", from: 1, to: 4, type: "single", correct: 4, wrong: -1 };

describe("cleanAnswer / cleanKey", () => {
  it("normalises OMR cells", () => {
    expect(cleanAnswer(" a ", "single")).toBe("A");
    expect(cleanAnswer("3", "single")).toBe("C");
    expect(cleanAnswer("-", "single")).toBe("");
    expect(cleanAnswer(null, "single")).toBe("");
    expect(cleanAnswer("C,A", "multi")).toBe("AC");
    expect(cleanAnswer("*", "single")).toBe("*");
    expect(cleanAnswer(" 12.50 ", "numeric")).toBe("12.5");
  });
  it("reads keys incl. bonus, drop, alternatives and ranges", () => {
    expect(cleanKey("bonus", "single")).toBe("BONUS");
    expect(cleanKey("Dropped", "single")).toBe("DROP");
    expect(cleanKey("A/B", "single")).toBe("A/B");
    expect(cleanKey("2 or 4", "single")).toBe("B/D");
    expect(cleanKey("1.7 : 1.5", "numeric")).toBe("1.5:1.7");
  });
});

describe("markQuestion", () => {
  it("+4 / -1 / 0", () => {
    expect(markQuestion("A", "A", single, "all")).toEqual({ marks: 4, status: "correct" });
    expect(markQuestion("B", "A", single, "all")).toEqual({ marks: -1, status: "wrong" });
    expect(markQuestion("", "A", single, "all")).toEqual({ marks: 0, status: "unattempted" });
    expect(markQuestion("*", "A", single, "all")).toEqual({ marks: -1, status: "wrong" });
    expect(markQuestion("AB", "A", single, "all").status).toBe("wrong");
  });
  it("either-answer keys, bonus and drop", () => {
    expect(markQuestion("B", "A/B", single, "all").status).toBe("correct");
    expect(markQuestion("", "BONUS", single, "all")).toEqual({ marks: 4, status: "bonus" });
    expect(markQuestion("", "BONUS", single, "attempted")).toEqual({ marks: 0, status: "unattempted" });
    expect(markQuestion("C", "BONUS", single, "attempted")).toEqual({ marks: 4, status: "bonus" });
    expect(markQuestion("C", "DROP", single, "all")).toEqual({ marks: 0, status: "dropped" });
  });
  it("numeric exact and range", () => {
    const num: Section = { ...single, type: "numeric" };
    expect(markQuestion("5", "5", num, "all").status).toBe("correct");
    expect(markQuestion("1.6", "1.5:1.7", num, "all").status).toBe("correct");
    expect(markQuestion("2", "1.5:1.7", num, "all")).toEqual({ marks: -1, status: "wrong" });
  });
  it("multi with partial marks", () => {
    const multi: Section = { ...single, type: "multi", wrong: -2, partial: 1 };
    expect(markQuestion("AC", "AC", multi, "all").marks).toBe(4);
    expect(markQuestion("A", "AC", multi, "all")).toEqual({ marks: 1, status: "partial" });
    expect(markQuestion("AB", "AC", multi, "all")).toEqual({ marks: -2, status: "wrong" });
  });
});

describe("scoreStudent / rank", () => {
  const sections: Section[] = [
    { subject: "Physics", from: 1, to: 2, type: "single", correct: 4, wrong: -1 },
    { subject: "Chemistry", from: 3, to: 4, type: "single", correct: 4, wrong: -1 },
  ];
  const key = { "1": "A", "2": "B", "3": "C", "4": "D" };

  it("adds up per subject", () => {
    const r = scoreStudent({ rollNo: "1", name: "X", answers: ["A", "C", "", "D"] }, sections, key);
    expect(r.subjects["Physics"]).toMatchObject({ marks: 3, max: 8, correct: 1, wrong: 1 });
    expect(r.subjects["Chemistry"]).toMatchObject({ marks: 4, max: 8, correct: 1, unattempted: 1 });
    expect(r.total).toBe(7);
    expect(r.maxTotal).toBe(16);
    expect(r.percentage).toBe(43.75);
  });

  it("dropped question lowers the max", () => {
    expect(maxMarks(sections, { ...key, "2": "DROP" })).toEqual({ Physics: 4, Chemistry: 8 });
  });

  it("ties share a rank, NTA percentile (same or less)", () => {
    const ranked = rankAll([{ total: 10 }, { total: 50 }, { total: 50 }, { total: 0 }]);
    expect(ranked.map(r => [r.total, r.rank, r.percentile])).toEqual([
      [50, 1, 100], [50, 1, 100], [10, 3, 50], [0, 4, 25],
    ]);
  });

  it("key correction changes marks on recompute", () => {
    const rows = [
      { rollNo: "11", name: "A", answers: ["A", "B", "C", "D"] },
      { rollNo: "12", name: "B", answers: ["B", "B", "C", "D"] },
    ];
    expect(computeResults(rows, sections, key).find(r => r.rollNo === "12")!.total).toBe(11);
    expect(computeResults(rows, sections, { ...key, "1": "A/B" }).find(r => r.rollNo === "12")!.total).toBe(16);
  });

  it("answer any N of a section", () => {
    const secs: Section[] = [{ subject: "Maths", from: 1, to: 4, type: "numeric", correct: 4, wrong: 0, maxAttempt: 2 }];
    const r = scoreStudent({ rollNo: "1", name: "", answers: ["1", "2", "3", "4"] }, secs, { "1": "1", "2": "9", "3": "3", "4": "4" });
    expect(r.total).toBe(4); // only q1 (right) and q2 (wrong, 0) count
    expect(r.statuses).toEqual(["correct", "wrong", "ignored", "ignored"]);
    expect(r.maxTotal).toBe(8);
  });

  it("flags a key the toppers disagree with", () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({ rollNo: String(i), name: "", answers: ["B", "B", "C", "D"] }));
    const results = computeResults(rows, sections, key);
    const stats = questionStats(rows, results, sections, key);
    expect(stats[0]!.suspect).toBe(true);
    expect(stats[1]!.suspect).toBe(false);
  });

  it("presets are valid templates", () => {
    for (const p of PRESETS) expect(templateProblems(p.sections)).toEqual([]);
    expect(templateProblems([{ ...single }, { ...single, subject: "Chem" }])[0]).toMatch(/both/);
  });
});

describe("import", () => {
  it("parses CSV with quotes and finds columns", () => {
    const t = parseCsv('Sr,Roll No,Student Name,Q1,Q2,Q3\n1,110250001,"Patil, Riya",A,b,\n2,110250002,Om,C,-,D\n,Answer Key,,A,B,D\n');
    const map = detectColumns(t);
    expect(map.rollCol).toBe(1);
    expect(map.nameCol).toBe(2);
    expect(map.questionCols).toEqual({ 1: 3, 2: 4, 3: 5 });
    const { rows, keyRow } = readResponses(t, map, 3);
    expect(rows).toEqual([
      { rollNo: "110250001", name: "Patil, Riya", answers: ["A", "b", ""] },
      { rollNo: "110250002", name: "Om", answers: ["C", "-", "D"] },
    ]);
    expect(keyRow).toEqual(["A", "B", "D"]);
  });

  it("answer-string column", () => {
    const t = parseCsv("Roll,Name,Responses\n5,X,AB-D\n");
    const map = detectColumns(t);
    expect(map.stringCol).toBe(2);
    expect(readResponses(t, map, 4).rows[0]!.answers).toEqual(["A", "B", "", "D"]);
    expect(splitAnswerString("A,,C", 3)).toEqual(["A", "", "C"]);
  });

  it("header row below a title, numeric roll from Excel", () => {
    const t = [["CRT 03 Result"], ["Roll No.", "Name", "1", "2"], [110250009, "Sam", "A", "D"]];
    const map = detectColumns(t);
    expect(map.headerRow).toBe(1);
    expect(readResponses(t, map, 2).rows[0]).toEqual({ rollNo: "110250009", name: "Sam", answers: ["A", "D"] });
  });

  it("pasted keys", () => {
    expect(parseKeyText("1 A\n2. B\n3) c\n4 - bonus")).toEqual({ "1": "A", "2": "B", "3": "c", "4": "bonus" });
    expect(parseKeyText("1 A  2 B  3 C/D")).toEqual({ "1": "A", "2": "B", "3": "C/D" });
    expect(parseKeyText("ABCD")).toEqual({ "1": "A", "2": "B", "3": "C", "4": "D" });
    expect(parseKeyText("A\nB\n12.5", 21)).toEqual({ "21": "A", "22": "B", "23": "12.5" });
  });
});

describe("roles", () => {
  it("legacy staff = admin", () => {
    expect(normaliseRole("staff")).toBe("admin");
    expect(normaliseRole("faculty")).toBe("faculty");
  });
  it("faculty only views PTM data", () => {
    expect(canOpenPage("faculty", "/admin/batches/JEE-A")).toBe(true);
    expect(canOpenPage("faculty", "/admin/students/abc")).toBe(true);
    expect(canOpenPage("faculty", "/admin/qr-codes")).toBe(false);
    expect(canOpenPage("faculty", "/admin/results/maker")).toBe(false);
    expect(canOpenPage("counsellor", "/admin/settings")).toBe(false);
    expect(canCallApi("faculty", "/api/admin/students/abc", "GET")).toBe(true);
    expect(canCallApi("faculty", "/api/admin/students/abc", "PUT")).toBe(false);
    expect(canCallApi("faculty", "/api/admin/results", "POST")).toBe(false);
    expect(canCallApi("faculty", "/api/admin/results/maker/tests", "GET")).toBe(false);
    expect(canCallApi("counsellor", "/api/admin/results/sheet/x", "GET")).toBe(true);
    expect(canCallApi("faculty", "/api/admin/users", "GET")).toBe(false);
    expect(canCallApi("faculty", "/api/admin/erp-sync", "GET")).toBe(false);
  });
  it("operations runs results and ID cards, not settings or deletes", () => {
    expect(canOpenPage("operations", "/admin/qr-codes")).toBe(true);
    expect(canOpenPage("operations", "/admin/results/maker/xyz")).toBe(true);
    expect(canOpenPage("operations", "/admin/settings")).toBe(false);
    expect(canCallApi("operations", "/api/admin/results/maker/tests/x/publish", "POST")).toBe(true);
    expect(canCallApi("operations", "/api/admin/students/abc", "PUT")).toBe(true);
    expect(canCallApi("operations", "/api/admin/students/abc", "DELETE")).toBe(false);
    expect(canCallApi("operations", "/api/admin/students/bulk-delete", "POST")).toBe(false);
  });
  it("admin everything but users; owner all", () => {
    expect(canOpenPage("admin", "/admin/settings")).toBe(true);
    expect(canOpenPage("admin", "/admin/users")).toBe(false);
    expect(canCallApi("admin", "/api/admin/audit", "GET")).toBe(false);
    expect(canOpenPage("owner", "/admin/activity")).toBe(true);
    expect(canCallApi("owner", "/api/admin/something-new", "POST")).toBe(true);
    expect(canCallApi("operations", "/api/admin/something-new", "POST")).toBe(false);
  });
});

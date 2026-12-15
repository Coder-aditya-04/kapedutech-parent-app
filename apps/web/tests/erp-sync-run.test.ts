/* eslint-disable @typescript-eslint/no-explicit-any -- loose in-memory Prisma stand-in */
import { beforeEach, describe, expect, it, vi } from "vitest";

// runErpSync against a small in-memory stand-in for Prisma: checks that the
// sync never makes ERP-named batches and links (not copies) students that
// were in KAP Connect before the ERP.

type Row = Record<string, any>;
const db = { students: [] as Row[], parents: [] as Row[], batches: [] as Row[], runs: [] as Row[] };
let n = 0;
const id = (p: string) => `${p}${++n}`;
const inList = (v: unknown, w: any) => (w && typeof w === "object" && "in" in w ? w.in.includes(v) : v === w);
function matchStudent(s: Row, w: Row): boolean {
  if (w.OR) return w.OR.some((o: Row) => matchStudent(s, o));
  for (const [k, v] of Object.entries(w)) {
    if (k === "parent") { const p = db.parents.find(x => x.id === s.parentId); if (!p || !inList(p.phone, (v as Row).phone)) return false; continue; }
    if (v === null) { if (s[k] != null) return false; continue; }
    if (!inList(s[k], v)) return false;
  }
  return true;
}
const fake: any = {
  erpSyncRun: {
    create: async ({ data }: any) => { const r = { id: id("run"), ...data }; db.runs.push(r); return r; },
    update: async ({ where, data }: any) => Object.assign(db.runs.find(r => r.id === where.id)!, data),
  },
  student: {
    findMany: async ({ where }: any) => db.students.filter(s => matchStudent(s, where)).map(s => ({ ...s })),
    update: async ({ where, data }: any) => Object.assign(db.students.find(s => s.id === where.id)!, data),
    create: async ({ data }: any) => { const r = { id: id("stu"), ...data }; db.students.push(r); return r; },
  },
  batch: {
    findMany: async () => db.batches.map(b => ({ ...b })),
    upsert: async ({ create }: any) => {
      const found = db.batches.find(x => x.name === create.name && x.center === create.center);
      if (found) return found;
      const b: Row = { erpNames: [], ...create };
      db.batches.push(b);
      return b;
    },
  },
  parent: {
    findFirst: async ({ where }: any) => db.parents.find(p => inList(p.phone, where.phone)) ?? null,
    create: async ({ data }: any) => { const r = { id: id("par"), ...data }; db.parents.push(r); return r; },
  },
  $transaction: async (fn: any) => fn(fake),
};
vi.mock("@/lib/prisma", () => ({ prisma: fake }));

const { runErpSync, HOLD_BATCH } = await import("@/lib/erp-sync");

const adm = (roll: string, name: string, parentPhone: string, batchName: string, centerId = "UN_NASHIK_RD") => ({
  status: "ACTIVE", rollNumber: roll, studentName: name, centerId, parentPhone, batchName, fatherName: "Father",
});
const blank = { fatherName: null, motherName: null, studentPhone: null, dob: null, gender: null, address: null, course: null, erpAdmissionId: null };

beforeEach(() => {
  n = 0;
  db.parents = [{ id: "p1", name: "Bhise", phone: "9000000001" }, { id: "p2", name: "Mande", phone: "9000000002" }];
  db.batches = [
    { name: "Neet Excel_NR", center: "Nashik Road", erpNames: [] },
    { name: "NEET Growth", center: "Nashik Road", erpNames: ["NEET Growth 2027"] },
  ];
  db.students = [
    { id: "old1", userId: "262002402", enrollmentNo: "262002402", name: "Arya Bise", batch: "Neet Excel_NR", center: "Nashik Road", parentId: "p1", qrCode: "old1:262002402", ...blank },
    // Sibling on the same phone: must not be linked to Arya's admission.
    { id: "old2", userId: "262002403", enrollmentNo: "262002403", name: "Aditi Bhise", batch: "Neet Excel_NR", center: "Nashik Road", parentId: "p1", qrCode: "old2:262002403", ...blank },
  ];
  db.runs = [];
});

describe("runErpSync", () => {
  it("links a student who was in KAP Connect before, instead of copying them", async () => {
    const res = await runErpSync("test", [{ id: "A1", data: adm("110264559", "Arya Bhise", "9000000001", "NEET EXCEL") }]);
    expect(res).toMatchObject({ created: 0, linked: 1 });
    expect(db.students).toHaveLength(2);
    const arya = db.students.find(s => s.id === "old1")!;
    expect(arya).toMatchObject({ erpAdmissionId: "A1", enrollmentNo: "110264559", qrCode: "old1:110264559", batch: "Neet Excel_NR", name: "Arya Bhise" });
    expect(db.students.find(s => s.id === "old2")!.erpAdmissionId).toBeNull();
    expect(db.batches.map(b => b.name)).not.toContain("NEET EXCEL");

    // Next run finds it by the admission id: nothing new.
    const again = await runErpSync("test", [{ id: "A1", data: adm("110264559", "Arya Bhise", "9000000001", "NEET EXCEL") }]);
    expect(again).toMatchObject({ created: 0, linked: 0, unchanged: 1 });
    expect(db.students).toHaveLength(2);
  });

  it("never creates an ERP-named batch: unlinked ERP batches wait in New from ERP", async () => {
    const res = await runErpSync("test", [
      { id: "A2", data: adm("110260002", "Ayush Mande", "9000000002", "NEET_Conquer") },
      { id: "A3", data: adm("110260003", "Riya Shah", "9000000003", "NEET_Conquer") },
      { id: "A4", data: adm("110260004", "Om Rao", "9000000004", "neet growth 2027") },
      { id: "A5", data: adm("110260005", "Sai Rao", "9000000005", "neet excel_nr") },
    ]);
    expect(res.created).toBe(4);
    expect(db.batches.map(b => b.name).sort()).toEqual(["NEET Growth", HOLD_BATCH, "Neet Excel_NR"].sort());
    const batchOf = (roll: string) => db.students.find(s => s.enrollmentNo === roll)!.batch;
    expect(batchOf("110260002")).toBe(HOLD_BATCH);
    expect(batchOf("110260004")).toBe("NEET Growth");
    expect(batchOf("110260005")).toBe("Neet Excel_NR");
    expect(res.problems).toContainEqual(expect.objectContaining({ erpBatch: "NEET_Conquer", center: "Nashik Road", students: 2 }));
  });

  it("moves a waiting student once its ERP batch is linked", async () => {
    await runErpSync("test", [{ id: "A2", data: adm("110260002", "Ayush Mande", "9000000002", "NEET_Conquer") }]);
    db.batches.find(b => b.name === "NEET Growth")!.erpNames.push("NEET_Conquer");
    const res = await runErpSync("test", [{ id: "A2", data: adm("110260002", "Ayush Mande", "9000000002", "NEET_Conquer") }]);
    expect(res.updated).toBe(1);
    expect(db.students.find(s => s.enrollmentNo === "110260002")!.batch).toBe("NEET Growth");
  });
});

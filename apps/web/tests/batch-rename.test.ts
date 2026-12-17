import { beforeEach, describe, expect, it, vi } from "vitest";

type B = { id: string; name: string; center: string; erpNames: string[] };
const db = { batches: [] as B[], students: [] as { center: string; batch: string }[] };
const audit = vi.fn();

vi.mock("@/lib/admin-audit", () => ({ auditAdmin: (...a: unknown[]) => audit(...a) }));
vi.mock("@/lib/prisma", () => {
  const ieq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const batch = {
    findUnique: ({ where }: { where: { id: string } }) => Promise.resolve(db.batches.find(b => b.id === where.id) ?? null),
    findFirst: ({ where }: { where: { center: string; name: { equals: string }; id: { not: string } } }) =>
      Promise.resolve(db.batches.find(b => b.center === where.center && ieq(b.name, where.name.equals) && b.id !== where.id.not) ?? null),
    update: ({ where, data }: { where: { id: string }; data: Partial<B> }) => {
      const b = db.batches.find(x => x.id === where.id)!; Object.assign(b, data); return Promise.resolve(b);
    },
  };
  const student = {
    updateMany: ({ where, data }: { where: { center: string; batch: string }; data: { batch: string } }) => {
      let count = 0;
      for (const s of db.students) if (s.center === where.center && s.batch === where.batch) { s.batch = data.batch; count++; }
      return Promise.resolve({ count });
    },
  };
  const tx = { batch, student };
  return { prisma: { ...tx, $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

import { PATCH } from "@/app/api/admin/batches/[id]/route";
import { params, req } from "./helpers";

const rename = (id: string, name: string, secret = "test-admin-secret") => PATCH(
  req(`/api/admin/batches/${id}`, { method: "PATCH", headers: { "x-admin-secret": secret, "Content-Type": "application/json" }, body: JSON.stringify({ name }) }),
  params({ id }),
);

beforeEach(() => {
  audit.mockReset();
  db.batches = [
    { id: "b1", name: "Jee Excel - 1_NR", center: "Nashik Road", erpNames: [] },
    { id: "b2", name: "JEE EXCEL - 2", center: "Nashik Road", erpNames: [] },
    { id: "b3", name: "Jee Excel - 1_NR", center: "College Road", erpNames: [] },
  ];
  db.students = [
    { center: "Nashik Road", batch: "Jee Excel - 1_NR" },
    { center: "Nashik Road", batch: "Jee Excel - 1_NR" },
    { center: "College Road", batch: "Jee Excel - 1_NR" },
  ];
});

describe("PATCH /api/admin/batches/[id] (rename)", () => {
  it("needs an admin", async () => {
    expect((await rename("b1", "JEE EXCEL - 1", "nope")).status).toBe(401);
  });

  it("renames, moves only that centre's students and keeps the old name for the ERP sync", async () => {
    const res = await rename("b1", "  JEE   EXCEL - 1 ");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "JEE EXCEL - 1", moved: 2 });
    expect(db.batches[0]).toMatchObject({ name: "JEE EXCEL - 1", erpNames: ["Jee Excel - 1_NR"] });
    expect(db.students.map(s => s.batch)).toEqual(["JEE EXCEL - 1", "JEE EXCEL - 1", "Jee Excel - 1_NR"]);
    expect(audit).toHaveBeenCalledOnce();
  });

  it("refuses a name another batch at the same centre already has", async () => {
    const res = await rename("b1", "jee excel - 2");
    expect(res.status).toBe(409);
    expect(db.batches[0]!.name).toBe("Jee Excel - 1_NR");
  });

  it("does not keep a case-only old name as an ERP name", async () => {
    await rename("b1", "JEE EXCEL - 1_NR");
    expect(db.batches[0]).toMatchObject({ name: "JEE EXCEL - 1_NR", erpNames: [] });
  });

  it("refuses an empty name and a missing batch", async () => {
    expect((await rename("b1", "   ")).status).toBe(400);
    expect((await rename("nope", "X")).status).toBe(404);
  });
});

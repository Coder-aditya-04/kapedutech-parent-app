import { firstName } from "@/lib/names";

// Finds students that are probably the same child twice in KAP Connect.
//  - "same-number": two students with one enrollment number.
//  - "older-number": a student synced from the ERP (new roll number) and a
//    student that was in KAP Connect before, under an older number, at the
//    same centre with a matching name.
// Nothing here changes data; an admin picks which record to keep.

export type DupStudent = {
  id: string; name: string; enrollmentNo: string; batch: string; center: string;
  erpAdmissionId: string | null; parentPhone: string; attendance: number; results: number;
};
export type DupGroup = {
  kind: "same-number" | "older-number";
  /** The record we suggest keeping first, then the other(s). */
  students: DupStudent[];
  samePhone: boolean;
};

const words = (n: string) => n.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean);
const surname = (n: string) => { const w = words(n); return w.length > 1 ? w[w.length - 1]! : ""; };
const phone = (p: string) => p.replace(/\D/g, "").slice(-10);

/** One letter added, dropped or changed ("Arav" / "Aarav", "Bise" / "Bhise"). */
export function nearlySame(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Same child by name: first names (nearly) equal and, when both have one, surnames (nearly) equal. */
export function sameChild(a: string, b: string): boolean {
  const fa = firstName(a), fb = firstName(b);
  if (!fa || !fb || !nearlySame(fa, fb)) return false;
  const la = surname(a), lb = surname(b);
  return !la || !lb || nearlySame(la, lb);
}

const keepFirst = (a: DupStudent, b: DupStudent) =>
  // The record with more history first; then the one already linked to the ERP.
  (b.attendance + b.results) - (a.attendance + a.results) || Number(!!b.erpAdmissionId) - Number(!!a.erpAdmissionId);

export function findDuplicates(all: DupStudent[]): DupGroup[] {
  const out: DupGroup[] = [];
  const seen = new Set<string>();

  const byNo = new Map<string, DupStudent[]>();
  for (const s of all) byNo.set(s.enrollmentNo, [...(byNo.get(s.enrollmentNo) ?? []), s]);
  for (const list of byNo.values()) {
    if (list.length < 2) continue;
    const students = [...list].sort(keepFirst);
    students.forEach(s => seen.add(s.id));
    out.push({ kind: "same-number", students, samePhone: new Set(students.map(s => phone(s.parentPhone))).size === 1 });
  }

  const older = all.filter(s => !s.erpAdmissionId && !seen.has(s.id));
  for (const e of all) {
    if (!e.erpAdmissionId || seen.has(e.id)) continue;
    const twins = older.filter(o => !seen.has(o.id) && o.center === e.center && o.enrollmentNo !== e.enrollmentNo && sameChild(o.name, e.name));
    if (twins.length !== 1) continue; // none, or not sure which one
    const o = twins[0]!;
    seen.add(o.id); seen.add(e.id);
    // Keep the older record: its ID card, history and batch.
    out.push({ kind: "older-number", students: [o, e], samePhone: phone(o.parentPhone) === phone(e.parentPhone) });
  }
  return out;
}

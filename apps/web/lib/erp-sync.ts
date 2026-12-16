import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { courseName, courseNames, erpConfigured, erpDb } from "@/lib/erp";
import { firstName } from "@/lib/names";
import { sessionOfRoll } from "@/lib/academic-year";

// ERP -> KAP Connect student sync.
//
// The Unacademy Nashik ERP owns admissions. When Accounts finalises one, the
// admission becomes ACTIVE and gets its roll number (later COMPLETED once fully
// paid). This copies those students into KAP Connect so the admin portal has
// them with their details, their QR code is ready for the ID card, and the
// punch-in/punch-out scan knows them.
//
// Rules:
//  - The roll number is the KAP Connect enrollment number (the join key).
//  - Only College Road (111) and Nashik Road (110). Prayas (112) is not on
//    KAP Connect.
//  - A student already in KAP Connect keeps its id and qrCode, so ID cards
//    that are already printed keep working. Its parent is not changed either,
//    so a parent's login never moves to another account.
//  - Nothing is ever deleted here; a refunded or dropped admission is left as
//    it is in KAP Connect.
//  - The ERP is only read.
//  - From the 2026-27 session the ERP batch is the student's batch and ERP
//    transfers follow (ERP_BATCH_FROM). For earlier sessions:
//  - The sync never creates a batch named after an ERP batch (Aditya, 15 Dec
//    2026). An ERP batch linked in Settings > ERP batch names, or spelled like
//    a KAP Connect batch, is used; any other new student waits in the
//    centre's "New from ERP" batch until the ERP batch is linked.
//  - A student who was in KAP Connect before the ERP (older enrollment
//    number) is linked, not copied: same centre, same parent phone and same
//    first name. Once linked, the admission id is the join key.

export const SYNCED_STATUSES = ["ACTIVE", "COMPLETED"] as const;

type Raw = Record<string, unknown>;

export type ErpStudent = {
  admissionId: string;
  enrollmentNo: string;
  name: string;
  batch: string;
  center: "College Road" | "Nashik Road";
  parentPhone: string;
  parentName: string;
  fatherName: string | null;
  motherName: string | null;
  studentPhone: string | null;
  dob: string | null;
  gender: string | null;
  address: string | null;
  course: string | null;
};

export type Skip = {
  admissionId: string; enrollmentNo?: string; name?: string; reason: string;
  /** Set on "ERP batch not linked" notes, so Settings can offer the name. */
  erpBatch?: string; center?: string; students?: number;
};

/** Where new ERP students wait when their ERP batch is not linked yet. */
export const HOLD_BATCH = "New from ERP";

// Aditya, 16 Dec 2026: from the 2026-27 session (Dec 2026 on) the ERP batch is
// the real batch. Such a student goes into a KAP Connect batch named exactly
// like the ERP batch (made when missing), and a batch transfer done in the
// ERP moves the student here too. Students of earlier sessions keep their
// KAP Connect batch. The session comes from the roll number (110 27 xxxx).
export const ERP_BATCH_FROM = "2026-27";
export function erpOwnsBatch(roll: string): boolean {
  const session = sessionOfRoll(roll);
  return !!session && session >= ERP_BATCH_FROM;
}

export { firstName };

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const orNull = (v: unknown): string | null => text(v) || null;

/** Last 10 digits of an Indian mobile number, or "" if it is not one. */
export function phone10(v: unknown): string {
  const d = text(v).replace(/\D/g, "");
  const last = d.length > 10 ? d.slice(-10) : d;
  return /^[6-9]\d{9}$/.test(last) ? last : "";
}

/** KAP Connect centre for an admission, or null for Prayas / unknown. */
export function centerFor(roll: string, centerId: unknown): ErpStudent["center"] | null {
  if (/^\d{9}$/.test(roll)) {
    if (roll.startsWith("111")) return "College Road";
    if (roll.startsWith("110")) return "Nashik Road";
    if (roll.startsWith("112")) return null;
  }
  // Older roll numbers do not carry the centre, so use the admission's centre.
  const c = text(centerId).toUpperCase();
  if (c === "UN_NASHIK_RD") return "Nashik Road";
  if (c === "PRAYAS") return null;
  if (c === "UN_COLLEGE" || c === "") return "College Road";
  return null;
}

function dateText(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "object" && v && "seconds" in v) {
    return new Date(Number((v as { seconds: number }).seconds) * 1000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  }
  return null;
}

/** Turns one ERP admission into a KAP Connect student, or says why not. */
export function fromAdmission(admissionId: string, d: Raw, names: Map<string, string> = new Map()): ErpStudent | Skip {
  const enrollmentNo = text(d["rollNumber"]);
  const name = text(d["studentName"]);
  const base = { admissionId, enrollmentNo, name };
  const status = text(d["status"]).toUpperCase();
  if (!(SYNCED_STATUSES as readonly string[]).includes(status)) return { ...base, reason: `status ${status || "missing"}` };
  if (!enrollmentNo) return { ...base, reason: "no roll number yet" };
  if (!name) return { ...base, reason: "no student name" };

  const center = centerFor(enrollmentNo, d["centerId"]);
  if (!center) return { ...base, reason: "not a College Road or Nashik Road student" };

  const studentPhone = phone10(d["phone"]);
  const parentPhone = phone10(d["parentPhone"]) || phone10(d["fatherPhone"]) || studentPhone;
  if (!parentPhone) return { ...base, reason: "no valid parent phone" };

  const fatherName = orNull(d["fatherName"]);
  const motherName = orNull(d["motherName"]);
  const address = [text(d["address"]), text(d["city"]), text(d["pincode"])].filter(Boolean).join(", ") || null;

  return {
    admissionId,
    enrollmentNo,
    name,
    batch: text(d["batchAssigned"]) || text(d["batchName"]),
    center,
    parentPhone,
    parentName: fatherName || motherName || "Parent",
    fatherName,
    motherName,
    studentPhone: studentPhone || null,
    dob: dateText(d["dob"]),
    gender: orNull(d["gender"]),
    address,
    course: courseName(d["program"], names),
  };
}

export const isSkip = (x: ErpStudent | Skip): x is Skip => "reason" in x;

export type SyncResult = {
  runId: string | null;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  problems: Skip[];
  /** Admissions passed over on purpose (not yet finalised, Prayas, ...). Not problems. */
  ignored: number;
  /** Students already in KAP Connect (older number) linked to their ERP admission. */
  linked: number;
};

// Fields the ERP owns on an existing KAP Connect student.
const OWNED = ["name", "center", "fatherName", "motherName", "studentPhone", "dob", "gender", "address", "course"] as const;

type Existing = {
  id: string;
  enrollmentNo: string;
  batch: string;
  erpAdmissionId: string | null;
} & Record<(typeof OWNED)[number], string | null>;

/** What to change on an existing student; empty if nothing. */
export function diffStudent(cur: Existing, erp: ErpStudent, batchName: string, followErp = false): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of OWNED) {
    const v = erp[k];
    // Never blank out a value an admin typed in KAP Connect.
    if (v && v !== cur[k]) out[k] = v;
  }
  // The batch is KAP Connect's: teachers arrange existing students themselves.
  // The ERP batch is used only for a new student, or one with no batch yet
  // (or still waiting in "New from ERP" once its ERP batch gets linked).
  // From ERP_BATCH_FROM the ERP batch wins, so a transfer in the ERP follows.
  const waiting = !cur.batch.trim() || cur.batch === HOLD_BATCH;
  if (batchName && (waiting || followErp) && batchName !== cur.batch) out["batch"] = batchName;
  if (cur.erpAdmissionId !== erp.admissionId) out["erpAdmissionId"] = erp.admissionId;
  return out;
}

const OWN_SKIP_REASONS = new Set(["no roll number yet", "not a College Road or Nashik Road student"]);

/**
 * Reads the finalised admissions from the ERP and creates or updates the
 * matching KAP Connect students. Safe to run any number of times.
 * `admissions` lets tests and scripts pass documents in instead of reading
 * Firestore.
 */
export async function runErpSync(
  trigger: string,
  admissions?: { id: string; data: Raw }[]
): Promise<SyncResult> {
  let names = new Map<string, string>();
  if (!admissions) {
    if (!erpConfigured()) throw new Error("ERP_FIREBASE_SERVICE_ACCOUNT is not set");
    const snap = await erpDb().collection("admissions").where("status", "in", [...SYNCED_STATUSES, "REFUNDED", "DROPPED"]).get();
    admissions = snap.docs.map(d => ({ id: d.id, data: d.data() }));
    names = await courseNames().catch(() => names);
  }

  const run = await prisma.erpSyncRun.create({ data: { trigger } });
  const res: SyncResult = { runId: run.id, created: 0, updated: 0, unchanged: 0, skipped: 0, problems: [], ignored: 0, linked: 0 };

  // Map, and refuse a roll number that two ERP admissions both claim.
  const byRoll = new Map<string, ErpStudent>();
  const clash = new Set<string>();
  for (const a of admissions) {
    const s = fromAdmission(a.id, a.data, names);
    if (isSkip(s)) {
      if (OWN_SKIP_REASONS.has(s.reason) || s.reason.startsWith("status ")) res.ignored++;
      else { res.skipped++; res.problems.push(s); }
      continue;
    }
    if (byRoll.has(s.enrollmentNo)) clash.add(s.enrollmentNo);
    byRoll.set(s.enrollmentNo, s);
  }
  for (const roll of clash) {
    const s = byRoll.get(roll)!;
    byRoll.delete(roll);
    res.skipped++;
    res.problems.push({ admissionId: s.admissionId, enrollmentNo: roll, name: s.name, reason: "roll number used by two ERP admissions" });
  }

  // A fully refunded student usually left: flag the KAP Connect record so an
  // admin can remove it. Never delete automatically (attendance history).
  const goneStatus = new Map<string, string>(admissions.map(a => [a.id, text(a.data["status"]).toUpperCase()] as [string, string]).filter(([, st]) => st === "REFUNDED" || st === "DROPPED"));
  if (goneStatus.size) {
    const left = await prisma.student.findMany({ where: { erpAdmissionId: { in: [...goneStatus.keys()] } }, select: { erpAdmissionId: true, enrollmentNo: true, name: true } });
    for (const l of left) res.problems.push({
      admissionId: l.erpAdmissionId!, enrollmentNo: l.enrollmentNo, name: l.name,
      reason: goneStatus.get(l.erpAdmissionId!) === "DROPPED"
        ? "marked as left (dropout) in the ERP: remove from KAP Connect"
        : "fees refunded in the ERP: remove from KAP Connect if the student left",
    });
  }

  const rolls = [...byRoll.keys()];
  const admissionIds = [...byRoll.values()].map(s => s.admissionId);
  const [existingRows, batches] = await Promise.all([
    prisma.student.findMany({
      where: { OR: [{ enrollmentNo: { in: rolls } }, { erpAdmissionId: { in: admissionIds } }] },
      select: { id: true, enrollmentNo: true, batch: true, erpAdmissionId: true, name: true, center: true, fatherName: true, motherName: true, studentPhone: true, dob: true, gender: true, address: true, course: true },
    }),
    prisma.batch.findMany({ select: { name: true, center: true, erpNames: true } }),
  ]);

  const existing = new Map<string, Existing[]>();
  const byAdmission = new Map<string, Existing>();
  for (const e of existingRows) {
    existing.set(e.enrollmentNo, [...(existing.get(e.enrollmentNo) ?? []), e as Existing]);
    if (e.erpAdmissionId) byAdmission.set(e.erpAdmissionId, e as Existing);
  }

  // Batch names: reuse KAP Connect's spelling when only the case differs, so a
  // student is not dropped from a batch over "JEE A" vs "Jee A".
  const batchKey = (name: string, center: string) => `${center}|${name.trim().toLowerCase()}`;
  const knownBatch = new Map(batches.map(b => [batchKey(b.name, b.center), b.name]));
  const realBatch = new Map(knownBatch); // by name only, without Settings links
  // Settings > ERP batch names: an ERP name linked to a KAP Connect batch goes
  // straight into that batch.
  for (const b of batches) for (const n of b.erpNames) knownBatch.set(batchKey(n, b.center), b.name);
  // Any other ERP batch name: the student waits in "New from ERP" (made once
  // per centre), and the ERP name is listed so an admin can link it.
  const unlinked = new Map<string, Skip>();
  async function batchName(name: string, center: string): Promise<string> {
    const found = name ? knownBatch.get(batchKey(name, center)) : undefined;
    if (found) return found;
    if (name) {
      const k = batchKey(name, center);
      const note = unlinked.get(k) ?? {
        admissionId: "", erpBatch: name, center, students: 0,
        reason: `ERP batch "${name}" (${center}) is not linked: link it in Settings > ERP batch names`,
      };
      note.students = (note.students ?? 0) + 1;
      unlinked.set(k, note);
    }
    const holdKey = batchKey(HOLD_BATCH, center);
    if (!knownBatch.has(holdKey)) {
      await prisma.batch.upsert({ where: { name_center: { name: HOLD_BATCH, center } }, create: { name: HOLD_BATCH, center }, update: {} });
      knownBatch.set(holdKey, HOLD_BATCH);
    }
    return HOLD_BATCH;
  }
  const needsBatch = (cur: string) => !cur.trim() || cur === HOLD_BATCH;

  // New-session students: the ERP batch itself, made in KAP Connect when
  // missing. Same name in another case reuses the KAP Connect spelling.
  async function erpBatch(name: string, center: string): Promise<string> {
    if (!name) return batchName(name, center);
    const key = batchKey(name, center);
    const found = realBatch.get(key);
    if (found) return found;
    await prisma.batch.upsert({ where: { name_center: { name, center } }, create: { name, center }, update: {} });
    realBatch.set(key, name);
    knownBatch.set(key, name);
    return name;
  }

  for (const s of byRoll.values()) {
    try {
      // Already linked to this admission: that student, whatever its number.
      const linkedTo = byAdmission.get(s.admissionId);
      const matches = linkedTo ? [linkedTo] : (existing.get(s.enrollmentNo) ?? []);
      if (matches.length > 1) {
        res.skipped++;
        res.problems.push({ admissionId: s.admissionId, enrollmentNo: s.enrollmentNo, name: s.name, reason: "KAP Connect has two students with this enrollment no" });
        continue;
      }
      const details = {
        fatherName: s.fatherName, motherName: s.motherName, studentPhone: s.studentPhone,
        dob: s.dob, gender: s.gender, address: s.address, course: s.course,
      };

      if (matches.length === 1) {
        // Only look up (and maybe create) the ERP batch when it will be used,
        // so syncing never leaves empty ERP-named batches behind.
        const follow = erpOwnsBatch(s.enrollmentNo);
        const batch = follow ? await erpBatch(s.batch, s.center) : needsBatch(matches[0]!.batch) ? await batchName(s.batch, s.center) : "";
        const change = diffStudent(matches[0]!, s, batch, follow);
        if (Object.keys(change).length === 0) { res.unchanged++; continue; }
        await prisma.student.update({ where: { id: matches[0]!.id }, data: { ...change, erpSyncedAt: new Date() } });
        res.updated++;
        continue;
      }

      // Not found by roll number: maybe the student was in KAP Connect
      // before the ERP, under an older number. Same centre, same parent phone
      // and same first name (siblings share the phone, so the name must
      // match too) means the same child: link it instead of making a copy.
      const phones = [s.parentPhone, `+91${s.parentPhone}`, `91${s.parentPhone}`];
      const first = firstName(s.name);
      const sameFamily = first ? await prisma.student.findMany({
        where: { erpAdmissionId: null, center: s.center, parent: { phone: { in: phones } } },
        select: { id: true, enrollmentNo: true, batch: true, erpAdmissionId: true, name: true, center: true, fatherName: true, motherName: true, studentPhone: true, dob: true, gender: true, address: true, course: true },
      }) : [];
      const same = sameFamily.filter(o => firstName(o.name) === first);
      if (same.length === 1) {
        const old = same[0] as Existing;
        const follow = erpOwnsBatch(s.enrollmentNo);
        const batch = follow ? await erpBatch(s.batch, s.center) : needsBatch(old.batch) ? await batchName(s.batch, s.center) : "";
        const change = diffStudent(old, s, batch, follow);
        // It takes the ERP roll number (ERP roll = KAP Connect enrollment no),
        // so ERP-printed cards scan. Cards printed earlier carry the student
        // id, which does not change, so they keep working.
        await prisma.student.update({
          where: { id: old.id },
          data: { ...change, enrollmentNo: s.enrollmentNo, userId: s.enrollmentNo, qrCode: `${old.id}:${s.enrollmentNo}`, erpSyncedAt: new Date() },
        });
        res.linked++;
        continue;
      }

      // New student: find the family by phone (siblings share one parent
      // login), else create the parent.
      const parent =
        (await prisma.parent.findFirst({ where: { phone: { in: phones } } })) ??
        (await prisma.parent.create({ data: { name: s.parentName, phone: s.parentPhone } }));

      const batch = erpOwnsBatch(s.enrollmentNo) ? await erpBatch(s.batch, s.center) : await batchName(s.batch, s.center);
      await prisma.$transaction(async tx => {
        const created = await tx.student.create({
          data: {
            userId: s.enrollmentNo,
            enrollmentNo: s.enrollmentNo,
            name: s.name,
            batch,
            center: s.center,
            qrCode: `pending-${s.admissionId}`,
            parentId: parent.id,
            erpAdmissionId: s.admissionId,
            erpSyncedAt: new Date(),
            ...details,
          },
        });
        // Same QR format as a student added by hand: "<id>:<enrollmentNo>".
        await tx.student.update({
          where: { id: created.id },
          data: { qrCode: `${created.id}:${s.enrollmentNo}`, qrCodeGenerated: true },
        });
      });
      res.created++;
    } catch (e) {
      res.skipped++;
      const reason =
        e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
          ? "already linked to another KAP Connect student"
          : `error: ${e instanceof Error ? e.message : String(e)}`;
      res.problems.push({ admissionId: s.admissionId, enrollmentNo: s.enrollmentNo, name: s.name, reason });
    }
  }

  res.problems.push(...unlinked.values());

  await prisma.erpSyncRun.update({
    where: { id: run.id },
    data: {
      finishedAt: new Date(),
      created: res.created,
      updated: res.updated + res.linked,
      unchanged: res.unchanged,
      skipped: res.skipped,
      problems: res.problems.slice(0, 200) as unknown as Prisma.InputJsonValue,
    },
  });
  return res;
}

/** Runs the sync unless one finished less than `minutes` ago (for page-open syncs). */
export async function syncIfStale(trigger: string, minutes: number): Promise<SyncResult | null> {
  const last = await prisma.erpSyncRun.findFirst({ orderBy: { startedAt: "desc" } });
  if (last && Date.now() - last.startedAt.getTime() < minutes * 60_000) return null;
  return runErpSync(trigger);
}

import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { findDuplicates } from "@/lib/duplicates";
import { HOLD_BATCH } from "@/lib/erp-sync";

// Students > Duplicates. GET lists students that look like the same child
// twice. POST { keepId, removeId } merges them: the removed record's
// attendance and results move to the kept one, the kept one takes the ERP
// link and the ERP roll number (so the ERP sync never makes the copy again),
// and the removed record is deleted. The parent logins are not touched.

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const [students, att, res] = await Promise.all([
      prisma.student.findMany({
        select: { id: true, name: true, enrollmentNo: true, batch: true, center: true, erpAdmissionId: true, parent: { select: { phone: true } } },
      }),
      prisma.attendance.groupBy({ by: ["studentId"], _count: { _all: true } }),
      prisma.testResult.groupBy({ by: ["studentId"], _count: { _all: true } }),
    ]);
    const a = new Map(att.map(x => [x.studentId, x._count._all]));
    const r = new Map(res.map(x => [x.studentId, x._count._all]));
    const groups = findDuplicates(students.map(s => ({
      id: s.id, name: s.name, enrollmentNo: s.enrollmentNo, batch: s.batch, center: s.center,
      erpAdmissionId: s.erpAdmissionId, parentPhone: s.parent?.phone ?? "",
      attendance: a.get(s.id) ?? 0, results: r.get(s.id) ?? 0,
    })));
    return Response.json(groups);
  } catch (e) {
    console.error("[admin-duplicates-list]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const { keepId, removeId } = await request.json() as { keepId?: string; removeId?: string };
    if (!keepId || !removeId || keepId === removeId) {
      return Response.json({ message: "Pick the student to keep and the one to remove." }, { status: 400 });
    }
    const result = await prisma.$transaction(async tx => {
      const [keep, drop] = await Promise.all([
        tx.student.findUnique({ where: { id: keepId } }),
        tx.student.findUnique({ where: { id: removeId } }),
      ]);
      if (!keep || !drop) return { status: 404, message: "Student not found (maybe already merged)." };
      if (keep.center !== drop.center) return { status: 400, message: "These two students are at different centres." };
      if (keep.erpAdmissionId && drop.erpAdmissionId && keep.erpAdmissionId !== drop.erpAdmissionId) {
        return { status: 400, message: "Both are linked to different ERP admissions: they are two students in the ERP too." };
      }

      const moved = await tx.attendance.updateMany({ where: { studentId: drop.id }, data: { studentId: keep.id } });
      const results = await tx.testResult.updateMany({ where: { studentId: drop.id }, data: { studentId: keep.id } });

      // The ERP link and roll number go to the kept record.
      const admissionId = keep.erpAdmissionId ?? drop.erpAdmissionId;
      const roll = !keep.erpAdmissionId && drop.erpAdmissionId ? drop.enrollmentNo : keep.enrollmentNo;
      if (drop.erpAdmissionId) await tx.student.update({ where: { id: drop.id }, data: { erpAdmissionId: null } });

      const fill = <T,>(k: T | null, d: T | null) => k ?? d;
      await tx.student.update({
        where: { id: keep.id },
        data: {
          erpAdmissionId: admissionId,
          enrollmentNo: roll,
          userId: roll,
          qrCode: `${keep.id}:${roll}`,
          qrCodeGenerated: true,
          batch: !keep.batch.trim() || keep.batch === HOLD_BATCH ? drop.batch : keep.batch,
          fatherName: fill(keep.fatherName, drop.fatherName),
          motherName: fill(keep.motherName, drop.motherName),
          studentPhone: fill(keep.studentPhone, drop.studentPhone),
          dob: fill(keep.dob, drop.dob),
          gender: fill(keep.gender, drop.gender),
          address: fill(keep.address, drop.address),
          course: fill(keep.course, drop.course),
          erpSyncedAt: fill(keep.erpSyncedAt, drop.erpSyncedAt),
        },
      });
      await tx.student.delete({ where: { id: drop.id } });
      return { status: 200, message: "Merged.", movedAttendance: moved.count, movedResults: results.count, enrollmentNo: roll };
    });
    const { status, ...body } = result;
    return Response.json(body, { status });
  } catch (e) {
    console.error("[admin-duplicates-merge]", e);
    return Response.json({ message: "Internal server error" }, { status: 500 });
  }
}

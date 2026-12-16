import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { erpConfigured, fetchFees } from "@/lib/erp";

// Read-only fee summary for the admin Student overview (shown to parents at
// PTM). Same lookup as the parent app's fees route: roll number first, then
// the parent's phone, skipping siblings' admissions. Nothing is written.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const { id } = await params;
    if (!erpConfigured()) return Response.json({ available: false, accounts: [] });
    const student = await prisma.student.findUnique({
      where: { id },
      select: { enrollmentNo: true, parent: { select: { phone: true, students: { select: { id: true, enrollmentNo: true } } } } },
    });
    if (!student) return Response.json({ available: true, accounts: [] });
    const phone = String(student.parent.phone ?? "").replace(/\D/g, "").slice(-10);
    const siblingRolls = student.parent.students.filter(s => s.id !== id).map(s => s.enrollmentNo.trim());
    const accounts = await fetchFees(student.enrollmentNo.trim(), phone, siblingRolls);
    return Response.json({ available: true, accounts });
  } catch (e) {
    console.error("[admin-student-fees]", e);
    return Response.json({ available: false, accounts: [], message: "Fees are unavailable right now." }, { status: 502 });
  }
}

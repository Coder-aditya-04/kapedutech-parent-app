import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { erpConfigured, erpDb } from "@/lib/erp";

// The student's photo from the ERP admission (photoUrl, a Firebase Storage
// download link set on the ERP's ID card page), served from here so the ID
// card canvas can draw it. 404 when there is none: the card shows initials.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const { id } = await params;
    const student = await prisma.student.findUnique({ where: { id }, select: { erpAdmissionId: true } });
    if (!student?.erpAdmissionId || !erpConfigured()) return new Response(null, { status: 404 });
    // Never hold up a card download: no photo after 6 s means initials.
    const snap = await Promise.race([
      erpDb().collection("admissions").doc(student.erpAdmissionId).get(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("ERP timeout")), 6000)),
    ]);
    const url = snap.get("photoUrl");
    if (typeof url !== "string" || !url.startsWith("https://firebasestorage.googleapis.com/")) {
      return new Response(null, { status: 404 });
    }
    const img = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const type = img.headers.get("content-type") ?? "";
    if (!img.ok || !type.startsWith("image/")) return new Response(null, { status: 404 });
    return new Response(await img.arrayBuffer(), {
      headers: { "content-type": type, "cache-control": "private, max-age=600" },
    });
  } catch (e) {
    console.error("[student-photo]", e);
    return new Response(null, { status: 404 });
  }
}

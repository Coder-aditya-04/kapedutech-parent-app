import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, sessionFromRequest } from "@/lib/admin-session";
import { writeAudit } from "@/lib/admin-audit";

export async function POST(request: NextRequest) {
  const s = await sessionFromRequest(request);
  if (s) await writeAudit(request, { action: "logout", actorId: s.userId, actorName: s.name, role: s.role });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}

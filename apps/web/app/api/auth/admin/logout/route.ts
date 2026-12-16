import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, readAdminSession } from "@/lib/admin-session";
import { writeAudit } from "@/lib/admin-audit";

export async function POST(request: NextRequest) {
  const session = await readAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
  if (session) await writeAudit(request, { action: "logout", actorName: session.name, role: session.role });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}

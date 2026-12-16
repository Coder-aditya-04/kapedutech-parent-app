import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { ADMIN_COOKIE, readAdminSession } from "@/lib/admin-session";

// GET /api/admin/audit?action=login&q=name&before=<iso>&limit=100
// Owner only: the admin login and activity history.
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const session = await readAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
  if (session?.role !== "owner") {
    return NextResponse.json({ message: "Only the owner login can see login history." }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 100, 1), 500);
  const action = sp.get("action") ?? "";
  const q = (sp.get("q") ?? "").trim();
  const before = sp.get("before");

  const where: Record<string, unknown> = {};
  if (action === "logins") where["action"] = { in: ["login", "login_failed", "login_blocked", "logout"] };
  else if (action === "changes") where["action"] = { notIn: ["login", "login_failed", "login_blocked", "logout"] };
  else if (action) where["action"] = action;
  if (q) where["OR"] = [
    { actorName: { contains: q, mode: "insensitive" } },
    { ip: { contains: q } },
    { target: { contains: q, mode: "insensitive" } },
  ];
  if (before && !Number.isNaN(Date.parse(before))) where["at"] = { lt: new Date(before) };

  try {
    const rows = await prisma.adminAuditLog.findMany({ where, orderBy: { at: "desc" }, take: limit });
    return NextResponse.json({ rows, ready: true });
  } catch (err) {
    console.error("[admin-audit] read failed", err);
    // Most likely the AdminAuditLog table has not been created yet.
    return NextResponse.json({ rows: [], ready: false });
  }
}

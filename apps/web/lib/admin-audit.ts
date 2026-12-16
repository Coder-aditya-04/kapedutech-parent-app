// Admin login / activity history. Writing a row must never break the action
// it records: every error (including the table not existing yet, before the
// Prisma schema is pushed) is swallowed and logged to the server console.
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ADMIN_COOKIE, readAdminSession, type AdminRole } from "@/lib/admin-session";

export function clientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  const first = fwd?.split(",")[0]?.trim();
  return (first || request.headers.get("x-real-ip") || "").slice(0, 64);
}

export function clientAgent(request: NextRequest): string {
  return (request.headers.get("user-agent") ?? "").slice(0, 300);
}

type Entry = {
  action: string;
  actorName?: string;
  role?: AdminRole | "";
  target?: string;
  detail?: Record<string, unknown>;
};

export async function writeAudit(request: NextRequest, entry: Entry): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: {
        action: entry.action,
        actorName: (entry.actorName ?? "").slice(0, 40),
        role: entry.role ?? "",
        ip: clientIp(request),
        userAgent: clientAgent(request),
        target: (entry.target ?? "").slice(0, 200),
        ...(entry.detail ? { detail: entry.detail as object } : {}),
      },
    });
  } catch (err) {
    console.error("[admin-audit] could not write", entry.action, err);
  }
}

/**
 * Records an admin action by whoever is signed in on this request (read from
 * the signed session cookie). Server-to-server calls with x-admin-secret and
 * no cookie are recorded as "system".
 */
export async function auditAdmin(
  request: NextRequest,
  action: string,
  target = "",
  detail?: Record<string, unknown>
): Promise<void> {
  const session = await readAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
  await writeAudit(request, {
    action,
    target,
    detail,
    actorName: session?.name ?? "system",
    role: session?.role ?? "",
  });
}

/** Failed sign-ins from this IP in the last `minutes` (0 if the table is missing). */
export async function recentFailedLogins(request: NextRequest, minutes = 15): Promise<number> {
  const ip = clientIp(request);
  if (!ip) return 0;
  try {
    return await prisma.adminAuditLog.count({
      where: { action: "login_failed", ip, at: { gte: new Date(Date.now() - minutes * 60_000) } },
    });
  } catch {
    return 0;
  }
}

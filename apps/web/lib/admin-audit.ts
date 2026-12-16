// Admin login / activity history. Writing a row must never break the action
// it records: every error (including the table not existing yet, before the
// Prisma schema is pushed) is swallowed and logged to the server console.
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { sessionFromRequest, type AdminRole } from "@/lib/admin-session";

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
  actorId?: string;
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
        actorId: entry.actorId ?? "",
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
  const session = await sessionFromRequest(request);
  await writeAudit(request, {
    action,
    target,
    detail,
    actorId: session?.userId ?? "",
    actorName: session?.name ?? "system",
    role: session?.role ?? "",
  });
}

/**
 * Failed sign-ins in the last `minutes`, from this IP and for this username
 * (0 when the table is missing).
 */
export async function recentFailedLogins(
  request: NextRequest,
  username: string,
  minutes = 15
): Promise<{ byIp: number; byUser: number }> {
  const ip = clientIp(request);
  const since = new Date(Date.now() - minutes * 60_000);
  const count = (where: object) =>
    prisma.adminAuditLog.count({ where: { action: "login_failed", at: { gte: since }, ...where } }).catch(() => 0);
  const [byIp, byUser] = await Promise.all([
    ip ? count({ ip }) : Promise.resolve(0),
    username ? count({ target: `user:${username}` }) : Promise.resolve(0),
  ]);
  return { byIp, byUser };
}

// Signed admin session cookie, one login per person.
//
// Cookie value: "v3.<expiresAtMs>.<userId>.<version>.<hex hmac>"
//
// - Staff/owner accounts live in the AdminUser table. <version> is the
//   user's sessionVersion; disabling a user or resetting their password bumps
//   it, which signs them out everywhere.
// - Break-glass owner: username "owner" + the ADMIN_OWNER_PASSWORD env var
//   (userId "owner"). <version> is a fingerprint of that password, so
//   changing it on Vercel and redeploying signs that login out everywhere.
//
// Runs in proxy.ts (Node runtime in Next 16) and in route handlers.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { isViewOnly, normaliseRole, type AdminRole } from "@/lib/admin-roles";

export const ADMIN_COOKIE = "kap_admin";
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const ENV_OWNER_ID = "owner";

export type { AdminRole };
export type AdminSession = { userId: string; role: AdminRole; name: string; username: string; expiresAt: number };

function sessionSecret(): string | null {
  return process.env["ADMIN_SESSION_SECRET"] ?? process.env["ADMIN_SECRET"] ?? null;
}

function hmac(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Trimmed, with one pair of wrapping quotes removed: values pasted into the
// Vercel dashboard often carry a trailing space/newline or quotes.
export function cleanEnvPassword(raw: string | undefined): string | null {
  let v = (raw ?? "").trim();
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) {
    v = v.slice(1, -1).trim();
  }
  return v || null;
}

export function envOwnerPassword(): string | null {
  return cleanEnvPassword(process.env["ADMIN_OWNER_PASSWORD"]);
}

function envOwnerVersion(secret: string): string | null {
  const pw = envOwnerPassword();
  return pw ? hmac(secret, `pw|${pw}`).slice(0, 16) : null;
}

export function adminLoginConfigured(): boolean {
  return !!sessionSecret();
}

export function createAdminSession(userId: string, version: string | number): { value: string; expires: Date } | null {
  const secret = sessionSecret();
  if (!secret || !/^[A-Za-z0-9_-]+$/.test(userId)) return null;
  const ver = userId === ENV_OWNER_ID ? envOwnerVersion(secret) : String(version);
  if (!ver) return null;
  const exp = String(Date.now() + ADMIN_SESSION_TTL_MS);
  return {
    value: `v3.${exp}.${userId}.${ver}.${hmac(secret, `v3|${exp}|${userId}|${ver}`)}`,
    expires: new Date(Number(exp)),
  };
}

// Short cache so each admin API call does not hit the database for the user.
// A disabled user or reset password takes effect within CACHE_MS everywhere
// (immediately on the instance that made the change).
const CACHE_MS = 30_000;
type CachedUser = { name: string; username: string; role: AdminRole; active: boolean; sessionVersion: number };
const userCache = new Map<string, { at: number; user: CachedUser | null }>();

export function forgetCachedAdminUser(userId: string) {
  userCache.delete(userId);
}

async function loadUser(userId: string): Promise<CachedUser | null> {
  const hit = userCache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.user;
  let user: CachedUser | null = null;
  try {
    const u = await prisma.adminUser.findUnique({
      where: { id: userId },
      select: { name: true, username: true, role: true, active: true, sessionVersion: true },
    });
    if (u) user = { ...u, role: normaliseRole(u.role) };
  } catch (err) {
    console.error("[admin-session] user lookup failed", err);
    return null; // do not cache failures
  }
  userCache.set(userId, { at: Date.now(), user });
  return user;
}

export async function readAdminSession(value: string | undefined | null): Promise<AdminSession | null> {
  const secret = sessionSecret();
  if (!secret || !value) return null;
  const parts = value.split(".");
  if (parts.length !== 5 || parts[0] !== "v3") return null;
  const [, exp, userId, ver, sig] = parts as [string, string, string, string, string];
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return null;
  if (!safeEqual(sig, hmac(secret, `v3|${exp}|${userId}|${ver}`))) return null;

  if (userId === ENV_OWNER_ID) {
    const current = envOwnerVersion(secret);
    if (!current || !safeEqual(ver, current)) return null;
    return { userId, role: "owner", name: "Owner", username: "owner", expiresAt: Number(exp) };
  }

  const user = await loadUser(userId);
  if (!user || !user.active || String(user.sessionVersion) !== ver) return null;
  return { userId, role: user.role, name: user.name, username: user.username, expiresAt: Number(exp) };
}

export async function verifyAdminSession(value: string | undefined | null): Promise<boolean> {
  return (await readAdminSession(value)) !== null;
}

export function sessionFromRequest(request: NextRequest): Promise<AdminSession | null> {
  return readAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
}

/** Owner-only guard for route handlers: the session, or a 403 response. */
export async function requireOwner(request: NextRequest): Promise<AdminSession | Response> {
  const s = await sessionFromRequest(request);
  if (s?.role !== "owner") return Response.json({ message: "Only an owner login can do this." }, { status: 403 });
  return s;
}

/** Usernames: lowercase letters, digits, dot, dash, underscore; 3-30 chars. */
export function cleanUsername(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}
export function validUsername(u: string): boolean {
  return /^[a-z0-9._-]{3,30}$/.test(u) && u !== ENV_OWNER_ID;
}
export function cleanAdminName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 40) : "";
}

/** Role of the signed-in person; null for a server-to-server call (secret header). */
export async function roleFromRequest(request: NextRequest): Promise<AdminRole | null> {
  return (await sessionFromRequest(request))?.role ?? null;
}

/** Hide ID card / QR values from roles that may not see them (faculty, counsellor). */
export async function hideQrFor<T extends { qrCode?: string }>(request: NextRequest, rows: T[]): Promise<T[]> {
  const role = await roleFromRequest(request);
  if (!role || !isViewOnly(role)) return rows;
  return rows.map(r => ({ ...r, qrCode: "" }));
}

// Signed admin session cookie. Uses Web Crypto so it runs in both the
// middleware (edge) and route handlers (node).
//
// Cookie value: "v2.<expiresAtMs>.<role>.<base64url name>.<hex hmac>"
//
// The HMAC also covers a fingerprint of the password that was used to sign
// in. So when ADMIN_PASSWORD (or ADMIN_OWNER_PASSWORD) is changed on Vercel
// and the app redeploys, every session made with the old password stops
// working at once, and everyone has to sign in again with the new one.
//
// Roles:
//  - "owner": signed in with ADMIN_OWNER_PASSWORD. Can see Login history.
//  - "staff": signed in with the shared ADMIN_PASSWORD.

export const ADMIN_COOKIE = "kap_admin";
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export type AdminRole = "owner" | "staff";
export type AdminSession = { role: AdminRole; name: string; expiresAt: number };

function sessionSecret(): string | null {
  return process.env["ADMIN_SESSION_SECRET"] ?? process.env["ADMIN_SECRET"] ?? null;
}

function passwordFor(role: AdminRole): string | null {
  const v = role === "owner" ? process.env["ADMIN_OWNER_PASSWORD"] : process.env["ADMIN_PASSWORD"];
  return v ? v : null;
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function toB64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(s: string): string | null {
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** Cleans the name typed at sign-in: trimmed, single spaces, at most 40 chars. */
export function cleanAdminName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 40) : "";
}

async function signature(secret: string, exp: string, role: AdminRole, nameB64: string): Promise<string | null> {
  const pw = passwordFor(role);
  if (!pw) return null;
  // The password itself never goes in the cookie, only into the HMAC input.
  return hmac(secret, `v2|${exp}|${role}|${nameB64}|${await hmac(secret, `pw|${pw}`)}`);
}

export async function createAdminSession(
  role: AdminRole,
  name: string
): Promise<{ value: string; expires: Date } | null> {
  const secret = sessionSecret();
  if (!secret) return null;
  const expiresAt = Date.now() + ADMIN_SESSION_TTL_MS;
  const nameB64 = toB64Url(name);
  const sig = await signature(secret, String(expiresAt), role, nameB64);
  if (!sig) return null;
  return { value: `v2.${expiresAt}.${role}.${nameB64}.${sig}`, expires: new Date(expiresAt) };
}

export async function readAdminSession(value: string | undefined | null): Promise<AdminSession | null> {
  const secret = sessionSecret();
  if (!secret || !value) return null;
  const parts = value.split(".");
  if (parts.length !== 5 || parts[0] !== "v2") return null;
  const [, exp, role, nameB64, sig] = parts as [string, string, string, string, string];
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return null;
  if (role !== "owner" && role !== "staff") return null;
  const expected = await signature(secret, exp, role, nameB64);
  if (!expected || !safeEqual(sig, expected)) return null;
  const name = fromB64Url(nameB64);
  if (name === null) return null;
  return { role, name, expiresAt: Number(exp) };
}

export async function verifyAdminSession(value: string | undefined | null): Promise<boolean> {
  return (await readAdminSession(value)) !== null;
}

/** Which role a password unlocks, or null if it matches neither. */
export function roleForPassword(password: string): AdminRole | null {
  const owner = passwordFor("owner");
  if (owner && safeEqual(password, owner)) return "owner";
  const staff = passwordFor("staff");
  if (staff && safeEqual(password, staff)) return "staff";
  return null;
}

/** @deprecated kept for callers that only need a yes/no. */
export function checkAdminPassword(password: string): boolean {
  return roleForPassword(password) !== null;
}

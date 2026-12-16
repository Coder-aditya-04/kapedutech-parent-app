import { NextRequest, NextResponse } from "next/server";
import { normaliseRole, type AdminRole } from "@/lib/admin-roles";
import { prisma } from "@/lib/prisma";
import {
  ADMIN_COOKIE, ENV_OWNER_ID, adminLoginConfigured, cleanUsername, createAdminSession, envOwnerPassword,
} from "@/lib/admin-session";
import { verifyPassword } from "@/lib/admin-password";
import { recentFailedLogins, writeAudit } from "@/lib/admin-audit";
import { timingSafeEqual } from "node:crypto";

const MAX_FAILS_PER_IP = 5; // per 15 minutes
const MAX_FAILS_PER_USER = 10; // per 15 minutes

function sameString(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(request: NextRequest) {
  if (!adminLoginConfigured()) {
    return NextResponse.json({ message: "Admin login is not configured. Set ADMIN_SECRET." }, { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
  const username = cleanUsername(body.username);
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) {
    return NextResponse.json({ message: "Enter your username and password." }, { status: 400 });
  }

  const fails = await recentFailedLogins(request, username);
  if (fails.byIp >= MAX_FAILS_PER_IP || fails.byUser >= MAX_FAILS_PER_USER) {
    await writeAudit(request, { action: "login_blocked", actorName: username, target: `user:${username}` });
    return NextResponse.json(
      { message: "Too many wrong passwords. Try again in 15 minutes." },
      { status: 429 }
    );
  }

  // Small fixed delay slows down password guessing.
  await new Promise(r => setTimeout(r, 300));

  let session: { value: string; expires: Date } | null = null;
  let who: { id: string; name: string; role: AdminRole } | null = null;

  if (username === ENV_OWNER_ID) {
    const ownerPw = envOwnerPassword();
    if (!ownerPw) {
      return NextResponse.json(
        { message: "Owner login is not set up on the server: ADMIN_OWNER_PASSWORD is missing for this deployment." },
        { status: 503 }
      );
    }
    if (sameString(password.trim(), ownerPw)) {
      who = { id: ENV_OWNER_ID, name: "Owner", role: "owner" };
      session = createAdminSession(ENV_OWNER_ID, 0);
    }
  } else {
    const user = await prisma.adminUser.findUnique({ where: { username } }).catch(() => null);
    if (user && user.active && (await verifyPassword(password, user.passwordHash))) {
      who = { id: user.id, name: user.name, role: normaliseRole(user.role) };
      session = createAdminSession(user.id, user.sessionVersion);
      await prisma.adminUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => {});
    }
  }

  if (!who || !session) {
    await writeAudit(request, { action: "login_failed", actorName: username, target: `user:${username}` });
    return NextResponse.json({ message: "Wrong username or password." }, { status: 401 });
  }

  await writeAudit(request, { action: "login", actorId: who.id, actorName: who.name, role: who.role });

  const res = NextResponse.json({ ok: true, role: who.role, name: who.name });
  res.cookies.set(ADMIN_COOKIE, session.value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    expires: session.expires,
  });
  return res;
}

import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, cleanAdminName, createAdminSession, roleForPassword } from "@/lib/admin-session";
import { recentFailedLogins, writeAudit } from "@/lib/admin-audit";

const MAX_FAILS = 5; // per IP per 15 minutes

export async function POST(request: NextRequest) {
  if (!process.env["ADMIN_PASSWORD"] || !(process.env["ADMIN_SESSION_SECRET"] ?? process.env["ADMIN_SECRET"])) {
    return NextResponse.json(
      { message: "Admin login is not configured. Set ADMIN_PASSWORD and ADMIN_SECRET." },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as { password?: string; name?: string };
  const name = cleanAdminName(body.name);
  const password = typeof body.password === "string" ? body.password : "";

  if (name.length < 2) {
    return NextResponse.json({ message: "Please enter your name." }, { status: 400 });
  }

  if ((await recentFailedLogins(request)) >= MAX_FAILS) {
    await writeAudit(request, { action: "login_blocked", actorName: name });
    return NextResponse.json(
      { message: "Too many wrong passwords from this device. Try again in 15 minutes." },
      { status: 429 }
    );
  }

  // Small fixed delay slows down password guessing.
  await new Promise(r => setTimeout(r, 400));
  const role = password ? roleForPassword(password) : null;
  if (!role) {
    await writeAudit(request, { action: "login_failed", actorName: name });
    return NextResponse.json({ message: "Incorrect password. Please try again." }, { status: 401 });
  }

  const session = await createAdminSession(role, name);
  if (!session) return NextResponse.json({ message: "Server not configured" }, { status: 503 });

  await writeAudit(request, { action: "login", actorName: name, role });

  const res = NextResponse.json({ ok: true, role });
  res.cookies.set(ADMIN_COOKIE, session.value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    expires: session.expires,
  });
  return res;
}

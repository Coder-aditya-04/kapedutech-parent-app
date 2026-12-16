import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { cleanAdminName, cleanUsername, requireOwner, validUsername } from "@/lib/admin-session";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/admin-password";
import { auditAdmin } from "@/lib/admin-audit";
import { parseRole } from "@/lib/admin-roles";

const SELECT = { id: true, username: true, name: true, role: true, active: true, createdAt: true, createdBy: true, lastLoginAt: true } as const;

// GET: every admin login. Owner only.
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  try {
    const users = await prisma.adminUser.findMany({ select: SELECT, orderBy: [{ active: "desc" }, { name: "asc" }] });
    return NextResponse.json({ users, ready: true });
  } catch (err) {
    console.error("[admin-users] list failed", err);
    return NextResponse.json({ users: [], ready: false });
  }
}

// POST { name, username, role, password }: add a login. Owner only.
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = cleanAdminName(body["name"]);
  const username = cleanUsername(body["username"]);
  const role = parseRole(body["role"]);
  const password = typeof body["password"] === "string" ? body["password"] : "";

  if (!role) return NextResponse.json({ message: "Pick a role." }, { status: 400 });
  if (name.length < 2) return NextResponse.json({ message: "Enter the person's name." }, { status: 400 });
  if (!validUsername(username)) {
    return NextResponse.json({ message: "Username: 3-30 small letters, numbers, dot, dash or underscore." }, { status: 400 });
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return NextResponse.json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }, { status: 400 });
  }
  if (await prisma.adminUser.findUnique({ where: { username } })) {
    return NextResponse.json({ message: "That username is already taken." }, { status: 409 });
  }

  const user = await prisma.adminUser.create({
    data: { name, username, role, passwordHash: await hashPassword(password), createdBy: owner.name },
    select: SELECT,
  });
  await auditAdmin(request, "user.create", `${name} (@${username})`, { role });
  return NextResponse.json(user, { status: 201 });
}

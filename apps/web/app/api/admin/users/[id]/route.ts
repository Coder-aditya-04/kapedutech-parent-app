import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { cleanAdminName, forgetCachedAdminUser, requireOwner } from "@/lib/admin-session";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/admin-password";
import { auditAdmin } from "@/lib/admin-audit";
import { parseRole } from "@/lib/admin-roles";

// PATCH { name?, role?, active?, password? }. Owner only.
// Disabling, resetting the password or changing the role signs that person
// out everywhere (sessionVersion + 1).
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;

  const { id } = await params;
  const user = await prisma.adminUser.findUnique({ where: { id } });
  if (!user) return NextResponse.json({ message: "Login not found." }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  const changes: string[] = [];
  let signOut = false;

  if (body["name"] !== undefined) {
    const name = cleanAdminName(body["name"]);
    if (name.length < 2) return NextResponse.json({ message: "Enter the person's name." }, { status: 400 });
    if (name !== user.name) { data["name"] = name; changes.push("name"); }
  }
  if (body["role"] !== undefined) {
    const role = parseRole(body["role"]);
    if (!role) return NextResponse.json({ message: "Pick a role." }, { status: 400 });
    if (role !== "owner" && user.id === owner.userId) {
      return NextResponse.json({ message: "You cannot remove your own owner access." }, { status: 400 });
    }
    if (role !== user.role) { data["role"] = role; changes.push(`role → ${role}`); signOut = true; }
  }
  if (body["active"] !== undefined) {
    const active = body["active"] === true;
    if (active !== user.active) {
      if (!active && user.id === owner.userId) {
        return NextResponse.json({ message: "You cannot disable your own login." }, { status: 400 });
      }
      data["active"] = active; changes.push(active ? "enabled" : "disabled"); signOut = signOut || !active;
    }
  }
  if (body["password"] !== undefined) {
    const password = typeof body["password"] === "string" ? body["password"] : "";
    if (password.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }, { status: 400 });
    }
    data["passwordHash"] = await hashPassword(password); changes.push("password reset"); signOut = true;
  }
  if (!changes.length) return NextResponse.json({ message: "Nothing to change." }, { status: 400 });
  if (signOut) data["sessionVersion"] = { increment: 1 };

  const updated = await prisma.adminUser.update({
    where: { id },
    data,
    select: { id: true, username: true, name: true, role: true, active: true, createdAt: true, createdBy: true, lastLoginAt: true },
  });
  forgetCachedAdminUser(id);
  await auditAdmin(request, "user.update", `${updated.name} (@${updated.username})`, { changes });
  return NextResponse.json(updated);
}

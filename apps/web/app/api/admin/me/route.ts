import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, readAdminSession } from "@/lib/admin-session";

// Who is signed in to the admin portal: name typed at sign-in and role.
export async function GET(request: NextRequest) {
  const s = await readAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
  if (!s) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ name: s.name, role: s.role });
}

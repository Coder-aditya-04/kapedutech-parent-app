import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest } from "@/lib/admin-session";

// Who is signed in to the admin portal.
export async function GET(request: NextRequest) {
  const s = await sessionFromRequest(request);
  if (!s) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ id: s.userId, name: s.name, username: s.username, role: s.role });
}

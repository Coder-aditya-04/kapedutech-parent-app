import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, readAdminSession } from "@/lib/admin-session";
import { canCallApi, canOpenPage } from "@/lib/admin-roles";

// Gate for the admin portal and admin API.
//
// Admin API calls are allowed when either:
//  - the browser has a valid signed admin session cookie (set by
//    /api/auth/admin/login), or
//  - a server-to-server caller sends the real x-admin-secret header.
// Only after one of those checks passes do we attach x-admin-secret for the
// route handlers' own requireAdmin() check.
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const secret = process.env["ADMIN_SECRET"];
  const session = await readAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
  const hasSession = session !== null;

  if (pathname.startsWith("/api/admin")) {
    const sentSecret = request.headers.get("x-admin-secret");
    const secretOk = !!secret && sentSecret === secret;
    if (!hasSession && !secretOk) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    if (!secret) return NextResponse.json({ message: "Server not configured" }, { status: 503 });
    // A signed-in person may only call what their role allows (lib/admin-roles.ts).
    // Server-to-server calls with the real secret are not limited.
    if (session && !secretOk && !canCallApi(session.role, pathname, request.method)) {
      return NextResponse.json({ message: "Your login does not have access to this." }, { status: 403 });
    }
    const headers = new Headers(request.headers);
    headers.set("x-admin-secret", secret);
    return NextResponse.next({ request: { headers } });
  }

  // Admin pages: the login page sends a signed-in admin on to the dashboard;
  // every other /admin page needs a session.
  if (pathname === "/admin") {
    return hasSession ? NextResponse.redirect(new URL("/admin/dashboard", request.url)) : NextResponse.next();
  }
  if (!session) {
    return NextResponse.redirect(new URL("/admin", request.url));
  }
  // Each role only opens its own pages (Users / Login history: owner only).
  if (!canOpenPage(session.role, pathname)) {
    return NextResponse.redirect(new URL("/admin/dashboard", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/admin/:path*", "/admin", "/admin/:path+"],
};

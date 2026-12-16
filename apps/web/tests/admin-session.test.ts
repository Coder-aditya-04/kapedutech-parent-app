import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
const count = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: { adminAuditLog: { create: (...a: unknown[]) => create(...a), count: (...a: unknown[]) => count(...a) } },
}));

import { createAdminSession, readAdminSession, roleForPassword, ADMIN_COOKIE } from "@/lib/admin-session";
import { POST as login } from "@/app/api/auth/admin/login/route";
import { req } from "./helpers";

beforeEach(() => {
  process.env["ADMIN_PASSWORD"] = "staff-pass";
  process.env["ADMIN_OWNER_PASSWORD"] = "owner-pass";
  create.mockReset().mockResolvedValue({});
  count.mockReset().mockResolvedValue(0);
});

describe("admin session cookie", () => {
  it("round-trips the name and role", async () => {
    const s = await createAdminSession("staff", "Priya (Counsellor)");
    expect(await readAdminSession(s!.value)).toMatchObject({ role: "staff", name: "Priya (Counsellor)" });
  });

  it("stops working when the staff password is changed", async () => {
    const s = await createAdminSession("staff", "Priya");
    process.env["ADMIN_PASSWORD"] = "new-staff-pass";
    expect(await readAdminSession(s!.value)).toBeNull();
  });

  it("owner sessions survive a staff password change but not an owner one", async () => {
    const s = await createAdminSession("owner", "Aditya");
    process.env["ADMIN_PASSWORD"] = "new-staff-pass";
    expect(await readAdminSession(s!.value)).not.toBeNull();
    process.env["ADMIN_OWNER_PASSWORD"] = "new-owner-pass";
    expect(await readAdminSession(s!.value)).toBeNull();
  });

  it("rejects a cookie whose role or name was edited", async () => {
    const s = (await createAdminSession("staff", "Priya"))!.value.split(".");
    expect(await readAdminSession([s[0], s[1], "owner", s[3], s[4]].join("."))).toBeNull();
    expect(await readAdminSession([s[0], s[1], s[2], "QWRpdHlh", s[4]].join("."))).toBeNull();
  });

  it("rejects the old pre-v2 cookie format", async () => {
    expect(await readAdminSession(`${Date.now() + 100000}.abcdef`)).toBeNull();
  });

  it("maps passwords to roles", () => {
    expect(roleForPassword("owner-pass")).toBe("owner");
    expect(roleForPassword("staff-pass")).toBe("staff");
    expect(roleForPassword("nope")).toBeNull();
  });

  it("has no owner role when ADMIN_OWNER_PASSWORD is not set", () => {
    delete process.env["ADMIN_OWNER_PASSWORD"];
    expect(roleForPassword("")).toBeNull();
    expect(roleForPassword("owner-pass")).toBeNull();
  });
});

const loginReq = (body: object, ip = "1.2.3.4") =>
  req("/api/auth/admin/login", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1`, "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120" },
  });

describe("admin login route", () => {
  it("needs a name", async () => {
    const res = await login(loginReq({ password: "staff-pass" }));
    expect(res.status).toBe(400);
  });

  it("records a good sign-in with name, role, IP and device, and sets the cookie", async () => {
    const res = await login(loginReq({ name: " Priya ", password: "staff-pass" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain(`${ADMIN_COOKIE}=v2.`);
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "login", actorName: "Priya", role: "staff", ip: "1.2.3.4", userAgent: expect.stringContaining("Android") }) });
  });

  it("records a wrong password", async () => {
    const res = await login(loginReq({ name: "Someone", password: "guess" }));
    expect(res.status).toBe(401);
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "login_failed", actorName: "Someone" }) });
  });

  it("blocks an IP after 5 wrong passwords in 15 minutes", async () => {
    count.mockResolvedValue(5);
    const res = await login(loginReq({ name: "Someone", password: "staff-pass" }));
    expect(res.status).toBe(429);
  });

  it("still signs in if the history table is missing", async () => {
    create.mockRejectedValue(new Error("relation does not exist"));
    count.mockRejectedValue(new Error("relation does not exist"));
    const res = await login(loginReq({ name: "Aditya", password: "owner-pass" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ role: "owner" });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const auditCreate = vi.fn();
const auditCount = vi.fn();
const userFind = vi.fn();
const userUpdate = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    adminAuditLog: { create: (...a: unknown[]) => auditCreate(...a), count: (...a: unknown[]) => auditCount(...a) },
    adminUser: { findUnique: (...a: unknown[]) => userFind(...a), update: (...a: unknown[]) => userUpdate(...a) },
  },
}));

import { ADMIN_COOKIE, createAdminSession, forgetCachedAdminUser, readAdminSession, validUsername } from "@/lib/admin-session";
import { hashPassword, verifyPassword } from "@/lib/admin-password";
import { POST as login } from "@/app/api/auth/admin/login/route";
import { req } from "./helpers";

const priya = { id: "u1", name: "Priya", username: "priya", role: "staff", active: true, sessionVersion: 3 };

beforeEach(() => {
  process.env["ADMIN_OWNER_PASSWORD"] = "owner-pass";
  auditCreate.mockReset().mockResolvedValue({});
  auditCount.mockReset().mockResolvedValue(0);
  userFind.mockReset();
  userUpdate.mockReset().mockResolvedValue({});
  forgetCachedAdminUser("u1");
});

describe("passwords", () => {
  it("hashes and checks", async () => {
    const h = await hashPassword("s3cret-pass");
    expect(h).not.toContain("s3cret-pass");
    expect(await verifyPassword("s3cret-pass", h)).toBe(true);
    expect(await verifyPassword("wrong-pass", h)).toBe(false);
  });
});

describe("admin session cookie", () => {
  it("reads a user session from the database", async () => {
    userFind.mockResolvedValue(priya);
    const s = createAdminSession("u1", 3)!;
    expect(await readAdminSession(s.value)).toMatchObject({ userId: "u1", name: "Priya", role: "admin" }); // legacy "staff" logins are admins
  });

  it("stops working when the user is disabled", async () => {
    userFind.mockResolvedValue({ ...priya, active: false });
    expect(await readAdminSession(createAdminSession("u1", 3)!.value)).toBeNull();
  });

  it("stops working after a password reset (sessionVersion bumped)", async () => {
    userFind.mockResolvedValue({ ...priya, sessionVersion: 4 });
    expect(await readAdminSession(createAdminSession("u1", 3)!.value)).toBeNull();
  });

  it("rejects an edited cookie", async () => {
    userFind.mockResolvedValue({ ...priya, role: "owner", id: "u2" });
    const p = createAdminSession("u1", 3)!.value.split(".");
    expect(await readAdminSession([p[0], p[1], "u2", p[3], p[4]].join("."))).toBeNull();
  });

  it("rejects older cookie formats", async () => {
    expect(await readAdminSession(`${Date.now() + 100000}.abcdef`)).toBeNull();
    expect(await readAdminSession(`v2.${Date.now() + 100000}.staff.UHJpeWE.abcdef`)).toBeNull();
  });

  it("env owner login stops working when ADMIN_OWNER_PASSWORD changes", async () => {
    const s = createAdminSession("owner", 0)!;
    expect(await readAdminSession(s.value)).toMatchObject({ role: "owner" });
    process.env["ADMIN_OWNER_PASSWORD"] = "new-owner-pass";
    expect(await readAdminSession(s.value)).toBeNull();
  });

  it("reserves the owner username", () => {
    expect(validUsername("owner")).toBe(false);
    expect(validUsername("priya.cr")).toBe(true);
    expect(validUsername("Pr")).toBe(false);
  });
});

const loginReq = (body: object, ip = "1.2.3.4") =>
  req("/api/auth/admin/login", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1`, "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120" },
  });

describe("admin login route", () => {
  it("signs a user in and records name, IP and device", async () => {
    userFind.mockResolvedValue({ ...priya, passwordHash: await hashPassword("priya-pass") });
    const res = await login(loginReq({ username: " Priya ", password: "priya-pass" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain(`${ADMIN_COOKIE}=v3.`);
    expect(auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "login", actorId: "u1", actorName: "Priya", ip: "1.2.3.4", userAgent: expect.stringContaining("Android") }) });
  });

  it("refuses a disabled user", async () => {
    userFind.mockResolvedValue({ ...priya, active: false, passwordHash: await hashPassword("priya-pass") });
    const res = await login(loginReq({ username: "priya", password: "priya-pass" }));
    expect(res.status).toBe(401);
  });

  it("records a wrong password against the username", async () => {
    userFind.mockResolvedValue({ ...priya, passwordHash: await hashPassword("priya-pass") });
    const res = await login(loginReq({ username: "priya", password: "guess" }));
    expect(res.status).toBe(401);
    expect(auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "login_failed", target: "user:priya" }) });
  });

  it("the old shared password no longer works", async () => {
    process.env["ADMIN_PASSWORD"] = "shared";
    userFind.mockResolvedValue(null);
    const res = await login(loginReq({ username: "anyone", password: "shared" }));
    expect(res.status).toBe(401);
  });

  it("blocks after 5 wrong passwords from one IP", async () => {
    auditCount.mockResolvedValue(5);
    const res = await login(loginReq({ username: "owner", password: "owner-pass" }));
    expect(res.status).toBe(429);
  });

  it("owner can sign in with ADMIN_OWNER_PASSWORD even before the tables exist", async () => {
    auditCreate.mockRejectedValue(new Error("relation does not exist"));
    auditCount.mockRejectedValue(new Error("relation does not exist"));
    const res = await login(loginReq({ username: "owner", password: "owner-pass" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ role: "owner" });
  });

  it("ignores spaces and quotes around ADMIN_OWNER_PASSWORD and the typed password", async () => {
    process.env["ADMIN_OWNER_PASSWORD"] = ' "owner-pass"\n';
    const res = await login(loginReq({ username: "Owner", password: "owner-pass " }));
    expect(res.status).toBe(200);
  });

  it("says clearly when ADMIN_OWNER_PASSWORD is missing", async () => {
    delete process.env["ADMIN_OWNER_PASSWORD"];
    const res = await login(loginReq({ username: "owner", password: "anything" }));
    expect(res.status).toBe(503);
    expect((await res.json()).message).toContain("ADMIN_OWNER_PASSWORD");
  });
});

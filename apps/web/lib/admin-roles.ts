// Who can open which admin page and call which admin API.
//
// Checked on the server in proxy.ts for every /admin page and /api/admin
// call, so hiding a button in the UI is never the only protection.
//
//   owner       everything, incl. Users and Login history
//   admin       everything except Users / Login history
//   operations  students, batches, attendance, ID cards / QR, result maker
//   faculty     PTM data only, read-only: batches, student profiles,
//   counsellor  attendance and results. No edits, no ID cards / QR.
//
// "staff" is the role every login had before roles existed; it means admin.
// Pure module (no DB): safe to import from client components too.

export const ADMIN_ROLES = ["owner", "admin", "operations", "faculty", "counsellor"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ROLE_LABEL: Record<AdminRole, string> = {
  owner: "Owner",
  admin: "Admin",
  operations: "Operations",
  faculty: "Faculty",
  counsellor: "Counsellor",
};

export const ROLE_HINT: Record<AdminRole, string> = {
  owner: "Full access, incl. users and login history",
  admin: "Everything except users and login history",
  operations: "Students, batches, attendance, ID cards / QR, result maker",
  faculty: "PTM view only: batches, student profiles, attendance, results",
  counsellor: "PTM view only: batches, student profiles, attendance, results",
};

/** Any stored value -> a known role. Unknown / legacy "staff" -> admin. */
export function normaliseRole(raw: unknown): AdminRole {
  return typeof raw === "string" && (ADMIN_ROLES as readonly string[]).includes(raw) ? (raw as AdminRole) : "admin";
}

/** Value from a form: a known role, or null when it is not one. */
export function parseRole(raw: unknown): AdminRole | null {
  return typeof raw === "string" && (ADMIN_ROLES as readonly string[]).includes(raw) ? (raw as AdminRole) : null;
}

const ALL: readonly AdminRole[] = ADMIN_ROLES;
const OPS: readonly AdminRole[] = ["owner", "admin", "operations"];
const ADM: readonly AdminRole[] = ["owner", "admin"];
const OWN: readonly AdminRole[] = ["owner"];
const NONE: readonly AdminRole[] = [];

/** Read-only roles: they may only look. */
export function isViewOnly(role: AdminRole): boolean {
  return role === "faculty" || role === "counsellor";
}
export function canManageResults(role: AdminRole): boolean {
  return OPS.includes(role);
}
export function canSeeIdCards(role: AdminRole): boolean {
  return OPS.includes(role);
}
export function canEditStudents(role: AdminRole): boolean {
  return OPS.includes(role);
}

type Rule = { prefix: string; read: readonly AdminRole[]; write: readonly AdminRole[]; del?: readonly AdminRole[] };

// Longest matching prefix wins. Anything not listed is admin/owner only.
const API_RULES: Rule[] = [
  { prefix: "/api/admin/me", read: ALL, write: NONE },
  { prefix: "/api/admin/users", read: OWN, write: OWN },
  { prefix: "/api/admin/audit", read: OWN, write: OWN },
  { prefix: "/api/admin/stats", read: ALL, write: NONE },
  { prefix: "/api/admin/erp-sync", read: OPS, write: ADM },
  { prefix: "/api/admin/batches/erp-names", read: ADM, write: ADM },
  { prefix: "/api/admin/batches", read: ALL, write: OPS, del: ADM },
  { prefix: "/api/admin/students/duplicates", read: ADM, write: ADM },
  { prefix: "/api/admin/students/bulk-delete", read: ADM, write: ADM },
  { prefix: "/api/admin/students/import", read: OPS, write: OPS },
  { prefix: "/api/admin/students", read: ALL, write: OPS, del: ADM },
  { prefix: "/api/admin/attendance", read: ALL, write: OPS },
  { prefix: "/api/admin/notifications", read: OPS, write: OPS },
  { prefix: "/api/admin/results/maker", read: OPS, write: OPS },
  { prefix: "/api/admin/results", read: ALL, write: OPS },
];

const PAGE_RULES: Rule[] = [
  { prefix: "/admin/users", read: OWN, write: OWN },
  { prefix: "/admin/activity", read: OWN, write: OWN },
  { prefix: "/admin/settings", read: ADM, write: ADM },
  { prefix: "/admin/students/duplicates", read: ADM, write: ADM },
  { prefix: "/admin/qr-codes", read: OPS, write: OPS },
  { prefix: "/admin/results/maker", read: OPS, write: OPS },
  { prefix: "/admin/dashboard", read: ALL, write: ALL },
  { prefix: "/admin/students", read: ALL, write: ALL },
  { prefix: "/admin/attendance", read: ALL, write: ALL },
  { prefix: "/admin/batches", read: ALL, write: ALL },
  { prefix: "/admin/results", read: ALL, write: ALL },
  { prefix: "/admin/analytics", read: ALL, write: ALL },
];

function match(rules: Rule[], path: string): Rule | null {
  let best: Rule | null = null;
  for (const r of rules) {
    if ((path === r.prefix || path.startsWith(r.prefix + "/")) && (!best || r.prefix.length > best.prefix.length)) best = r;
  }
  return best;
}

/** May this role call this admin API with this method? */
export function canCallApi(role: AdminRole, path: string, method: string): boolean {
  const rule = match(API_RULES, path);
  const m = method.toUpperCase();
  if (!rule) return ADM.includes(role);
  if (m === "GET" || m === "HEAD") return rule.read.includes(role);
  if (m === "DELETE" && rule.del) return rule.del.includes(role);
  return rule.write.includes(role);
}

/** May this role open this admin page? */
export function canOpenPage(role: AdminRole, path: string): boolean {
  const rule = match(PAGE_RULES, path);
  return rule ? rule.read.includes(role) : ADM.includes(role);
}

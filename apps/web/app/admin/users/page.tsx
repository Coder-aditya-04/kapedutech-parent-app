"use client";
import { useCallback, useEffect, useState } from "react";
import { useAdminMe } from "@/lib/useAdminMe";
import { ADMIN_ROLES, ROLE_HINT, ROLE_LABEL, normaliseRole } from "@/lib/admin-roles";

// Owner-only page (proxy.ts + the API both check): one login per person.

type User = {
  id: string; username: string; name: string; role: string; active: boolean;
  createdAt: string; createdBy: string; lastLoginAt: string | null;
};

const inp: React.CSSProperties = {
  width: "100%", padding: "9px 12px", border: "1px solid var(--admin-card-border)", borderRadius: 8, fontSize: 13,
  boxSizing: "border-box", outline: "none", color: "var(--admin-text)", background: "var(--admin-input-bg)",
};
const btn = (primary = false, danger = false): React.CSSProperties => ({
  padding: "7px 14px", borderRadius: 100, fontSize: 12, fontWeight: 600, cursor: "pointer",
  border: primary ? "none" : `1px solid ${danger ? "#FCA5A5" : "var(--admin-card-border)"}`,
  background: primary ? "var(--admin-accent)" : danger ? "#FFF5F5" : "var(--admin-input-bg)",
  color: primary ? "#fff" : danger ? "#DC2626" : "var(--admin-text)",
});

function when(iso: string | null) {
  if (!iso) return "Never";
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });
}

export default function UsersPage() {
  const me = useAdminMe();
  const [users, setUsers] = useState<User[]>([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [form, setForm] = useState({ name: "", username: "", role: "faculty", password: "" });
  const [saving, setSaving] = useState(false);
  const [resetFor, setResetFor] = useState<User | null>(null);
  const [newPw, setNewPw] = useState("");

  const say = (msg: string, ok: boolean) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 3500); };

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/users");
      const data = (res.ok ? await res.json() : { users: [], ready: true }) as { users: User[]; ready: boolean };
      setUsers(data.users); setReady(data.ready);
    } catch {}
    setLoading(false);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function create(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const d = (await res.json().catch(() => ({}))) as { message?: string };
    setSaving(false);
    if (res.ok) { say(`Login for ${form.name} added`, true); setForm({ name: "", username: "", role: "faculty", password: "" }); void load(); }
    else say(d.message ?? "Could not add the login", false);
  }

  async function patch(u: User, body: Record<string, unknown>, okMsg: string) {
    const res = await fetch(`/api/admin/users/${u.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = (await res.json().catch(() => ({}))) as { message?: string };
    if (res.ok) { say(okMsg, true); void load(); return true; }
    say(d.message ?? "Could not save", false);
    return false;
  }

  const th: React.CSSProperties = { textAlign: "left", padding: "10px 12px", fontSize: 11, fontWeight: 700, color: "var(--admin-text-faint)", textTransform: "uppercase", letterSpacing: 0.6, borderBottom: "1px solid var(--admin-card-border)" };
  const td: React.CSSProperties = { padding: "10px 12px", fontSize: 13, color: "var(--admin-text)", borderBottom: "1px solid var(--admin-card-border)", verticalAlign: "middle" };

  return (
    <div className="admin-page">
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 26, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>Users</h1>
        <p style={{ color: "var(--admin-text-muted)", marginTop: 4, fontSize: 13 }}>
          Give each person their own login. Disable a login when someone leaves: they are signed out within a minute. Staff logins cannot download student lists or see Users and Login history.
        </p>
      </div>

      {!ready && (
        <div style={{ padding: 14, borderRadius: 10, background: "#FFF7ED", border: "1px solid #FED7AA", color: "#9A3412", fontSize: 13, marginBottom: 16 }}>
          The logins table is not set up on the database yet. Logins can be added once the database update is done.
        </div>
      )}

      <form onSubmit={create} style={{ background: "var(--admin-card-bg)", border: "1px solid var(--admin-card-border)", borderRadius: 12, padding: 16, marginBottom: 20, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, alignItems: "end" }}>
        <label style={{ fontSize: 12, color: "var(--admin-text-muted)", fontWeight: 600 }}>Name
          <input style={inp} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Priya Patil" required maxLength={40} />
        </label>
        <label style={{ fontSize: 12, color: "var(--admin-text-muted)", fontWeight: 600 }}>Username
          <input style={inp} value={form.username} onChange={e => setForm(f => ({ ...f, username: e.target.value.toLowerCase() }))} placeholder="priya.cr" required maxLength={30} autoCapitalize="none" />
        </label>
        <label style={{ fontSize: 12, color: "var(--admin-text-muted)", fontWeight: 600 }}>Role
          <select style={inp} value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
            {ADMIN_ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <span style={{ display: "block", fontWeight: 400, fontSize: 11, marginTop: 4, color: "var(--admin-text-faint)" }}>{ROLE_HINT[normaliseRole(form.role)]}</span>
        </label>
        <label style={{ fontSize: 12, color: "var(--admin-text-muted)", fontWeight: 600 }}>Password (min 8)
          <input style={inp} type="text" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} required minLength={8} autoComplete="new-password" />
        </label>
        <button type="submit" disabled={saving || !ready} style={{ ...btn(true), padding: "10px 16px" }}>{saving ? "Adding…" : "Add login"}</button>
      </form>

      <div style={{ background: "var(--admin-card-bg)", border: "1px solid var(--admin-card-border)", borderRadius: 12, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
          <thead><tr><th style={th}>Name</th><th style={th}>Username</th><th style={th}>Role</th><th style={th}>Last sign-in</th><th style={th}>Status</th><th style={th}></th></tr></thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id} style={{ opacity: u.active ? 1 : 0.55 }}>
                <td style={{ ...td, fontWeight: 600 }}>{u.name}</td>
                <td style={{ ...td, fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{u.username}</td>
                <td style={td}>
                  <select value={normaliseRole(u.role)} disabled={u.id === me?.id}
                    title={ROLE_HINT[normaliseRole(u.role)]}
                    onChange={e => void patch(u, { role: e.target.value }, `${u.name} is now ${ROLE_LABEL[normaliseRole(e.target.value)]}`)}
                    style={{ ...inp, width: "auto", padding: "5px 8px" }}>
                    {ADMIN_ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                </td>
                <td style={{ ...td, color: "var(--admin-text-muted)" }}>{when(u.lastLoginAt)}</td>
                <td style={{ ...td, color: u.active ? "#059669" : "#DC2626", fontWeight: 600 }}>{u.active ? "Active" : "Disabled"}</td>
                <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                  <button style={btn()} onClick={() => { setResetFor(u); setNewPw(""); }}>Reset password</button>{" "}
                  {u.id !== me?.id && (
                    u.active
                      ? <button style={btn(false, true)} onClick={() => void patch(u, { active: false }, `${u.name} disabled and signed out`)}>Disable</button>
                      : <button style={btn()} onClick={() => void patch(u, { active: true }, `${u.name} enabled`)}>Enable</button>
                  )}
                </td>
              </tr>
            ))}
            {!loading && users.length === 0 && (
              <tr><td colSpan={6} style={{ ...td, textAlign: "center", padding: 40, color: "var(--admin-text-faint)" }}>No logins yet. Add one above.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {resetFor && (
        <div onClick={() => setResetFor(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}>
          <form onClick={e => e.stopPropagation()} onSubmit={async e => { e.preventDefault(); if (await patch(resetFor, { password: newPw }, `Password reset for ${resetFor.name}`)) setResetFor(null); }}
            style={{ background: "var(--admin-card-bg)", borderRadius: 14, padding: 20, width: 340, border: "1px solid var(--admin-card-border)" }}>
            <div style={{ fontWeight: 700, color: "var(--admin-text)", marginBottom: 4 }}>New password for {resetFor.name}</div>
            <div style={{ fontSize: 12, color: "var(--admin-text-muted)", marginBottom: 12 }}>They will be signed out and must use the new password.</div>
            <input style={inp} type="text" value={newPw} onChange={e => setNewPw(e.target.value)} minLength={8} required autoFocus autoComplete="new-password" />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
              <button type="button" style={btn()} onClick={() => setResetFor(null)}>Cancel</button>
              <button type="submit" style={btn(true)}>Save</button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", padding: "10px 18px", borderRadius: 100, background: toast.ok ? "#059669" : "#DC2626", color: "#fff", fontSize: 13, fontWeight: 600, zIndex: 60 }}>{toast.msg}</div>
      )}
    </div>
  );
}

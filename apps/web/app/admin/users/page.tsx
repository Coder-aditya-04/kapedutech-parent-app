"use client";
import { useCallback, useEffect, useState } from "react";
import { useAdminMe } from "@/lib/useAdminMe";
import { ADMIN_ROLES, ROLE_HINT, ROLE_LABEL, normaliseRole } from "@/lib/admin-roles";
import { Icon, CountUp } from "../ui";
import { PageHead, Tile, Toast, Sheet } from "../kit";
import "../batches/batches.css";
import "../students/students.css";
import "../pages.css";

// Owner-only page (proxy.ts + the API both check): one login per person.

type User = {
  id: string; username: string; name: string; role: string; active: boolean;
  createdAt: string; createdBy: string; lastLoginAt: string | null;
};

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

  const active = users.filter(u => u.active).length;
  const owners = users.filter(u => u.role === "owner" && u.active).length;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const inToday = users.filter(u => u.lastLoginAt && new Date(u.lastLoginAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === today).length;
  const initials = (n: string) => n.replace(/[^\p{L}\s]/gu, "").trim().split(/\s+/).slice(0, 2).map(w => w[0] ?? "").join("").toUpperCase();

  return (
    <div className="admin-page">
      <Toast toast={toast} />
      <PageHead crumb="Users" title="Users"
        sub="One login per person. Disable a login when someone leaves: they are signed out within a minute." />

      {!ready && <div className="pg-note"><Icon name="alert" size={16} /> The logins table is not set up on the database yet. Logins can be added once the database update is done.</div>}

      <div className="kit-grid4" style={{ marginTop: 14 }}>
        <Tile tone="blue" icon="users" label="Active logins" value={loading ? "—" : <CountUp value={active} />} sub="One per person" />
        <Tile tone="lilac" icon="lock" label="Owners" value={loading ? "—" : <CountUp value={owners} />} sub="Full access" delay={0.05} />
        <Tile tone="sage" icon="clock" label="Signed in today" value={loading ? "—" : <CountUp value={inToday} />} sub="People" delay={0.1} />
        <Tile tone={users.length - active ? "coral" : "butter"} icon="lock" label="Disabled" value={loading ? "—" : <CountUp value={users.length - active} />} sub="Can't sign in" delay={0.15} />
      </div>

      <section className="kap-card pg-card kap-rise">
        <div className="pg-card-head"><div><h2 className="kap-h">Add a login</h2><p className="kap-sub">Give the username and password to the person. They can be changed later.</p></div></div>
        <form onSubmit={create} className="us-form">
          <label className="kit-field"><span>Name</span><input className="kit-input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Priya Patil" required maxLength={40} /></label>
          <label className="kit-field"><span>Username</span><input className="kit-input" value={form.username} onChange={e => setForm(f => ({ ...f, username: e.target.value.toLowerCase() }))} placeholder="priya.cr" required maxLength={30} autoCapitalize="none" /></label>
          <label className="kit-field"><span>Role</span>
            <select className="kit-input" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
              {ADMIN_ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
            <small style={{ color: "var(--admin-text-faint)", fontSize: 11 }}>{ROLE_HINT[normaliseRole(form.role)]}</small>
          </label>
          <label className="kit-field"><span>Password (min 8)</span><input className="kit-input" type="text" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} required minLength={8} autoComplete="new-password" /></label>
          <button type="submit" className="kap-btn kap-btn-ink" disabled={saving || !ready}><Icon name="user" size={14} /> {saving ? "Adding…" : "Add login"}</button>
        </form>
      </section>

      <section className="kap-card pg-card st-card kap-rise" style={{ animationDelay: ".05s" }}>
        <table className="kit-table">
          <thead><tr><th>Person</th><th>Role</th><th>Last sign-in</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id} className={u.active ? undefined : "us-off"}>
                <td>
                  <div className="dp-who">
                    <span className={`bt-mono st-av tone-${u.role === "owner" ? "lilac" : "blue"}`}>{initials(u.name)}</span>
                    <span><span className="rs-name" style={{ display: "block" }}>{u.name}</span><span className="pg-mono">{u.username}</span></span>
                  </div>
                </td>
                <td>
                  <select className="kit-input us-role" value={normaliseRole(u.role)} disabled={u.id === me?.id} aria-label={`Role of ${u.name}`} title={ROLE_HINT[normaliseRole(u.role)]}
                    onChange={e => void patch(u, { role: e.target.value }, `${u.name} is now ${ROLE_LABEL[normaliseRole(e.target.value)]}`)}>
                    {ADMIN_ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                </td>
                <td className="pg-muted">{when(u.lastLoginAt)}</td>
                <td><span className={`pg-badge ${u.active ? "ok" : "late"}`}>{u.active ? "Active" : "Disabled"}</span></td>
                <td>
                  <div className="pg-acts">
                    <button type="button" className="kap-btn kap-btn-line pg-small" onClick={() => { setResetFor(u); setNewPw(""); }}><Icon name="lock" size={13} /> Reset password</button>
                    {u.id !== me?.id && (u.active
                      ? <button type="button" className="kap-btn pg-small" style={{ background: "var(--kap-latebg)", color: "var(--kap-late)" }} onClick={() => void patch(u, { active: false }, `${u.name} disabled and signed out`)}>Disable</button>
                      : <button type="button" className="kap-btn kap-btn-line pg-small" onClick={() => void patch(u, { active: true }, `${u.name} enabled`)}>Enable</button>)}
                  </div>
                </td>
              </tr>
            ))}
            {loading && <tr><td colSpan={5}><div className="rs-skel" style={{ height: 120 }} /></td></tr>}
            {!loading && users.length === 0 && <tr><td colSpan={5} style={{ textAlign: "center", padding: 40, color: "var(--admin-text-faint)" }}>No logins yet. Add one above.</td></tr>}
          </tbody>
        </table>
      </section>

      {resetFor && (
        <Sheet title={`New password for ${resetFor.name}`} sub="They will be signed out and must use the new password." onClose={() => setResetFor(null)} width={440}>
          <form onSubmit={async e => { e.preventDefault(); if (await patch(resetFor, { password: newPw }, `Password reset for ${resetFor.name}`)) setResetFor(null); }}>
            <label className="kit-field"><span>New password (min 8)</span><input className="kit-input" type="text" value={newPw} onChange={e => setNewPw(e.target.value)} minLength={8} required autoFocus autoComplete="new-password" /></label>
            <div className="st-form-foot">
              <button type="button" className="kap-btn kap-btn-line" onClick={() => setResetFor(null)}>Cancel</button>
              <button type="submit" className="kap-btn kap-btn-ink">Save password</button>
            </div>
          </form>
        </Sheet>
      )}
    </div>
  );
}

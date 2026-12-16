"use client";
import { useCallback, useEffect, useState } from "react";

// Owner-only page (middleware.ts sends staff logins away, and the API checks
// the role too): every admin sign-in, failed sign-in, sign-out and change.

type Row = {
  id: string; at: string; action: string; actorName: string; role: string;
  ip: string; userAgent: string; target: string; detail: Record<string, unknown> | null;
};

const FILTERS = [
  { key: "", label: "Everything" },
  { key: "logins", label: "Sign-ins" },
  { key: "login_failed", label: "Wrong password" },
  { key: "changes", label: "Changes" },
] as const;

const ACTION_LABEL: Record<string, string> = {
  login: "Signed in",
  login_failed: "Wrong password",
  login_blocked: "Blocked (too many wrong passwords)",
  logout: "Signed out",
  "student.view": "Opened student profile",
  "student.create": "Added student",
  "student.update": "Edited student",
  "student.delete": "Deleted student",
  "student.bulk_delete": "Deleted many students",
  "student.import": "Imported students (CSV)",
  "batch.create": "Created batch",
  "batch.delete": "Deleted batch",
  "batch.erp_name_link": "Linked ERP batch name",
  "batch.erp_name_unlink": "Unlinked ERP batch name",
  "results.upload": "Uploaded test results",
  "results.delete_entry": "Deleted a result",
  "results.delete_test": "Deleted a whole test",
  "erp.sync_run": "Ran ERP sync",
  "notify.absent_alert": "Sent absent alerts to parents",
  "user.create": "Added a login",
  "user.update": "Changed a login",
};

function tone(action: string): string {
  if (action === "login_failed" || action === "login_blocked" || action.endsWith("delete")) return "#C0492C";
  if (action === "login" || action === "logout") return "#4A73C9";
  return "var(--admin-text)";
}

function device(ua: string): string {
  if (!ua) return "—";
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone/iPad" : /Windows/i.test(ua) ? "Windows"
    : /Mac OS X/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Other";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${br} on ${os}`;
}

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true,
  });
}

function detailText(r: Row): string {
  const d = r.detail ?? {};
  const bits: string[] = [];
  if (r.target && !(r.action.startsWith("student.") && typeof d["name"] === "string")) bits.push(r.target.replace(/^user:/, "username @"));
  if (Array.isArray(d["changes"])) bits.push((d["changes"] as string[]).join(", "));
  if (typeof d["name"] === "string") bits.push(`${d["name"]}${d["enrollmentNo"] ? ` (${d["enrollmentNo"]})` : ""}`);
  if (typeof d["count"] === "number") bits.push(`${d["count"]} rows`);
  if (typeof d["rows"] === "number") bits.push(`${d["rows"]} rows`);
  if (typeof d["created"] === "number") bits.push(`${d["created"]} added, ${d["skipped"] ?? 0} skipped`);
  return bits.join(" · ");
}

export default function ActivityPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<string>("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(true);
  const [more, setMore] = useState(false);

  const load = useCallback(async (before?: string) => {
    setLoading(true);
    const sp = new URLSearchParams({ limit: "100" });
    if (filter) sp.set("action", filter);
    if (q.trim()) sp.set("q", q.trim());
    if (before) sp.set("before", before);
    try {
      const res = await fetch(`/api/admin/audit?${sp}`);
      const data = (res.ok ? await res.json() : { rows: [], ready: true }) as { rows: Row[]; ready: boolean };
      setReady(data.ready);
      setRows(prev => (before ? [...prev, ...data.rows] : data.rows));
      setMore(data.rows.length === 100);
    } catch {}
    setLoading(false);
  }, [filter, q]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 250);
    return () => clearTimeout(t);
  }, [load]);

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const todays = rows.filter(r => new Date(r.at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === today);
  const failedToday = todays.filter(r => r.action === "login_failed" || r.action === "login_blocked").length;
  const peopleToday = new Set(todays.filter(r => r.action === "login").map(r => r.actorName.toLowerCase())).size;

  const chip = (active: boolean): React.CSSProperties => ({
    padding: "6px 14px", borderRadius: 100, border: "1px solid",
    borderColor: active ? "var(--admin-accent)" : "var(--admin-card-border)",
    background: active ? "var(--admin-accent)" : "var(--admin-input-bg)",
    color: active ? "#fff" : "var(--admin-text-muted)", fontSize: 12, fontWeight: 600, cursor: "pointer",
  });
  const th: React.CSSProperties = { textAlign: "left", padding: "10px 12px", fontSize: 11, fontWeight: 700, color: "var(--admin-text-faint)", textTransform: "uppercase", letterSpacing: 0.6, borderBottom: "1px solid var(--admin-card-border)" };
  const td: React.CSSProperties = { padding: "10px 12px", fontSize: 13, color: "var(--admin-text)", borderBottom: "1px solid var(--admin-card-border)", verticalAlign: "top" };

  return (
    <div className="admin-page">
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 26, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>Login history</h1>
        <p style={{ color: "var(--admin-text-muted)", marginTop: 4, fontSize: 13 }}>
          Who signed in to the admin portal, from which device, and what they changed. Only owner logins see this page.
        </p>
      </div>

      {!ready && (
        <div style={{ padding: 14, borderRadius: 10, background: "#FFF7ED", border: "1px solid #FED7AA", color: "#9A3412", fontSize: 13, marginBottom: 16 }}>
          The history table is not set up on the database yet, so nothing is being recorded. It starts once the database update is done.
        </div>
      )}

      <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <div style={{ padding: "12px 16px", borderRadius: 12, background: "var(--admin-card-bg)", border: "1px solid var(--admin-card-border)", minWidth: 150 }}>
          <div style={{ fontSize: 11, color: "var(--admin-text-faint)", fontWeight: 600 }}>People signed in today</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: "var(--admin-text)" }}>{peopleToday}</div>
        </div>
        <div style={{ padding: "12px 16px", borderRadius: 12, background: "var(--admin-card-bg)", border: "1px solid var(--admin-card-border)", minWidth: 150 }}>
          <div style={{ fontSize: 11, color: "var(--admin-text-faint)", fontWeight: 600 }}>Wrong passwords today</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: failedToday ? "#C0492C" : "var(--admin-text)" }}>{failedToday}</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        {FILTERS.map(f => (
          <button key={f.key} onClick={() => setFilter(f.key)} style={chip(filter === f.key)}>{f.label}</button>
        ))}
        <input
          placeholder="Search name, IP or student…"
          value={q}
          onChange={e => setQ(e.target.value)}
          style={{ marginLeft: "auto", minWidth: 240, padding: "8px 12px", border: "1px solid var(--admin-card-border)", borderRadius: 8, fontSize: 13, color: "var(--admin-text)", background: "var(--admin-input-bg)", outline: "none" }}
        />
      </div>

      <div style={{ background: "var(--admin-card-bg)", border: "1px solid var(--admin-card-border)", borderRadius: 12, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
          <thead>
            <tr><th style={th}>When</th><th style={th}>Who</th><th style={th}>What</th><th style={th}>Details</th><th style={th}>Device</th><th style={th}>IP</th></tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <td style={{ ...td, whiteSpace: "nowrap", color: "var(--admin-text-muted)" }}>{when(r.at)}</td>
                <td style={td}>
                  <span style={{ fontWeight: 600 }}>{r.actorName || "—"}</span>
                  {r.role === "owner" && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, color: "var(--admin-accent)" }}>OWNER</span>}
                </td>
                <td style={{ ...td, color: tone(r.action), fontWeight: 600 }}>{ACTION_LABEL[r.action] ?? r.action}</td>
                <td style={{ ...td, color: "var(--admin-text-muted)" }}>{detailText(r)}</td>
                <td style={{ ...td, color: "var(--admin-text-muted)", whiteSpace: "nowrap" }} title={r.userAgent}>{device(r.userAgent)}</td>
                <td style={{ ...td, color: "var(--admin-text-muted)", fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{r.ip || "—"}</td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={6} style={{ ...td, textAlign: "center", padding: 40, color: "var(--admin-text-faint)" }}>Nothing recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div style={{ textAlign: "center", marginTop: 16 }}>
        {loading ? (
          <span style={{ fontSize: 13, color: "var(--admin-text-faint)" }}>Loading…</span>
        ) : more ? (
          <button onClick={() => load(rows[rows.length - 1]?.at)} style={chip(false)}>Show older</button>
        ) : null}
      </div>
    </div>
  );
}

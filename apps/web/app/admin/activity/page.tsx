"use client";
import { useCallback, useEffect, useState } from "react";
import { Icon, CountUp, SegPill } from "../ui";
import { PageHead, Tile, Search } from "../kit";
import "../students/students.css";
import "../pages.css";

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
  "batch.rename": "Renamed batch",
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
  if (action === "login_failed" || action === "login_blocked" || action.endsWith("delete")) return "late";
  if (action === "login" || action === "logout") return "blue";
  return "";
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

  const changesToday = todays.filter(r => !r.action.startsWith("login") && r.action !== "logout" && r.action !== "student.view").length;

  return (
    <div className="admin-page">
      <PageHead crumb="Login history" title="Login history"
        sub="Who signed in, from which device, and what they changed. Only owner logins see this page." />

      {!ready && <div className="pg-note"><Icon name="alert" size={16} /> The history table is not set up on the database yet, so nothing is being recorded.</div>}

      <div className="kit-grid3" style={{ marginTop: 14 }}>
        <Tile tone="blue" icon="users" label="People signed in today" value={<CountUp value={peopleToday} />} sub="From the latest 100 entries" />
        <Tile tone={failedToday ? "coral" : "sage"} icon="lock" label="Wrong passwords today" value={<CountUp value={failedToday} />} sub={failedToday ? "Check who it was below" : "All clear"} delay={0.05} />
        <Tile tone="butter" icon="edit" label="Changes today" value={<CountUp value={changesToday} />} sub="Students, batches, results" delay={0.1} />
      </div>

      <div className="kit-bar">
        <SegPill label="Show" value={filter} onChange={setFilter} options={FILTERS.map(f => ({ value: f.key, label: f.label }))} />
        <span className="grow" />
        <Search value={q} onChange={setQ} placeholder="Name, IP or student" />
      </div>

      <section className="kap-card st-card kap-rise">
        <table className="kit-table">
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th><th className="rs-hide-sm">Device</th><th className="rs-hide-sm">IP</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <td className="pg-muted">{when(r.at)}</td>
                <td><span className="rs-name">{r.actorName || "—"}</span>{r.role === "owner" && <span className="pg-badge ink" style={{ marginLeft: 8, padding: "1px 8px", fontSize: 10.5 }}>Owner</span>}</td>
                <td><span className={`lh-what ${tone(r.action)}`}>{ACTION_LABEL[r.action] ?? r.action}</span></td>
                <td className="lh-detail">{detailText(r)}</td>
                <td className="rs-hide-sm pg-muted" title={r.userAgent}>{device(r.userAgent)}</td>
                <td className="rs-hide-sm pg-mono">{r.ip || "—"}</td>
              </tr>
            ))}
            {loading && rows.length === 0 && <tr><td colSpan={6}><div className="rs-skel" style={{ height: 160 }} /></td></tr>}
            {!loading && rows.length === 0 && <tr><td colSpan={6} style={{ textAlign: "center", padding: 40, color: "var(--admin-text-faint)" }}>Nothing recorded yet.</td></tr>}
          </tbody>
        </table>
        {(more || (loading && rows.length > 0)) && (
          <div className="pg-more">
            <button type="button" className="kap-btn kap-btn-line" disabled={loading} onClick={() => load(rows[rows.length - 1]?.at)}>{loading ? "Loading…" : "Show older"}</button>
          </div>
        )}
      </section>
    </div>
  );
}

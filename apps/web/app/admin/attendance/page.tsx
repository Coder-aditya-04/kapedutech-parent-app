"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { CountUp, SegPill } from "../ui";
import { PageHead, Tile, Search } from "../kit";
import "../results/results.css";

type Student = { id: string; name: string; enrollmentNo: string; batch: string };
type AttendanceRecord = { id: string; studentId: string; date: string; type: "PUNCH_IN" | "PUNCH_OUT"; markedAt: string; student: Student };
type Summary = { student: Student; punchIn: string | null; punchOut: string | null; punchInMs: number | null; punchOutMs: number | null };

const CENTERS = ["All", "College Road", "Nashik Road"];

function duration(inMs: number, outMs: number) {
  const diff = Math.floor((outMs - inMs) / 60000);
  const h = Math.floor(diff / 60), m = diff % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function AttendancePage() {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [batch, setBatch] = useState("All");
  const [batches, setBatches] = useState<string[]>([]);
  const [center, setCenter] = useState("All");
  const [search, setSearch] = useState("");
  const [alertState, setAlertState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [alertMsg, setAlertMsg] = useState("");
  const alertTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [date, setDate] = useState(today);

  // Reload batches whenever center changes — keeps dropdown in sync
  useEffect(() => {
    const cp = center !== "All" ? `?center=${encodeURIComponent(center)}` : "";
    fetch(`/api/admin/batches${cp}`)
      .then(r => r.ok ? r.json() : [])
      .then((data: { name: string }[]) => setBatches(data.map(b => b.name)))
      .catch(() => {});
    setBatch("All");
  }, [center]);


  // The student roster rarely changes — refetch it only when the center filter
  // changes, not on every 30s poll. Polling only needs fresh attendance records.
  const loadStudents = useCallback(async () => {
    try {
      const centerParam = center !== "All" ? center : "";
      const stuUrl = centerParam ? `/api/admin/students?center=${encodeURIComponent(centerParam)}` : "/api/admin/students";
      const res = await fetch(stuUrl);
      if (res.ok) setAllStudents(await res.json());
    } catch {}
  }, [center]);

  const load = useCallback(async () => {
    try {
      const centerParam = center !== "All" ? center : "";
      const batchParam = batch !== "All" ? batch : "";

      let url: string;
      if (date === today) {
        const params = new URLSearchParams();
        if (batchParam) params.set("batch", batchParam);
        if (centerParam) params.set("center", centerParam);
        const qs = params.toString();
        url = batchParam
          ? `/api/admin/attendance/batch${qs ? `?${qs}` : ""}`
          : `/api/admin/attendance/today${qs ? `?${qs}` : ""}`;
      } else {
        const params = new URLSearchParams({ date });
        if (batchParam) params.set("batch", batchParam);
        if (centerParam) params.set("center", centerParam);
        url = `/api/admin/attendance/date?${params.toString()}`;
      }

      const recRes = await fetch(url);
      setRecords(recRes.ok ? await recRes.json() : []);
    } catch {}
    setLoading(false);
  }, [batch, center, date, today]);

  useEffect(() => { setLoading(true); load(); }, [load]);
  useEffect(() => { loadStudents(); }, [loadStudents]);

  async function sendAbsentAlert() {
    if (alertState === "sending") return;
    setAlertState("sending");
    try {
      const params = center !== "All" ? `?center=${encodeURIComponent(center)}` : "";
      const res = await fetch(`/api/admin/notifications/absent-alert${params}`, { method: "POST" });
      const data = await res.json() as { sent?: number; skipped?: number; holiday?: number; message?: string };
      if (res.ok) {
        const parts = [`Sent to ${data.sent ?? 0} parents`, `${data.skipped ?? 0} already present`];
        if ((data.holiday ?? 0) > 0) parts.push(`${data.holiday} skipped (holiday batch)`);
        setAlertMsg(parts.join(" · "));
        setAlertState("done");
      } else {
        setAlertMsg(data.message ?? "Failed to send");
        setAlertState("error");
      }
    } catch {
      setAlertMsg("Network error");
      setAlertState("error");
    }
    if (alertTimer.current) clearTimeout(alertTimer.current);
    alertTimer.current = setTimeout(() => setAlertState("idle"), 6000);
  }

  // Auto-refresh every 30s, but ONLY while the tab is actually visible.
  // A forgotten open tab used to poll all night, keeping the database awake
  // 24/7 and burning compute hours.
  useEffect(() => {
    let id: ReturnType<typeof setInterval> | null = null;

    function startPolling() {
      if (id) return;
      id = setInterval(load, 30000);
    }
    function stopPolling() {
      if (!id) return;
      clearInterval(id);
      id = null;
    }
    function onVisibilityChange() {
      if (document.hidden) {
        stopPolling();
      } else {
        load();
        startPolling();
      }
    }

    if (!document.hidden) startPolling();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { stopPolling(); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [load]);

  const summaryMap = new Map<string, Summary>();
  records.forEach(r => {
    if (!summaryMap.has(r.studentId)) summaryMap.set(r.studentId, { student: r.student, punchIn: null, punchOut: null, punchInMs: null, punchOutMs: null });
    const s = summaryMap.get(r.studentId)!;
    const ms = new Date(r.markedAt).getTime();
    const time = new Date(r.markedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
    if (r.type === "PUNCH_IN") { s.punchIn = time; s.punchInMs = ms; }
    if (r.type === "PUNCH_OUT") { s.punchOut = time; s.punchOutMs = ms; }
  });

  const batchFiltered = batch === "All" ? allStudents : allStudents.filter(s => s.batch === batch);
  batchFiltered.forEach(s => {
    if (!summaryMap.has(s.id)) {
      summaryMap.set(s.id, { student: s, punchIn: null, punchOut: null, punchInMs: null, punchOutMs: null });
    }
  });

  const allSummaries = Array.from(summaryMap.values());
  const summaries = search.trim()
    ? allSummaries.filter(s =>
        s.student.name.toLowerCase().includes(search.toLowerCase()) ||
        s.student.enrollmentNo.toLowerCase().includes(search.toLowerCase())
      )
    : allSummaries;

  const completeCount = allSummaries.filter(s => s.punchIn !== null && s.punchOut !== null).length;
  const partialCount  = allSummaries.filter(s => s.punchIn !== null && s.punchOut === null).length;
  const presentCount  = allSummaries.filter(s => s.punchIn !== null).length;
  const totalCount    = batchFiltered.length;
  const absentCount   = Math.max(0, totalCount - presentCount);

  const displayDate = new Date(date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const isToday = date === today;
  const presentPct = totalCount ? Math.round(presentCount / totalCount * 100) : 0;

  return (
    <div className="admin-page">
      <PageHead crumb="Attendance" title="Attendance" sub={displayDate}
        actions={<>
          <input type="date" className="kit-input" value={date} max={today} onChange={e => setDate(e.target.value)} aria-label="Date" style={{ width: "auto", padding: "8px 12px", borderRadius: 999 }} />
          {isToday && (
            <button type="button" className="kap-btn kap-btn-ink" onClick={sendAbsentAlert} disabled={alertState === "sending" || absentCount === 0}
              title="Send a notification to parents of every absent student"
              style={alertState === "done" ? { background: "var(--kap-ok)", color: "#fff" } : alertState === "error" ? { background: "var(--kap-late)", color: "#fff" } : absentCount === 0 ? { opacity: .5 } : undefined}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
              {alertState === "sending" ? "Sending…" : alertState === "done" ? "Sent" : alertState === "error" ? "Could not send" : `Tell parents of ${absentCount} absent`}
            </button>
          )}
        </>} />
      {(alertState === "done" || alertState === "error") && alertMsg && (
        <p className="kap-sub" style={{ margin: "-12px 0 14px", color: alertState === "done" ? "var(--kap-ok)" : "var(--kap-late)", fontWeight: 600 }}>{alertMsg}</p>
      )}

      <div className="kit-grid4">
        <Tile tone="sage" icon="check" label="Present" value={loading ? "—" : <CountUp value={presentCount} />} sub={`${presentPct}% of ${totalCount}`} />
        <Tile tone="butter" icon="clock" label={isToday ? "Still in class" : "No punch-out"} value={loading ? "—" : <CountUp value={partialCount} />} sub={isToday ? "Punched in, not out yet" : "Forgot to punch out"} delay={0.05} />
        <Tile tone="teal" icon="calendar" label="Full day" value={loading ? "—" : <CountUp value={completeCount} />} sub="Punched in and out" delay={0.1} />
        <Tile tone={absentCount ? "coral" : "blue"} icon="alert" label="Absent" value={loading ? "—" : <CountUp value={absentCount} />} sub={absentCount ? "No punch-in" : "Everyone came 🎉"} delay={0.15} />
      </div>

      <div className="kit-bar">
        <SegPill label="Centre" value={center} onChange={setCenter} options={CENTERS.map(c => ({ value: c, label: c === "All" ? "All centres" : c }))} />
        <select className="kit-input" value={batch} onChange={e => setBatch(e.target.value)} aria-label="Batch" style={{ width: "auto", maxWidth: 220, padding: "9px 14px", borderRadius: 999, fontWeight: 600, fontSize: 13 }}>
          <option value="All">All batches</option>
          {batches.map(b => <option key={b} value={b}>{b}</option>)}
        </select>
        <span className="grow" />
        <Search value={search} onChange={setSearch} placeholder="Find a student" />
      </div>

      <section className="kap-card kap-rise" style={{ padding: "10px 12px" }}>
        <div style={{ overflowX: "auto" }}>
          <table className="kit-table">
            <thead>
              <tr><th>Student</th><th className="rs-hide-sm">Batch</th><th>In</th><th>Out</th><th className="rs-hide-sm">Time in class</th><th>Status</th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6}><div className="rs-skel" style={{ height: 160 }} /></td></tr>
              ) : summaries.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: 36, textAlign: "center", color: "var(--admin-text-faint)" }}>{search ? `No student matches “${search}”` : "Nobody to show for this day"}</td></tr>
              ) : summaries.map(s => {
                const status = s.punchIn && s.punchOut ? "Full day" : s.punchIn ? (isToday ? "In class" : "No punch-out") : "Absent";
                const tag = s.punchIn && s.punchOut ? "kap-tag-ok" : s.punchIn ? "kap-tag-warn" : "kap-tag-late";
                const dur = s.punchInMs && s.punchOutMs ? duration(s.punchInMs, s.punchOutMs) : "—";
                return (
                  <tr key={s.student.id}>
                    <td><div className="rs-name">{s.student.name}</div><div className="rs-roll">{s.student.enrollmentNo}</div></td>
                    <td className="rs-hide-sm" style={{ color: "var(--admin-text-muted)" }}>{s.student.batch || "—"}</td>
                    <td style={{ fontWeight: s.punchIn ? 700 : 400, color: s.punchIn ? "var(--admin-text)" : "var(--admin-text-faint)", fontVariantNumeric: "tabular-nums" }}>{s.punchIn ?? "—"}</td>
                    <td style={{ fontWeight: s.punchOut ? 700 : 400, color: s.punchOut ? "var(--admin-text)" : "var(--admin-text-faint)", fontVariantNumeric: "tabular-nums" }}>{s.punchOut ?? "—"}</td>
                    <td className="rs-hide-sm" style={{ color: "var(--admin-text-muted)" }}>{dur}</td>
                    <td><span className={`kap-tag ${tag}`}>{status}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

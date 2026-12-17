"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "../../ui";
import { PageHead, Toast, Empty } from "../../kit";
import "../../batches/batches.css";
import "../students.css";
import "../../pages.css";

// Students > Duplicates: the same child in KAP Connect twice. Usually an
// older KAP Connect record plus the copy the ERP sync made under the new
// roll number. "Keep this one" merges the pair: attendance and results move
// to the kept record, it takes the ERP link and roll number, the other is
// deleted, and the ERP sync will not make the copy again.

type S = {
  id: string; name: string; enrollmentNo: string; batch: string; center: string;
  erpAdmissionId: string | null; parentPhone: string; attendance: number; results: number;
};
type G = { kind: "same-number" | "older-number"; students: S[]; samePhone: boolean };

const DISMISS_KEY = "admin_dup_not_same";
const pairKey = (g: G) => g.students.map(s => s.id).sort().join("|");

const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map(w => w[0] ?? "").join("").toUpperCase();

export default function DuplicatesPage() {
  const [groups, setGroups] = useState<G[] | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ msg: string; ok: boolean } | null>(null);
  const [notSame, setNotSame] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/students/duplicates");
    setGroups(r.ok ? await r.json() as G[] : []);
  }, []);
  useEffect(() => {
    fetch("/api/admin/students/duplicates")
      .then(r => (r.ok ? r.json() : []))
      .then((g: G[]) => {
        setGroups(g);
        try { setNotSame(new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) ?? "[]") as string[])); } catch {}
      })
      .catch(() => setGroups([]));
  }, []);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(t);
  }, [note]);

  const visible = useMemo(() => (groups ?? []).filter(g => showHidden || !notSame.has(pairKey(g))), [groups, notSame, showHidden]);
  const hidden = (groups ?? []).length - (groups ?? []).filter(g => !notSame.has(pairKey(g))).length;

  async function keep(g: G, keepId: string) {
    const removeIds = g.students.filter(s => s.id !== keepId).map(s => s.id);
    setBusy(pairKey(g)); setNote(null);
    for (const removeId of removeIds) {
      const r = await fetch("/api/admin/students/duplicates", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keepId, removeId }),
      });
      const j = await r.json().catch(() => ({})) as { message?: string; movedAttendance?: number; enrollmentNo?: string };
      if (!r.ok) { setNote({ msg: j.message ?? "Could not merge.", ok: false }); setBusy(""); await load(); return; }
      const kept = g.students.find(s => s.id === keepId);
      setNote({ msg: `Merged ${kept?.name ?? ""}: ${j.movedAttendance ?? 0} attendance record(s) moved, enrollment no ${j.enrollmentNo ?? ""}.`, ok: true });
    }
    setBusy("");
    await load();
  }

  function dismiss(g: G) {
    const next = new Set(notSame); next.add(pairKey(g)); setNotSame(next);
    localStorage.setItem(DISMISS_KEY, JSON.stringify([...next]));
  }

  return (
    <div className="admin-page">
      <Toast toast={note} />
      <PageHead crumb="Students › Duplicates" title="Possible duplicates"
        sub={groups === null ? "Loading…" : `${visible.length} to check${hidden ? ` · ${hidden} marked not the same` : ""}`}
        actions={<>
          {hidden > 0 && <button type="button" className="kap-btn kap-btn-line" onClick={() => setShowHidden(v => !v)}>{showHidden ? "Hide" : "Show"} {hidden} marked not the same</button>}
          <Link href="/admin/students" className="kap-btn kap-btn-line"><Icon name="back" size={14} /> Students</Link>
        </>} />

      <div className="pg-note" style={{ background: "rgba(var(--g-blue), .1)", color: "var(--admin-text)" }}>
        <Icon name="alert" size={16} />
        <span>The same child listed twice. Check the name, phone and batch, then press <b>Keep this one</b> on the record to keep (usually the older one, with the attendance). Its attendance and results stay, the other record&apos;s move across, it takes the ERP roll number, and the copy is deleted. The ERP sync will not bring it back. If they are different children, press <b>Not the same</b>.</span>
      </div>

      {groups === null ? (
        <div className="rs-skel" style={{ height: 220, marginTop: 14 }} />
      ) : visible.length === 0 ? (
        <section className="kap-card pg-card"><Empty icon="check" title="No duplicates found" sub="Every student is listed once." /></section>
      ) : visible.map((g, gi) => {
        const k = pairKey(g);
        return (
          <section key={k} className="kap-card dp-group kap-rise" style={{ animationDelay: `${Math.min(gi, 8) * 0.03}s` }}>
            <div className="dp-top">
              <span className="pg-badge">{g.kind === "same-number" ? "Same roll number" : "Older KAP record + ERP copy"}</span>
              <span className={`pg-badge ${g.samePhone ? "ok" : "warn"}`}>{g.samePhone ? "Same parent phone" : "Different parent phone: check it is the same child"}</span>
              <span style={{ flex: 1 }} />
              <button type="button" className="kap-btn kap-btn-line pg-small" onClick={() => dismiss(g)}>Not the same</button>
            </div>
            <div className="dp-pair" style={{ gridTemplateColumns: `repeat(${g.students.length}, minmax(0, 1fr))` }}>
              {g.students.map(s => (
                <div key={s.id} className="dp-rec">
                  <div className="dp-who">
                    <span className={`bt-mono st-av tone-${s.erpAdmissionId ? "sage" : "blue"}`}>{initials(s.name)}</span>
                    <span><span className="rs-name" style={{ display: "block" }}>{s.name}</span><span className="rs-roll">{s.enrollmentNo} · {s.center}</span></span>
                    <span style={{ flex: 1 }} />
                    <span className={`pg-badge ${s.erpAdmissionId ? "ok" : ""}`}>{s.erpAdmissionId ? "From ERP" : "KAP Connect"}</span>
                  </div>
                  <dl className="dp-facts">
                    <dt>Batch</dt><dd>{s.batch || "None"}</dd>
                    <dt>Parent</dt><dd>{s.parentPhone || "None"}</dd>
                    <dt>Attendance</dt><dd>{s.attendance} days</dd>
                    <dt>Results</dt><dd>{s.results} tests</dd>
                  </dl>
                  <button type="button" className="kap-btn kap-btn-ink" disabled={!!busy} onClick={() => void keep(g, s.id)} style={{ opacity: busy && busy !== k ? .5 : 1 }}>
                    <Icon name="check" size={14} /> {busy === k ? "Merging…" : "Keep this one"}
                  </button>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

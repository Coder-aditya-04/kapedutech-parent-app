"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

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

const card: React.CSSProperties = {
  background: "var(--admin-card-bg)", border: "1px solid var(--admin-card-border)", borderRadius: 16, padding: 18,
};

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
    <div style={{ padding: "28px 28px 60px", maxWidth: 1100, margin: "0 auto" }}>
      <Link href="/admin/students" style={{ fontSize: 13, color: "var(--admin-text-muted)", textDecoration: "none" }}>← Students</Link>
      <h1 style={{ margin: "8px 0 4px", fontSize: 22, fontWeight: 800, color: "var(--admin-text)" }}>Possible duplicates</h1>
      <p style={{ margin: "0 0 18px", fontSize: 13, color: "var(--admin-text-muted)", lineHeight: 1.6, maxWidth: 760 }}>
        The same child listed twice. Check the name, phone and batch, then press <b>Keep this one</b> on the record to keep
        (usually the older one, with the attendance). The other record&apos;s attendance and results move across, the kept record
        takes the ERP roll number, and the copy is deleted. The ERP sync will not bring it back.
        If two cards are different children, press <b>Not the same</b>.
      </p>
      {note && <div style={{ ...card, padding: "10px 14px", marginBottom: 14, fontSize: 13, color: note.ok ? "#059669" : "#DC2626" }}>{note.msg}</div>}
      {groups === null ? <div style={{ color: "var(--admin-text-faint)" }}>Loading…</div> : (
        <>
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 14, fontSize: 13, color: "var(--admin-text-muted)" }}>
            <span>{visible.length} to check</span>
            {hidden > 0 && <button onClick={() => setShowHidden(v => !v)} style={{ border: "none", background: "transparent", color: "#6366F1", cursor: "pointer", fontSize: 13 }}>
              {showHidden ? "Hide" : "Show"} {hidden} marked not the same</button>}
          </div>
          {visible.length === 0 && <div style={{ ...card, color: "var(--admin-text-muted)", fontSize: 14 }}>No duplicates found.</div>}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {visible.map(g => {
              const k = pairKey(g);
              return (
                <div key={k} style={card}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, fontSize: 12, flexWrap: "wrap" }}>
                    <span style={{ padding: "3px 10px", borderRadius: 999, background: "var(--admin-input-bg)", color: "var(--admin-text-muted)", fontWeight: 600 }}>
                      {g.kind === "same-number" ? "Same enrollment no" : "Older KAP record + ERP copy"}
                    </span>
                    <span style={{ color: g.samePhone ? "#059669" : "#D97706", fontWeight: 600 }}>
                      {g.samePhone ? "Same parent phone" : "Different parent phone: check it is the same child"}
                    </span>
                    <span style={{ flex: 1 }} />
                    <button onClick={() => dismiss(g)} style={{ border: "none", background: "transparent", color: "var(--admin-text-faint)", cursor: "pointer", fontSize: 12 }}>Not the same</button>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: `repeat(${g.students.length}, minmax(0,1fr))`, gap: 10 }}>
                    {g.students.map(s => (
                      <div key={s.id} style={{ padding: 12, borderRadius: 12, background: "var(--admin-input-bg)", display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                        <div style={{ fontWeight: 700, color: "var(--admin-text)" }}>{s.name}</div>
                        <div style={{ color: "var(--admin-text-muted)" }}>{s.enrollmentNo} · {s.center}</div>
                        <div style={{ color: "var(--admin-text-muted)" }}>Batch: {s.batch || "none"}</div>
                        <div style={{ color: "var(--admin-text-muted)" }}>Parent: {s.parentPhone || "none"}</div>
                        <div style={{ color: "var(--admin-text-faint)", fontSize: 12 }}>
                          {s.erpAdmissionId ? "From ERP" : "Added in KAP Connect"} · {s.attendance} attendance · {s.results} results
                        </div>
                        <button disabled={!!busy} onClick={() => void keep(g, s.id)}
                          style={{ marginTop: 6, padding: "8px 12px", borderRadius: 10, border: "none", background: "#08BD80", color: "#fff",
                            fontSize: 13, fontWeight: 600, cursor: busy ? "not-allowed" : "pointer", opacity: busy && busy !== k ? 0.5 : 1 }}>
                          {busy === k ? "Merging…" : "Keep this one"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

"use client";
import { useEffect, useMemo, useState } from "react";

// Settings > ERP batch names: link an ERP batch to a KAP Connect batch.
type Row = { id: string; name: string; center: string; erpNames: string[]; students: number };
type Waiting = { erpName: string; center: string; students: number };
type Data = { batches: Row[]; waiting: Waiting[] };
const HOLD_BATCH = "New from ERP";

const CENTERS = ["College Road", "Nashik Road"];

const card: React.CSSProperties = {
  background: "var(--admin-card-bg)",
  border: "1px solid var(--admin-card-border)",
  borderRadius: 16,
  padding: 24,
};
const input: React.CSSProperties = {
  padding: "9px 12px", borderRadius: 10, fontSize: 13,
  border: "1px solid var(--admin-card-border)", background: "var(--admin-input-bg)", color: "var(--admin-text)",
  minWidth: 0, flex: 1,
};

export default function ErpBatchNames() {
  const [rows, setRows] = useState<Row[]>([]);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [center, setCenter] = useState(CENTERS[0]!);
  const [erpName, setErpName] = useState("");
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function load() {
    const r = await fetch("/api/admin/batches/erp-names");
    if (r.ok) { const d = await r.json() as Data; setRows(d.batches); setWaiting(d.waiting); }
  }
  useEffect(() => {
    fetch("/api/admin/batches/erp-names")
      .then(r => (r.ok ? r.json() : { batches: [], waiting: [] }))
      .then((d: Data) => { setRows(d.batches); setWaiting(d.waiting); })
      .catch(() => {});
  }, []);

  const here = useMemo(() => rows.filter(r => r.center === center), [rows, center]);
  const waitingHere = useMemo(() => waiting.filter(w => w.center === center), [waiting, center]);
  const links = here.flatMap(r => r.erpNames.map(n => ({ batch: r, erpName: n })));

  async function link() {
    setBusy(true); setNote("");
    const r = await fetch("/api/admin/batches/erp-names", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ center, erpName, targetId }),
    });
    const j = await r.json().catch(() => ({})) as { moved?: number; removed?: number; message?: string };
    if (r.ok) {
      const to = here.find(b => b.id === targetId)?.name ?? "";
      setNote(`Linked. ${j.moved ?? 0} student(s) moved to ${to}${j.removed ? ` and the ERP batch "${erpName}" was removed` : ""}.`);
      setErpName(""); setTargetId("");
      // Run the ERP sync now so students waiting in "New from ERP" move in.
      await fetch("/api/admin/erp-sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
      await load();
    } else setNote(j.message ?? "Could not save.");
    setBusy(false);
  }

  async function unlink(batchId: string, name: string) {
    await fetch("/api/admin/batches/erp-names", {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ batchId, erpName: name }),
    });
    await load();
  }

  return (
    <div style={card}>
      <div style={{ fontSize: 15, fontWeight: 700, color: "var(--admin-text)" }}>ERP batch names</div>
      <p style={{ margin: "4px 0 16px", fontSize: 12, color: "var(--admin-text-faint)", lineHeight: 1.5 }}>
        The ERP sync never makes batches: it uses your KAP Connect batches through these links. A new student whose ERP
        batch is not linked waits in &quot;New from ERP&quot;. From the 2026-27 session (roll numbers 11027…, 11127…) a batch
        change in the ERP also moves the student here. Earlier students keep their batch.
        Link the ERP batch to your KAP Connect batch: waiting students move in, any old ERP batch is emptied and removed,
        and later students from the ERP go straight into your batch.
      </p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {CENTERS.map(c => (
          <button key={c} onClick={() => { setCenter(c); setErpName(""); setTargetId(""); setNote(""); }}
            style={{ padding: "6px 14px", borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: "pointer",
              border: "1px solid var(--admin-card-border)",
              background: c === center ? "#5B6FD6" : "transparent", color: c === center ? "#fff" : "var(--admin-text-muted)" }}>
            {c}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input list="erp-batch-names" placeholder="ERP batch (e.g. NEET_Conquer)" value={erpName}
          onChange={e => setErpName(e.target.value)} style={input} />
        <datalist id="erp-batch-names">
          {waitingHere.map(w => <option key={`w|${w.erpName}`} value={w.erpName}>{`From the ERP: ${w.students} new student(s) waiting`}</option>)}
          {here.filter(b => b.name !== HOLD_BATCH).map(b => <option key={b.id} value={b.name}>{`${b.students} student(s)`}</option>)}
        </datalist>
        <span style={{ color: "var(--admin-text-faint)", fontSize: 13 }}>→</span>
        <select value={targetId} onChange={e => setTargetId(e.target.value)} style={input}>
          <option value="">KAP Connect batch…</option>
          {here.filter(b => b.name !== HOLD_BATCH && b.name.toLowerCase() !== erpName.trim().toLowerCase()).map(b =>
            <option key={b.id} value={b.id}>{`${b.name} (${b.students})`}</option>)}
        </select>
        <button disabled={busy || !erpName.trim() || !targetId} onClick={() => void link()}
          style={{ padding: "9px 16px", borderRadius: 10, border: "none", fontSize: 13, fontWeight: 600,
            background: "#2F9467", color: "#fff", cursor: "pointer", opacity: busy || !erpName.trim() || !targetId ? 0.5 : 1 }}>
          {busy ? "Saving…" : "Link and move"}
        </button>
      </div>
      {note && <div style={{ marginTop: 10, fontSize: 12, color: "var(--admin-text-muted)" }}>{note}</div>}

      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 6 }}>
        {links.length === 0 && <div style={{ fontSize: 12, color: "var(--admin-text-faint)" }}>No links at {center} yet.</div>}
        {links.map(l => (
          <div key={`${l.batch.id}|${l.erpName}`} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13,
            padding: "8px 12px", borderRadius: 10, background: "var(--admin-input-bg)" }}>
            <span style={{ color: "var(--admin-text-muted)" }}>{l.erpName}</span>
            <span style={{ color: "var(--admin-text-faint)" }}>→</span>
            <span style={{ fontWeight: 600, color: "var(--admin-text)", flex: 1 }}>{l.batch.name}</span>
            <button onClick={() => void unlink(l.batch.id, l.erpName)}
              style={{ border: "none", background: "transparent", color: "#D9654A", fontSize: 12, cursor: "pointer" }}>Remove link</button>
          </div>
        ))}
      </div>
    </div>
  );
}

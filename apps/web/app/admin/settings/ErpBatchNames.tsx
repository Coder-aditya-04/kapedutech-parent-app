"use client";
import { useEffect, useMemo, useState } from "react";
import { Icon, SegPill } from "../ui";
import "../pages.css";

// Settings > ERP batch names: link an ERP batch to a KAP Connect batch.
type Row = { id: string; name: string; center: string; erpNames: string[]; students: number };
type Waiting = { erpName: string; center: string; students: number };
type Data = { batches: Row[]; waiting: Waiting[] };
const HOLD_BATCH = "New from ERP";

const CENTERS = ["College Road", "Nashik Road"];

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
    <section className="kap-card pg-card kap-rise">
      <div className="pg-card-head">
        <div>
          <h2 className="kap-h">ERP batch names</h2>
          <p className="kap-sub" style={{ maxWidth: 760, lineHeight: 1.55 }}>
            Link an ERP batch to your KAP Connect batch. Students waiting in &quot;New from ERP&quot; move in, the old ERP batch is removed,
            and later ERP students go straight into your batch. The ERP sync never makes batches itself.
          </p>
        </div>
        <SegPill label="Centre" value={center} onChange={c => { setCenter(c); setErpName(""); setTargetId(""); setNote(""); }} options={CENTERS.map(c => ({ value: c, label: c }))} />
      </div>

      <div className="eb-form">
        <input className="kit-input" list="erp-batch-names" placeholder="ERP batch (e.g. NEET_Conquer)" value={erpName} onChange={e => setErpName(e.target.value)} aria-label="ERP batch name" />
        <datalist id="erp-batch-names">
          {waitingHere.map(w => <option key={`w|${w.erpName}`} value={w.erpName}>{`From the ERP: ${w.students} new student(s) waiting`}</option>)}
          {here.filter(b => b.name !== HOLD_BATCH).map(b => <option key={b.id} value={b.name}>{`${b.students} student(s)`}</option>)}
        </datalist>
        <span className="eb-arrow"><Icon name="arrow" size={15} /></span>
        <select className="kit-input" value={targetId} onChange={e => setTargetId(e.target.value)} aria-label="KAP Connect batch">
          <option value="">KAP Connect batch…</option>
          {here.filter(b => b.name !== HOLD_BATCH && b.name.toLowerCase() !== erpName.trim().toLowerCase()).map(b =>
            <option key={b.id} value={b.id}>{`${b.name} (${b.students})`}</option>)}
        </select>
        <button type="button" className="kap-btn kap-btn-ink" disabled={busy || !erpName.trim() || !targetId} onClick={() => void link()}
          style={{ opacity: busy || !erpName.trim() || !targetId ? .5 : 1 }}>{busy ? "Saving…" : "Link and move"}</button>
      </div>
      {note && <p className="kap-sub" style={{ marginTop: 10 }}>{note}</p>}

      <div className="eb-links">
        {links.length === 0 && <p className="kap-sub" style={{ margin: 0 }}>No links at {center} yet.</p>}
        {links.map(l => (
          <div key={`${l.batch.id}|${l.erpName}`} className="eb-link">
            <span className="pg-badge">{l.erpName}</span>
            <Icon name="arrow" size={14} style={{ color: "var(--admin-text-faint)" }} />
            <b>{l.batch.name}</b>
            <span style={{ flex: 1 }} />
            <button type="button" className="kap-btn kap-btn-line pg-small" onClick={() => void unlink(l.batch.id, l.erpName)}>Remove link</button>
          </div>
        ))}
      </div>
    </section>
  );
}

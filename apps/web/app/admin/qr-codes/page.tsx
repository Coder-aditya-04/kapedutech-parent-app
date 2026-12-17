"use client";
import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import ErpSyncBar from "../ErpSyncBar";
import { useAdminMe } from "@/lib/useAdminMe";
import { useAdminYear } from "@/lib/useAdminYear";
import { sessionOfRoll } from "@/lib/academic-year";
import { drawIdCard, idCardFileName, type IdCardStudent } from "@/lib/id-card";
import { Icon, CountUp, SegPill } from "../ui";
import { PageHead, Tile, Toast, Search, Empty, type Tone } from "../kit";
import "../batches/batches.css";
import "../students/students.css";
import "./qr.css";

type Student = IdCardStudent;
type Batch = { id: string; name: string; center?: string };

const CENTERS = ["All", "College Road", "Nashik Road"];
const PAGE = 120;
const QR_INK = "#13304F";
const TONES: Tone[] = ["sage", "blue", "lilac", "butter", "teal", "coral"];
function toneFor(name: string) { return TONES[((name.charCodeAt(0) || 0) + (name.charCodeAt(name.length - 1) || 0)) % TONES.length]; }
function initials(n: string) { return n.trim().split(/\s+/).slice(0, 2).map(w => w[0] ?? "").join("").toUpperCase(); }
function qrValue(s: Student) { return s.qrCode || `${s.id}:${s.enrollmentNo}`; }
function qrFileName(s: Student) { return `QR_${s.enrollmentNo}_${s.name.replace(/\s+/g, "_")}.png`; }
function save(url: string, name: string) { const a = document.createElement("a"); a.href = url; a.download = name; a.click(); }

/** The right-hand panel: one student's QR and ID card, ready to download or print. */
function Preview({ s }: { s: Student }) {
  const [qr, setQr] = useState("");
  const [card, setCard] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    QRCode.toDataURL(qrValue(s), { width: 520, margin: 1, color: { dark: QR_INK, light: "#ffffff" } }).then(u => { if (live) setQr(u); });
    drawIdCard(s, `/api/admin/students/${s.id}/photo`).then(u => { if (live) setCard(u); }).catch(() => {});
    return () => { live = false; };
  }, [s]);

  async function downloadCard() {
    setBusy(true);
    try { save(card || await drawIdCard(s, `/api/admin/students/${s.id}/photo`), idCardFileName(s)); } finally { setBusy(false); }
  }

  return (
    <aside className="kap-card qr-panel" aria-label={`QR and ID card for ${s.name}`}>
      <div className="qr-panel-head">
        <span className={`bt-mono st-av tone-${toneFor(s.name)}`}>{initials(s.name)}</span>
        <div style={{ minWidth: 0 }}>
          <h2 className="qr-panel-name">{s.name}</h2>
          <div className="rs-roll">{s.enrollmentNo} · {s.batch || "No batch"}{s.center ? ` · ${s.center}` : ""}</div>
        </div>
      </div>

      <div className="qr-stage">
        <div className="qr-big">
          {qr ? <img src={qr} alt={`Attendance QR for ${s.name}`} /> : <div className="rs-skel qr-big-skel" />}
        </div>
        <div className="qr-card-prev">
          {card ? <img src={card} alt={`ID card for ${s.name}`} /> : <div className="rs-skel qr-card-skel" />}
        </div>
      </div>
      <p className="qr-hint">The gate scanner reads this QR for punch in and punch out. The same QR is printed on the ID card.</p>

      <div className="qr-actions">
        <button type="button" className="kap-btn kap-btn-ink" onClick={downloadCard} disabled={busy}><Icon name="user" size={14} /> {busy ? "Making card…" : "Download ID card"}</button>
        <button type="button" className="kap-btn kap-btn-line" onClick={() => qr && save(qr, qrFileName(s))} disabled={!qr}><Icon name="qr" size={14} /> Download QR</button>
        <Link href={`/admin/students/${s.id}`} className="kap-btn kap-btn-line"><Icon name="arrow" size={14} /> Profile</Link>
      </div>
    </aside>
  );
}

export default function QRCodesPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [center, setCenter] = useState("All");
  const [batch, setBatch] = useState("All");
  const [search, setSearch] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [printSet, setPrintSet] = useState<{ s: Student; url: string }[] | null>(null);
  const [bulk, setBulk] = useState<string | null>(null);
  const [year] = useAdminYear();

  // Bulk download / print of every student is for the owner login only, so a
  // shared staff login cannot carry the whole student list away.
  const me = useAdminMe();
  const isOwner = me?.role === "owner";

  const load = useCallback(async () => {
    try {
      const [sRes, bRes] = await Promise.all([fetch("/api/admin/students"), fetch("/api/admin/batches")]);
      setStudents(sRes.ok ? await sRes.json() : []);
      setBatches(bRes.ok ? await bRes.json() : []);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const inYear = useMemo(() => year ? students.filter(s => sessionOfRoll(s.enrollmentNo) === year) : students, [students, year]);
  const inCenter = center === "All" ? inYear : inYear.filter(s => s.center === center);
  const batchNames = useMemo(() => {
    const list = batches.filter(b => center === "All" || !b.center || b.center === center).map(b => b.name);
    return Array.from(new Set(list)).sort((a, b) => a.localeCompare(b));
  }, [batches, center]);
  const q = search.trim().toLowerCase();
  const filtered = inCenter
    .filter(s => batch === "All" || s.batch === batch)
    .filter(s => !q || s.name.toLowerCase().includes(q) || s.enrollmentNo.toLowerCase().includes(q));
  const shown = filtered.slice(0, limit);
  const picked = filtered.find(s => s.id === pickedId) ?? filtered[0] ?? null;

  function showToast(msg: string, ok: boolean) { setToast({ msg, ok }); setTimeout(() => setToast(null), 3500); }
  function changeCenter(c: string) { setCenter(c); setBatch("All"); setLimit(PAGE); }

  async function downloadAll(kind: "qr" | "card") {
    if (!filtered.length) return;
    setBulk(kind);
    try {
      for (const s of filtered) {
        if (kind === "qr") save(await QRCode.toDataURL(qrValue(s), { width: 400, margin: 2, color: { dark: QR_INK, light: "#ffffff" } }), qrFileName(s));
        else save(await drawIdCard(s, `/api/admin/students/${s.id}/photo`), idCardFileName(s));
        await new Promise(r => setTimeout(r, kind === "qr" ? 200 : 250));
      }
      showToast(`${filtered.length} ${kind === "qr" ? "QR codes" : "ID cards"} downloaded`, true);
    } catch { showToast("Some files could not be made", false); }
    setBulk(null);
  }

  async function printAll() {
    if (!filtered.length) return;
    setBulk("print");
    const set = await Promise.all(filtered.map(async s => ({ s, url: await QRCode.toDataURL(qrValue(s), { width: 260, margin: 1, color: { dark: QR_INK, light: "#ffffff" } }) })));
    setPrintSet(set);
    setBulk(null);
  }

  useEffect(() => {
    if (!printSet) return;
    const t = setTimeout(() => { window.print(); setPrintSet(null); }, 300);
    return () => clearTimeout(t);
  }, [printSet]);

  return (
    <div className="admin-page">
      <Toast toast={toast} />
      <div className="kap-noprint">
        <PageHead crumb="QR codes" title="QR codes & ID cards"
          sub={loading ? "Loading…" : `Pick a student to see their QR and ID card${year ? ` · Session ${year}` : ""}`}
          actions={isOwner ? <>
            <button type="button" className="kap-btn kap-btn-line" onClick={printAll} disabled={!filtered.length || !!bulk}><Icon name="printer" size={14} /> {bulk === "print" ? "Getting ready…" : "Print QR sheet"}</button>
            <button type="button" className="kap-btn kap-btn-line" onClick={() => downloadAll("qr")} disabled={!filtered.length || !!bulk}><Icon name="qr" size={14} /> {bulk === "qr" ? "Downloading…" : `All QR (${filtered.length})`}</button>
            <button type="button" className="kap-btn kap-btn-ink" onClick={() => downloadAll("card")} disabled={!filtered.length || !!bulk}><Icon name="user" size={14} /> {bulk === "card" ? "Downloading…" : `All ID cards (${filtered.length})`}</button>
          </> : undefined} />

        <ErpSyncBar onSynced={load} />

        <div className="kit-grid4" style={{ marginTop: 14 }}>
          <Tile tone="blue" icon="users" label="Students" value={loading ? "—" : <CountUp value={inYear.length} />} sub={year ? `Session ${year}` : "All sessions"} />
          <Tile tone="sage" icon="pin" label="College Road" value={loading ? "—" : <CountUp value={inYear.filter(s => s.center === "College Road").length} />} sub="QR ready" delay={0.05} />
          <Tile tone="lilac" icon="pin" label="Nashik Road" value={loading ? "—" : <CountUp value={inYear.filter(s => s.center === "Nashik Road").length} />} sub="QR ready" delay={0.1} />
          <Tile tone="butter" icon="qr" label="Showing now" value={loading ? "—" : <CountUp value={filtered.length} />} sub={batch === "All" ? "All batches" : batch} delay={0.15} />
        </div>

        <div className="kit-bar">
          <SegPill label="Centre" value={center} onChange={changeCenter} options={CENTERS.map(c => ({ value: c, label: c === "All" ? "All centres" : c }))} />
          <select className="kit-input st-pill-select" value={batch} onChange={e => { setBatch(e.target.value); setLimit(PAGE); }} aria-label="Batch">
            <option value="All">All batches</option>
            {batchNames.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <span className="grow" />
          <Search value={search} onChange={v => { setSearch(v); setLimit(PAGE); }} placeholder="Name or roll number" />
        </div>

        {loading ? (
          <div className="qr-split"><div className="rs-skel" style={{ height: 520 }} /><div className="rs-skel" style={{ height: 520 }} /></div>
        ) : filtered.length === 0 ? (
          <section className="kap-card"><Empty icon="qr" title="No students here" sub="Try another centre, batch or name." /></section>
        ) : (
          <div className="qr-split">
            <section className="kap-card kap-rise st-card qr-list">
              <table className="kit-table st-table">
                <thead><tr><th>Student</th><th>Batch</th><th className="rs-hide-sm">Centre</th><th style={{ width: 40 }}></th></tr></thead>
                <tbody>
                  {shown.map(s => {
                    const on = picked?.id === s.id;
                    return (
                      <tr key={s.id} className={`qr-row${on ? " st-on" : ""}`} onClick={() => setPickedId(s.id)} aria-selected={on}>
                        <td>
                          <button type="button" className="st-who qr-pick" onClick={e => { e.stopPropagation(); setPickedId(s.id); }} aria-pressed={on}>
                            <span className={`bt-mono st-av tone-${toneFor(s.name)}`}>{initials(s.name)}</span>
                            <span style={{ minWidth: 0, textAlign: "left" }}><span className="rs-name st-name">{s.name}</span><span className="rs-roll" style={{ display: "block" }}>{s.enrollmentNo}</span></span>
                          </button>
                        </td>
                        <td><span className="st-batch">{s.batch || "—"}</span></td>
                        <td className="rs-hide-sm" style={{ color: "var(--admin-text-muted)" }}>{s.center || "—"}</td>
                        <td><span className="qr-go"><Icon name="qr" size={15} /></span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filtered.length > shown.length && (
                <div className="st-more">
                  <span className="kap-sub">Showing {shown.length} of {filtered.length}</span>
                  <button type="button" className="kap-btn kap-btn-line" onClick={() => setLimit(l => l + PAGE)}>Show more</button>
                </div>
              )}
            </section>
            {picked && <Preview key={picked.id} s={picked} />}
          </div>
        )}
      </div>

      {printSet && (
        <div className="qr-print" aria-hidden="true">
          {printSet.map(({ s, url }) => (
            <div key={s.id} className="qr-print-cell">
              <img src={url} alt="" />
              <b>{s.name}</b>
              <span>{s.enrollmentNo} · {s.batch}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

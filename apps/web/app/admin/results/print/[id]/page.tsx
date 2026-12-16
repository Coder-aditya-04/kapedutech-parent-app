"use client";
// Printable rank list / result cards of a result-maker test. "Save as PDF"
// in the print dialog gives the PDF to share with faculty or hand out at PTM.
// Every admin role may open a published test; drafts only result makers.
import { Suspense, use, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { SubjectScore } from "@/lib/result-engine";

type Sheet = {
  test: { id: string; name: string; testDate: string; status: string };
  subjects: string[]; maxTotal: number; subjectMaxes: Record<string, number>;
  rows: {
    rank: number; batchRank: number | null; rollNo: string; name: string; batch: string; center: string;
    subjects: Record<string, SubjectScore>; total: number; percentage: number; percentile: number;
  }[];
};

const fmt = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

function PrintInner({ id }: { id: string }) {
  const sp = useSearchParams();
  const [mode, setMode] = useState(sp.get("mode") === "cards" ? "cards" : "list");
  const [batch, setBatch] = useState(sp.get("batch") ?? "All");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/admin/results/sheet/${id}`)
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.message); setSheet(d); })
      .catch(e => setError(e instanceof Error ? e.message : "Could not load"));
  }, [id]);

  const batches = useMemo(() => ["All", ...Array.from(new Set((sheet?.rows ?? []).map(r => r.batch).filter(Boolean))).sort()], [sheet]);
  const rows = (sheet?.rows ?? []).filter(r => batch === "All" || r.batch === batch);
  const useBatchRank = batch !== "All";

  if (error) return <div className="admin-page" style={{ color: "var(--admin-text-muted)" }}>{error}</div>;
  if (!sheet) return <div className="admin-page" style={{ color: "var(--admin-text-faint)" }}>Loading…</div>;
  const avg = rows.length ? rows.reduce((a, r) => a + r.total, 0) / rows.length : 0;

  return (
    <div className="rm-print-root">
      <div className="rm-noprint" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "16px 24px", borderBottom: "1px solid var(--admin-card-border)", background: "var(--admin-card-bg)", position: "sticky", top: 0, zIndex: 5 }}>
        <b style={{ color: "var(--admin-text)", marginRight: 8 }}>{sheet.test.name}</b>
        {sheet.test.status !== "published" && <span style={{ fontSize: 11, fontWeight: 700, color: "#B45309", background: "rgba(245,158,11,0.12)", padding: "2px 9px", borderRadius: 100 }}>DRAFT</span>}
        <select value={mode} onChange={e => setMode(e.target.value)} style={sel}>
          <option value="list">Rank list</option>
          <option value="cards">Result cards (one per student)</option>
        </select>
        <select value={batch} onChange={e => setBatch(e.target.value)} style={sel}>
          {batches.map(b => <option key={b} value={b}>{b === "All" ? "All batches" : b}</option>)}
        </select>
        <div style={{ flex: 1 }} />
        <button onClick={() => window.print()} style={{ border: "none", background: "#08BD80", color: "#fff", borderRadius: 100, padding: "9px 18px", fontWeight: 700, cursor: "pointer" }}>
          Print / Save as PDF
        </button>
      </div>

      <div className="rm-paper">
        {mode === "list" ? (
          <>
            <SheetHead sheet={sheet} batch={batch} extra={`${rows.length} students · average ${avg.toFixed(1)} / ${sheet.maxTotal}`} />
            <table className="rm-table">
              <thead>
                <tr>
                  <th>{useBatchRank ? "Batch rank" : "Rank"}</th>{useBatchRank && <th>Overall</th>}<th>Roll no</th><th style={{ textAlign: "left" }}>Name</th>{!useBatchRank && <th style={{ textAlign: "left" }}>Batch</th>}
                  {sheet.subjects.map(s => <th key={s}>{s}<div className="rm-sub">/{sheet.subjectMaxes[s]}</div></th>)}
                  <th>Total<div className="rm-sub">/{sheet.maxTotal}</div></th><th>%</th><th>Percentile</th>
                </tr>
              </thead>
              <tbody>
                {[...rows].sort((a, b) => a.rank - b.rank).map(r => (
                  <tr key={r.rollNo}>
                    <td className="rm-rank">{useBatchRank ? r.batchRank ?? "" : r.rank}</td>
                    {useBatchRank && <td>{r.rank}</td>}
                    <td className="rm-mono">{r.rollNo}</td>
                    <td style={{ textAlign: "left", fontWeight: 600 }}>{r.name}</td>
                    {!useBatchRank && <td style={{ textAlign: "left" }}>{r.batch}</td>}
                    {sheet.subjects.map(s => <td key={s}>{r.subjects[s]?.marks ?? 0}</td>)}
                    <td style={{ fontWeight: 700 }}>{r.total}</td>
                    <td>{r.percentage.toFixed(1)}</td>
                    <td>{r.percentile.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <div className="rm-cards">
            {[...rows].sort((a, b) => a.rank - b.rank).map(r => (
              <div className="rm-card" key={r.rollNo}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                  <div>
                    <img src="/kap_logo_transparent.png" alt="KAP" style={{ height: 26, marginBottom: 6 }} />
                    <div style={{ fontSize: 11, color: "#64748B" }}>{sheet.test.name} · {fmt(sheet.test.testDate)}</div>
                    <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>{r.name}</div>
                    <div style={{ fontSize: 11, color: "#64748B" }}>Roll {r.rollNo}{r.batch ? ` · ${r.batch}` : ""}{r.center ? ` · ${r.center}` : ""}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 26, fontWeight: 800, color: "#059669", lineHeight: 1 }}>{r.total}<span style={{ fontSize: 13, color: "#64748B", fontWeight: 600 }}> / {sheet.maxTotal}</span></div>
                    <div style={{ fontSize: 11, color: "#64748B", marginTop: 4 }}>{r.percentage.toFixed(1)}% · percentile {r.percentile.toFixed(1)}</div>
                    <div style={{ fontSize: 11, color: "#334155", marginTop: 2 }}>Rank {r.rank} of {sheet.rows.length}{r.batchRank ? ` · batch rank ${r.batchRank}` : ""}</div>
                  </div>
                </div>
                <table className="rm-table rm-small" style={{ marginTop: 10 }}>
                  <thead><tr><th style={{ textAlign: "left" }}>Subject</th><th>Marks</th><th>Right</th><th>Wrong</th><th>Left</th></tr></thead>
                  <tbody>
                    {sheet.subjects.map(s => {
                      const x = r.subjects[s];
                      return (
                        <tr key={s}>
                          <td style={{ textAlign: "left", fontWeight: 600 }}>{s}</td>
                          <td>{x?.marks ?? 0} / {x?.max ?? 0}</td><td>{(x?.correct ?? 0) + (x?.partial ?? 0)}</td><td>{x?.wrong ?? 0}</td><td>{x?.unattempted ?? 0}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </div>

      <style>{`
        .rm-paper { max-width: 1000px; margin: 24px auto; background: #fff; color: #0F172A; padding: 28px 32px; border-radius: 16px; box-shadow: 0 8px 30px rgba(15,23,42,0.06); font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
        .rm-table { width: 100%; border-collapse: collapse; font-size: 12px; }
        .rm-table th { background: #F1F5F9; color: #334155; font-weight: 700; padding: 7px 6px; text-align: center; border: 1px solid #E2E8F0; font-size: 11px; }
        .rm-table td { padding: 6px; text-align: center; border: 1px solid #E2E8F0; }
        .rm-table tbody tr:nth-child(even) td { background: #FAFBFC; }
        .rm-small th, .rm-small td { padding: 5px 6px; }
        .rm-sub { font-weight: 500; color: #94A3B8; font-size: 10px; }
        .rm-rank { font-weight: 800; color: #059669; }
        .rm-mono { font-family: ui-monospace, monospace; font-size: 11px; }
        .rm-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .rm-card { border: 1px solid #E2E8F0; border-radius: 14px; padding: 16px; break-inside: avoid; page-break-inside: avoid; }
        @media (max-width: 760px) { .rm-cards { grid-template-columns: 1fr; } .rm-paper { padding: 16px; } }
        @media print {
          @page { size: A4; margin: 10mm; }
          .admin-sidebar, .admin-topbar, .rm-noprint, .sidebar-overlay { display: none !important; }
          .admin-main { margin-left: 0 !important; padding: 0 !important; }
          body, html { background: #fff !important; }
          .rm-paper { box-shadow: none; margin: 0; padding: 0; max-width: none; border-radius: 0; }
          .rm-table thead { display: table-header-group; }
          .rm-table tr { break-inside: avoid; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
    </div>
  );
}

function SheetHead({ sheet, batch, extra }: { sheet: Sheet; batch: string; extra: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", borderBottom: "2px solid #08BD80", paddingBottom: 12, marginBottom: 14, gap: 16 }}>
      <div>
        <img src="/kap_logo_transparent.png" alt="KAP" style={{ height: 34 }} />
        <div style={{ fontSize: 20, fontWeight: 800, marginTop: 6 }}>{sheet.test.name}{batch !== "All" ? ` · ${batch}` : ""}</div>
        <div style={{ fontSize: 12, color: "#64748B" }}>{fmt(sheet.test.testDate)} · {extra}</div>
      </div>
      <div style={{ fontSize: 11, color: "#94A3B8", textAlign: "right" }}>Rank list{sheet.test.status !== "published" ? " (draft)" : ""}</div>
    </div>
  );
}

const sel: React.CSSProperties = {
  padding: "8px 12px", border: "1px solid var(--admin-card-border)", borderRadius: 10, fontSize: 13,
  color: "var(--admin-text)", background: "var(--admin-input-bg)",
};

export default function PrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense><PrintInner id={id} /></Suspense>;
}

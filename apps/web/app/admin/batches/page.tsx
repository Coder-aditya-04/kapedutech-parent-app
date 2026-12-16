"use client";
import React, { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { usePolling } from "@/lib/usePolling";
import { useAdminYear } from "@/lib/useAdminYear";
import { Icon, CountUp, SegPill, TickDial } from "../ui";
import { PageHead, Tile, Toast, Sheet, Empty, Search, type Tone } from "../kit";
import "./batches.css";

type Batch = { id: string; name: string; center: string; createdAt: string };
type Analytics = Batch & { totalStudents: number; avgAttendancePct: number; totalWorkingDays?: number };

const CENTERS = ["College Road", "Nashik Road"];

const TONES: Tone[] = ["sage", "blue", "lilac", "butter", "teal", "coral"];
function attTone(p: number) { return p >= 75 ? { tag: "kap-tag-ok", word: "On track", color: "var(--kap-ok)" } : p >= 60 ? { tag: "kap-tag-warn", word: "Watch", color: "#D9A030" } : { tag: "kap-tag-late", word: "Low", color: "var(--kap-late)" }; }
function initials(name: string) { return name.split(/\s+/).filter(w => /[A-Za-z]/.test(w[0] ?? "")).slice(0, 2).map(w => w[0]).join("").toUpperCase(); }

export default function BatchesPage() {
  const router = useRouter();
  const [batches, setBatches] = useState<Analytics[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCenter, setFilterCenter] = useState("");
  const [year] = useAdminYear();
  const [newName, setNewName] = useState("");
  const [newCenter, setNewCenter] = useState(CENTERS[0]);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Analytics | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [q, setQ] = useState("");

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const q = new URLSearchParams();
      if (filterCenter) q.set("center", filterCenter);
      if (year) q.set("year", year);
      const res = await fetch(`/api/admin/batches/analytics${q.size ? `?${q}` : ""}`);
      const all: Analytics[] = res.ok ? await res.json() : [];
      // With a year picked, show only the batches that have students in it.
      setBatches(year ? all.filter(b => b.totalStudents > 0) : all);
    } catch {}
    setLoading(false);
  }, [filterCenter, year]);

  useEffect(() => { load(); }, [load]);

  const pollBatches = useCallback(() => { load(true); }, [load]);
  usePolling(pollBatches, 30000);

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3200);
  }

  async function handleCreate(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/admin/batches", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim(), center: newCenter }),
      });
      const d = await res.json();
      if (res.ok) { showToast(`"${newName.trim()}" created`, true); setNewName(""); setShowCreateModal(false); load(); }
      else showToast(d.message ?? "Could not create", false);
    } catch { showToast("No internet connection", false); }
    setCreating(false);
  }

  async function handleDelete() {
    const batch = deleteTarget;
    if (!batch) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/batches/${batch.id}`, { method: "DELETE" });
      const d = await res.json();
      if (res.ok) { showToast("Batch deleted", true); setDeleteTarget(null); load(); }
      else showToast(d.message ?? "Could not delete", false);
    } catch { showToast("No internet connection", false); }
    setDeleting(false);
  }

  const closeCreate = useCallback(() => setShowCreateModal(false), []);
  const closeDelete = useCallback(() => setDeleteTarget(null), []);
  const needle = q.trim().toLowerCase();
  const shown = needle ? batches.filter(b => b.name.toLowerCase().includes(needle)) : batches;
  const totalStudents = batches.reduce((a, b) => a + b.totalStudents, 0);
  const avgAtt = totalStudents ? Math.round(batches.reduce((a, b) => a + b.avgAttendancePct * b.totalStudents, 0) / totalStudents) : 0;
  const low = batches.filter(b => b.avgAttendancePct < 75);

  return (
    <div className="admin-page">
      <Toast toast={toast} />

      {showCreateModal && (
        <Sheet title="New batch" sub="Students are added to it from the ERP or the student page." onClose={closeCreate} width={480}>
          <form onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <label className="kit-field"><span>Batch name</span>
              <input className="kit-input" autoFocus placeholder="e.g. JEE 2Y Growth A" value={newName} onChange={e => setNewName(e.target.value)} />
            </label>
            <div className="kit-field"><span>Centre</span>
              <SegPill label="Centre" value={newCenter} onChange={setNewCenter} options={CENTERS.map(c => ({ value: c, label: c }))} />
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 6 }}>
              <button type="button" className="kap-btn kap-btn-line" onClick={closeCreate}>Cancel</button>
              <button type="submit" className="kap-btn kap-btn-ink" disabled={creating || !newName.trim()} style={{ opacity: creating || !newName.trim() ? 0.55 : 1 }}>
                {creating ? "Creating…" : "Create batch"}
              </button>
            </div>
          </form>
        </Sheet>
      )}

      {deleteTarget && (
        <Sheet title="Delete this batch?" onClose={closeDelete} width={440}
          footer={<>
            <button type="button" className="kap-btn kap-btn-line" onClick={closeDelete}>Keep it</button>
            <button type="button" className="kap-btn" style={{ background: "var(--kap-late)", color: "#fff" }} onClick={handleDelete} disabled={deleting}>
              <Icon name="trash" size={14} /> {deleting ? "Deleting…" : "Delete batch"}
            </button>
          </>}>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--admin-text-muted)" }}>
            <b style={{ color: "var(--admin-text)" }}>{deleteTarget.name}</b> ({deleteTarget.center}) has {deleteTarget.totalStudents} student{deleteTarget.totalStudents !== 1 ? "s" : ""}. This cannot be undone.
          </p>
        </Sheet>
      )}

      <PageHead crumb="Batches" title="Batches" sub="Every batch with its attendance over the last 30 days"
        actions={<button type="button" className="kap-btn kap-btn-ink" onClick={() => setShowCreateModal(true)}><Icon name="folder" size={14} /> New batch</button>} />

      <div className="kit-grid4">
        <Tile tone="butter" icon="folder" label="Batches" value={loading ? "—" : <CountUp value={batches.length} />} sub={filterCenter || "Both centres"} />
        <Tile tone="blue" icon="users" label="Students" value={loading ? "—" : <CountUp value={totalStudents} />} sub="In these batches" delay={0.05} />
        <Tile tone="sage" icon="calendar" label="Attendance" value={loading ? "—" : <CountUp value={avgAtt} suffix="%" />} sub="Average over 30 days" delay={0.1} />
        <Tile tone={low.length ? "coral" : "teal"} icon="alert" label="Below 75%" value={loading ? "—" : <CountUp value={low.length} />} sub={low.length ? low.map(b => b.name).slice(0, 2).join(", ") : "Every batch on track"} delay={0.15} />
      </div>

      <div className="kit-bar">
        <SegPill label="Centre" value={filterCenter} onChange={setFilterCenter} options={[{ value: "", label: "All centres" }, ...CENTERS.map(c => ({ value: c, label: c }))]} />
        <span className="grow" />
        <Search value={q} onChange={setQ} placeholder="Find a batch" />
      </div>

      {loading ? (
        <div className="bt-grid">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="rs-skel bt-skel" />)}</div>
      ) : batches.length === 0 ? (
        <Empty icon="folder" title="No batches yet" sub="Create the first batch to start grouping students."
          action={<button type="button" className="kap-btn kap-btn-ink" onClick={() => setShowCreateModal(true)}>New batch</button>} />
      ) : shown.length === 0 ? (
        <Empty icon="folder" title={`No batch matches “${q}”`} />
      ) : (
        <div className="bt-grid">
          {shown.map((batch, i) => {
            const pct = batch.avgAttendancePct;
            const t = attTone(pct);
            const tone = TONES[i % TONES.length];
            const open = () => router.push(`/admin/batches/${encodeURIComponent(batch.name)}`);
            return (
              <article key={batch.id} className="kap-card bt-card kap-rise" style={{ animationDelay: `${Math.min(i, 8) * 0.04}s` }}>
                <div className="bt-top">
                  <span className={`bt-mono tone-${tone}`}>{initials(batch.name) || "B"}</span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 className="bt-name" title={batch.name}>{batch.name}</h2>
                    <span className="bt-centre"><Icon name="pin" size={12} /> {batch.center}</span>
                  </div>
                  <button type="button" className="kit-iconbtn" onClick={() => setDeleteTarget(batch)} aria-label={`Delete ${batch.name}`} title="Delete batch"><Icon name="trash" size={15} /></button>
                </div>
                <button type="button" className="bt-body" onClick={open} aria-label={`Open ${batch.name}`}>
                  <TickDial pct={pct} size={92} color={t.color}>
                    <div style={{ textAlign: "center" }}>
                      <div className="bt-pct">{pct}%</div>
                      <div className="bt-pct-l">present</div>
                    </div>
                  </TickDial>
                  <div className="bt-facts">
                    <div><b>{batch.totalStudents}</b><span>students</span></div>
                    {batch.totalWorkingDays !== undefined && <div><b>{batch.totalWorkingDays}</b><span>working days</span></div>}
                  </div>
                </button>
                <div className="bt-foot">
                  <span className={`kap-tag ${t.tag}`}>{t.word}</span>
                  <button type="button" className="rs-row-go bt-open" onClick={open}>Open <Icon name="chevron" size={14} /></button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

"use client";
import { useCallback, useEffect, useState } from "react";

// "Synced from ERP" bar for the Students and QR Codes pages. On open it asks
// the server to sync if the last sync is more than 2 minutes old, so a student
// Accounts just finalised in the ERP shows up without anyone pressing a button.

type Problem = { admissionId: string; enrollmentNo?: string; name?: string; reason: string };
type Run = { startedAt: string; finishedAt: string | null; created: number; updated: number; skipped: number; problems: Problem[] | null };

function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function ErpSyncBar({ onSynced }: { onSynced: () => void }) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [last, setLast] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);

  const status = useCallback(async () => {
    const r = await fetch("/api/admin/erp-sync");
    if (!r.ok) return;
    const d = (await r.json()) as { configured: boolean; last: Run | null };
    setConfigured(d.configured);
    setLast(d.last);
  }, []);

  const sync = useCallback(async (ifStale: boolean) => {
    setBusy(true);
    setNote("");
    try {
      const r = await fetch("/api/admin/erp-sync", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ifStale }),
      });
      const d = (await r.json()) as { ran?: boolean; result?: { created: number; updated: number }; message?: string };
      if (!r.ok) setNote(d.message ?? "Sync failed");
      else if (d.ran && d.result) {
        const { created, updated } = d.result;
        if (created || updated) onSynced();
        if (!ifStale) setNote(created || updated ? `${created} new, ${updated} updated` : "Everything is up to date");
      }
    } catch { setNote("Network error"); }
    await status();
    setBusy(false);
  }, [onSynced, status]);

  // Deferred a tick so React's dev double-mount cancels the first run instead
  // of syncing twice.
  useEffect(() => {
    const t = setTimeout(() => { status().then(() => sync(true)); }, 0);
    return () => clearTimeout(t);
  }, [status, sync]);

  if (configured === false) return null;
  const problems = last?.problems ?? [];

  return (
    <div className="no-print" style={{ marginBottom: 16, background: "var(--admin-card-bg)", border: "1px solid var(--admin-card-border)", borderRadius: 14, padding: "10px 14px", fontSize: 13 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ width: 8, height: 8, borderRadius: 8, background: busy ? "#F59E0B" : "var(--admin-accent)", flexShrink: 0 }} />
        <span style={{ color: "var(--admin-text)", fontWeight: 600 }}>Linked to Unacademy ERP</span>
        <span style={{ color: "var(--admin-text-muted)" }}>
          {busy ? "Checking for new admissions…" : last ? `Last synced ${ago(last.startedAt)}` : "Not synced yet"}
          {note && ` · ${note}`}
        </span>
        {problems.length > 0 && (
          <button onClick={() => setOpen(o => !o)} style={{ border: "none", background: "#FEF3C7", color: "#B45309", borderRadius: 100, padding: "3px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            {problems.length} need a look
          </button>
        )}
        <button onClick={() => sync(false)} disabled={busy} style={{ marginLeft: "auto", border: "1px solid var(--admin-card-border)", background: "var(--admin-input-bg)", color: "var(--admin-text)", borderRadius: 100, padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: busy ? "wait" : "pointer" }}>
          {busy ? "Syncing…" : "Sync from ERP"}
        </button>
      </div>
      {open && problems.length > 0 && (
        <div style={{ marginTop: 10, borderTop: "1px solid var(--admin-card-border)", paddingTop: 8, maxHeight: 220, overflowY: "auto" }}>
          {problems.map((p, i) => (
            <div key={`${p.admissionId}|${i}`} style={{ display: "flex", gap: 10, padding: "4px 0", color: "var(--admin-text-muted)" }}>
              <span style={{ fontFamily: "monospace", minWidth: 90 }}>{p.enrollmentNo || "—"}</span>
              <span style={{ color: "var(--admin-text)", minWidth: 160 }}>{p.name || p.admissionId || "ERP batch"}</span>
              <span>{p.reason}</span>
            </div>
          ))}
          <div style={{ marginTop: 6, fontSize: 12, color: "var(--admin-text-faint)" }}>Fix these in the ERP (or here), then press Sync from ERP.</div>
        </div>
      )}
    </div>
  );
}

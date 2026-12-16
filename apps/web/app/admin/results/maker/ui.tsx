"use client";
// Small UI kit for the result maker: soft light cards, line icons, pills.
// Uses the admin theme variables, so dark mode works too.
import type React from "react";

export const card: React.CSSProperties = {
  background: "var(--admin-card-bg)",
  border: "1px solid var(--admin-card-border)",
  borderRadius: 16,
  boxShadow: "0 1px 2px rgba(16,24,40,0.04), 0 8px 24px rgba(16,24,40,0.04)",
};

export const input: React.CSSProperties = {
  width: "100%", padding: "9px 12px", border: "1px solid var(--admin-card-border)", borderRadius: 10,
  fontSize: 13, boxSizing: "border-box", outline: "none", color: "var(--admin-text)", background: "var(--admin-input-bg)",
};

export const label: React.CSSProperties = {
  display: "block", fontSize: 11, fontWeight: 600, color: "var(--admin-text-faint)",
  textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 5,
};

export const th: React.CSSProperties = {
  padding: "9px 10px", textAlign: "left", fontSize: 11, fontWeight: 600, color: "var(--admin-text-faint)",
  textTransform: "uppercase", letterSpacing: 0.4, borderBottom: "1px solid var(--admin-card-border)", whiteSpace: "nowrap",
  position: "sticky", top: 0, background: "var(--admin-card-bg)",
};
export const td: React.CSSProperties = {
  padding: "8px 10px", fontSize: 13, color: "var(--admin-text)", borderBottom: "1px solid var(--admin-card-border)", whiteSpace: "nowrap",
};

type BtnKind = "primary" | "ghost" | "danger" | "soft";
export function btn(kind: BtnKind = "ghost", small = false): React.CSSProperties {
  const base: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", gap: 6, borderRadius: 100, cursor: "pointer",
    fontSize: small ? 12 : 13, fontWeight: 600, padding: small ? "6px 12px" : "9px 16px", whiteSpace: "nowrap",
    transition: "transform .12s ease, box-shadow .15s ease, background .15s ease", textDecoration: "none",
  };
  if (kind === "primary") return { ...base, border: "none", background: "var(--admin-accent)", color: "#fff", boxShadow: "0 4px 14px rgba(8,189,128,0.25)" };
  if (kind === "danger") return { ...base, border: "1px solid #FCA5A5", background: "rgba(220,38,38,0.06)", color: "#DC2626" };
  if (kind === "soft") return { ...base, border: "1px solid rgba(8,189,128,0.25)", background: "rgba(8,189,128,0.08)", color: "var(--admin-accent)" };
  return { ...base, border: "1px solid var(--admin-card-border)", background: "var(--admin-input-bg)", color: "var(--admin-text)" };
}

export function Pill({ tone = "grey", children }: { tone?: "green" | "amber" | "red" | "blue" | "grey" | "violet"; children: React.ReactNode }) {
  const c = {
    green: ["#059669", "rgba(5,150,105,0.10)"], amber: ["#B45309", "rgba(245,158,11,0.12)"],
    red: ["#DC2626", "rgba(220,38,38,0.08)"], blue: ["#2563EB", "rgba(37,99,235,0.08)"],
    violet: ["#7C3AED", "rgba(124,58,237,0.08)"], grey: ["var(--admin-text-muted)", "var(--admin-input-bg)"],
  }[tone];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 9px", borderRadius: 100, fontSize: 11, fontWeight: 700, color: c[0], background: c[1], whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const ICONS: Record<string, React.ReactNode> = {
  plus: <><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  key: <><circle cx="7.5" cy="15.5" r="4.5" /><path d="M10.7 12.3 21 2" /><path d="m16 7 3 3" /><path d="m19 4 2 2" /></>,
  upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></>,
  chart: <><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 14" /></>,
  print: <><polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" /></>,
  download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></>,
  send: <><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></>,
  trash: <><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></>,
  alert: <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></>,
  check: <><polyline points="20 6 9 17 4 12" /></>,
  back: <><line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></>,
  save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></>,
  eye: <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>,
  undo: <><polyline points="1 4 1 10 7 10" /><path d="M3.5 15a9 9 0 1 0 2.1-9.4L1 10" /></>,
};
export function Icon({ name, size = 15 }: { name: keyof typeof ICONS | string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" {...P} aria-hidden>{ICONS[name] ?? null}</svg>;
}

export function Toast({ toast }: { toast: { msg: string; ok: boolean } | null }) {
  if (!toast) return null;
  return (
    <div role="status" style={{
      position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", zIndex: 300, maxWidth: "90vw",
      padding: "10px 18px", borderRadius: 100, fontSize: 13, fontWeight: 600, color: "#fff",
      background: toast.ok ? "#059669" : "#DC2626", boxShadow: "0 10px 30px rgba(0,0,0,0.18)",
      animation: "rmToastIn .22s ease",
    }}>
      {toast.msg}
      <style>{`@keyframes rmToastIn{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}`}</style>
    </div>
  );
}

export function Modal({ onClose, children, width = 460 }: { onClose: () => void; children: React.ReactNode; width?: number }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.28)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ ...card, width, maxWidth: "100%", maxHeight: "90vh", overflow: "auto", padding: 22 }}>
        {children}
      </div>
    </div>
  );
}

export function fmtDate(d: string) {
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtWhen(iso: string | Date | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });
}

/** CSV text -> file download in the browser. */
export function downloadCsv(name: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob(["﻿" + rows.map(r => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

"use client";
/* Shared page parts for the admin, so every page is built the same way as the ERP:
   breadcrumb + big title, pastel tiles, one card style, a glass sheet for forms and a step bar. */
import React, { useEffect } from "react";
import { Icon, type IconName } from "./ui";
import "./kit.css";

export function PageHead({ crumb, title, sub, actions }: { crumb?: string; title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="kit-head">
      <div style={{ minWidth: 0 }}>
        {crumb && <div className="kit-crumb">KAP Connect <span aria-hidden="true">›</span> {crumb}</div>}
        <h1 className="kit-title">{title}</h1>
        {sub && <p className="kit-subtitle">{sub}</p>}
      </div>
      {actions && <div className="kit-actions">{actions}</div>}
    </header>
  );
}

export type Tone = "sage" | "coral" | "butter" | "blue" | "lilac" | "teal";

export function Tile({ tone, label, icon, value, sub, onClick, delay = 0, small }: {
  tone: Tone; label: string; icon: IconName; value: React.ReactNode; sub?: React.ReactNode;
  onClick?: () => void; delay?: number; small?: boolean;
}) {
  const inner = (
    <>
      <div className="kit-tile-top">
        <span>{label}</span>
        <span className="kap-tile-ico"><Icon name={icon} size={16} /></span>
      </div>
      <div className={`kit-tile-val${small ? " sm" : ""}`}>{value}</div>
      {sub && <div className="kit-tile-sub">{sub}</div>}
    </>
  );
  const cls = `kap-tile t-${tone} kap-rise kit-tile`;
  const style = { animationDelay: `${delay}s` };
  return onClick
    ? <button type="button" className={cls} style={style} onClick={onClick}>{inner}</button>
    : <div className={cls} style={style}>{inner}</div>;
}

export function Toast({ toast }: { toast: { msg: string; ok: boolean } | null }) {
  if (!toast) return null;
  return (
    <div role="status" className={`kit-toast ${toast.ok ? "ok" : "bad"}`}>
      <span className="kit-toast-dot"><Icon name={toast.ok ? "check" : "x"} size={12} stroke={3} /></span>
      {toast.msg}
    </div>
  );
}

/** A glass sheet over the page, for forms and confirmations. Esc and the backdrop close it. */
export function Sheet({ title, sub, onClose, children, width = 640, footer }: {
  title: React.ReactNode; sub?: React.ReactNode; onClose: () => void; children: React.ReactNode; width?: number; footer?: React.ReactNode;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="kit-veil" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="kit-sheet" role="dialog" aria-modal="true" style={{ maxWidth: width }}>
        <div className="kit-sheet-head">
          <div style={{ minWidth: 0 }}>
            <h2 className="kit-sheet-title">{title}</h2>
            {sub && <p className="kap-sub">{sub}</p>}
          </div>
          <button type="button" className="kit-x" onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button>
        </div>
        <div className="kit-sheet-body">{children}</div>
        {footer && <div className="kit-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Numbered step dots joined by a line that fills as you move on. */
export function Steps({ steps, at }: { steps: string[]; at: number }) {
  const pct = steps.length > 1 ? (at / (steps.length - 1)) * 100 : 0;
  return (
    <ol className="kit-steps" aria-label="Steps">
      <span className="kit-steps-line" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
      {steps.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "on" : ""} aria-current={i === at ? "step" : undefined}>
          <span className="kit-step-dot">{i < at ? <Icon name="check" size={12} stroke={3} /> : i + 1}</span>
          <span className="kit-step-label">{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function Empty({ icon, title, sub, action }: { icon: IconName; title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="kap-card kit-empty">
      <span className="kit-empty-ico"><Icon name={icon} size={22} /></span>
      <p className="kap-h" style={{ marginTop: 12 }}>{title}</p>
      {sub && <p className="kap-sub" style={{ marginTop: 4 }}>{sub}</p>}
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="kit-search">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && <button type="button" onClick={() => onChange("")} aria-label="Clear"><Icon name="x" size={12} /></button>}
    </label>
  );
}

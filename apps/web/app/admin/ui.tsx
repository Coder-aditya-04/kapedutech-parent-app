"use client";
// Shared pieces for the admin portal's ERP look: line icons, count-up
// numbers, the stretchy segmented pill and the tick dial.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const PATHS = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>,
  user: <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
  calendar: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" /></>,
  folder: <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />,
  bars: <path d="M18 20V10M12 20V4M6 20v-6" />,
  pulse: <path d="M22 12h-4l-3 9L9 3l-3 9H2" />,
  qr: <><rect x="3" y="3" width="5" height="5" rx="1" /><rect x="16" y="3" width="5" height="5" rx="1" /><rect x="3" y="16" width="5" height="5" rx="1" /><path d="M21 16h-3a2 2 0 0 0-2 2v3M3 10h4M10 3v4M10 10h.01M14 10h.01" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>,
  lock: <><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  sun: <><circle cx="12" cy="12" r="4.5" /><path d="M12 1.5v2.5M12 20v2.5M4.2 4.2l1.8 1.8M18 18l1.8 1.8M1.5 12H4M20 12h2.5M4.2 19.8 6 18M18 6l1.8-1.8" /></>,
  moon: <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></>,
  menu: <path d="M3 6h18M3 12h18M3 18h18" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  back: <path d="m15 18-6-6 6-6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  phone: <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.18 2 2 0 0 1 4.08 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.1 9.9a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>,
  printer: <><path d="M6 9V2h12v7" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" rx="1" /></>,
  trophy: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  wallet: <><path d="M20 7H5a2 2 0 0 1 0-4h13v4" /><path d="M3 5v14a2 2 0 0 0 2 2h15V7" /><circle cx="16" cy="14" r="1.2" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  trend: <path d="m3 17 6-6 4 4 8-8M15 7h6v6" />,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></>,
  pin: <><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z" /><circle cx="12" cy="10" r="3" /></>,
  spark: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" />,
  upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5M12 3v12" /></>,
  trash: <><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></>,
  clipboard: <><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /></>,
  alert: <><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><path d="M12 9v4M12 17h.01" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, stroke = 2, style }: { name: IconName; size?: number; stroke?: number; style?: React.CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, ...style }}>
      {PATHS[name]}
    </svg>
  );
}

function reduced() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Count up to a number (re-tweens from the last value when it changes). */
export function useCountUp(target: number, ms = 850, decimals = 0) {
  const [v, setV] = useState(0);
  const cur = useRef(0);
  useEffect(() => {
    const from = cur.current;
    const dur = reduced() ? 0 : ms;
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => {
      const k = dur === 0 ? 1 : Math.min(1, (t - t0) / dur);
      const val = from + (target - from) * (1 - Math.pow(1 - k, 3));
      cur.current = val; setV(val);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

export function CountUp({ value, decimals = 0, prefix = "", suffix = "", inr = false }: { value: number; decimals?: number; prefix?: string; suffix?: string; inr?: boolean }) {
  const v = useCountUp(value, 850, decimals);
  const text = inr ? Math.round(v).toLocaleString("en-IN") : decimals ? v.toFixed(decimals) : String(v);
  return <span style={{ fontVariantNumeric: "tabular-nums" }}>{prefix}{text}{suffix}</span>;
}

/** Segmented switch with one stretchy pill (lead edge fast, trail edge slow). */
export function SegPill<T extends string>({ options, value, onChange, label }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const prev = useRef<number | null>(null);
  const [pill, setPill] = useState<{ left: number; right: number; dir: "l" | "r" | "none" } | null>(null);
  const idx = options.findIndex(o => o.value === value);
  useLayoutEffect(() => {
    const box = wrap.current; if (!box) return;
    const measure = () => {
      const el = box.querySelector<HTMLElement>(`[data-seg="${idx}"]`); if (!el) return;
      const c = box.getBoundingClientRect(); const r = el.getBoundingClientRect();
      const left = r.left - c.left + box.scrollLeft; const right = c.width - (left + r.width);
      const dir = prev.current == null ? "none" : left > prev.current ? "r" : left < prev.current ? "l" : "none";
      prev.current = left;
      setPill({ left, right, dir });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [idx, options.length]);
  const fast = "360ms cubic-bezier(.22,1,.36,1)", slow = "560ms cubic-bezier(.65,0,.35,1)";
  const transition = pill?.dir === "r" ? `right ${fast}, left ${slow}` : pill?.dir === "l" ? `left ${fast}, right ${slow}` : "none";
  return (
    <div ref={wrap} className="kap-seg" role="tablist" aria-label={label}>
      {pill && <span className="kap-seg-pill" aria-hidden="true" style={{ left: pill.left, right: pill.right, transition }} />}
      {options.map((o, i) => (
        <button key={o.value} type="button" role="tab" data-seg={i} aria-selected={i === idx}
          className={`kap-seg-btn${i === idx ? " on" : ""}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Rounded so the server and the browser print the same number (no hydration mismatch). */
const rd = (n: number) => Math.round(n * 100) / 100;

/** 40 ticks over a 270 degree sweep that light up one by one; the label is HTML. */
export function TickDial({ pct, size = 112, color = "var(--kap-ok)", children }: { pct: number; size?: number; color?: string; children?: React.ReactNode }) {
  const N = 40;
  const lit = Math.round((Math.max(0, Math.min(100, pct)) / 100) * N);
  const [on, setOn] = useState(0);
  useEffect(() => {
    // Light the ticks one by one (all at once with reduced motion).
    const step = reduced() ? lit : 1;
    let i = 0;
    const t = setInterval(() => { i = Math.min(lit, i + step); setOn(i); if (i >= lit) clearInterval(t); }, 22);
    return () => clearInterval(t);
  }, [lit]);
  const r = size / 2, r1 = r - 4, r2 = r - 13;
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {Array.from({ length: N }, (_, i) => {
          const a = ((-225 + (270 * i) / (N - 1)) * Math.PI) / 180;
          return (
            <line key={i} x1={rd(r + r1 * Math.cos(a))} y1={rd(r + r1 * Math.sin(a))} x2={rd(r + r2 * Math.cos(a))} y2={rd(r + r2 * Math.sin(a))}
              stroke={i < on ? color : "var(--kap-track)"} strokeWidth={3} strokeLinecap="round"
              style={{ transition: "stroke .25s ease" }} />
          );
        })}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        {children}
      </div>
    </div>
  );
}

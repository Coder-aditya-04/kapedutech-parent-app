"use client";

// Student overview: the page shown to parents at PTM. Results, attendance
// and fees on one calm screen in the ERP's look (hero card, pastel glass
// tiles, drawn trend line, stretchy test switch). Read-only.

import { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import QRCode from "qrcode";
import { Icon, CountUp, SegPill, TickDial } from "../../ui";
import { Sheet, Toast } from "../../kit";
import { StudentForm, type FormState } from "../StudentForm";
import { drawIdCard, idCardFileName } from "@/lib/id-card";
import { useAdminMe } from "@/lib/useAdminMe";
import { canEditStudents, canSeeIdCards } from "@/lib/admin-roles";
import "./profile.css";

// ── Types ──────────────────────────────────────────────────────────────────────

type AttendanceRecord = { date: string; markedAt: string };

type TestResult = {
  testName: string;
  testDate: string;
  rank: number | null;
  total: number;
  percentage: number;
  percentile: number | null;
  scores: Record<string, number>;
  subjectMaxes: Record<string, number> | null;
  totalInBatch: number | null;
};

type StudentProfile = {
  id: string;
  name: string;
  enrollmentNo: string;
  batch: string;
  center: string;
  qrCode?: string | null;
  parent: { name: string; phone: string; email: string | null } | null;
  details?: {
    course: string | null; dob: string | null; gender: string | null;
    fatherName: string | null; motherName: string | null;
    studentPhone: string | null; address: string | null;
    fromErp: boolean; erpSyncedAt: string | null;
  };
  attendancePct: number;
  presentDays: number;
  totalWorkingDays: number;
  lastSeen: string | null;
  results: TestResult[];
  attendanceLog: AttendanceRecord[];
  workingDays: string[];
};

type FeeAccount = {
  id: string; program: string | null; rollNumber: string | null; status: string | null;
  totalFee: number; paid: number; balance: number; nextDueDate: string | null;
  refunded: boolean; left: boolean;
  instalments: { n: number; amount: number; dueDate: string | null; paid: boolean }[];
  payments: { amount: number; mode: string | null; date: string | null; type: string | null }[];
};
type FeesState = { status: "loading" } | { status: "off" } | { status: "ok"; accounts: FeeAccount[] };

// ── Helpers ────────────────────────────────────────────────────────────────────

/** Percentage from marks when subject maximums are known (the stored one can be off). */
function realPct(r: TestResult): number {
  const maxes = r.subjectMaxes;
  if (maxes && Object.keys(maxes).length > 0) {
    const totalScore = Object.values(r.scores).reduce((a, b) => a + b, 0);
    const totalMax   = Object.values(maxes).reduce((a, b) => a + b, 0);
    if (totalMax > 0) return Math.round((totalScore / totalMax) * 1000) / 10;
  }
  return r.percentage;
}

const SUBJ_TONES = ["blue", "sage", "lilac", "butter", "coral", "teal"] as const;

function initials(n: string) {
  return n.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
}
function fmtDate(d: string | null, withYear = true) {
  if (!d) return "";
  const x = new Date(d.length === 10 ? d + "T00:00:00" : d);
  return x.toLocaleDateString("en-IN", withYear ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" });
}
function fmtAgo(ts: string | null) {
  if (!ts) return "Not yet";
  const d = Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);
  if (d <= 0) return "Today";
  if (d === 1) return "Yesterday";
  if (d < 7)  return `${d} days ago`;
  return fmtDate(ts, false);
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
}
function fmtDayShort(d: string) {
  return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
function todayIso() { return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); }
function scoreTone(p: number) { return p >= 70 ? "ok" : p >= 50 ? "warn" : "late"; }

// ── Score trend (SVG line that draws in) ───────────────────────────────────────

function TrendChart({ data }: { data: { name: string; date: string; pct: number }[] }) {
  // Drawn at the card's real width so labels keep their size on phones.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => { if (e) setW(Math.max(280, Math.round(e.contentRect.width))); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = W < 480 ? 190 : 210, padX = W < 480 ? 34 : 48, padTop = 30, padBot = 34;
  const lo = Math.max(0, Math.floor((Math.min(...data.map(d => d.pct)) - 12) / 10) * 10);
  const hi = Math.min(100, Math.ceil((Math.max(...data.map(d => d.pct)) + 8) / 10) * 10);
  const x = (i: number) => data.length === 1 ? W / 2 : padX + (i * (W - padX * 2)) / (data.length - 1);
  const y = (v: number) => padTop + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - padTop - padBot);
  const pts = data.map((d, i) => [x(i), y(d.pct)] as const);
  // Smooth line through the points.
  const line = pts.map(([px, py], i) => {
    if (i === 0) return `M${px},${py}`;
    const [qx, qy] = pts[i - 1]!;
    const cx = (qx + px) / 2;
    return `C${cx},${qy} ${cx},${py} ${px},${py}`;
  }).join(" ");
  const area = `${line} L${pts.at(-1)![0]},${H - padBot} L${pts[0]![0]},${H - padBot} Z`;
  const grid = [lo, Math.round((lo + hi) / 2), hi];
  return (
    <div ref={box}>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block", overflow: "visible" }} role="img"
      aria-label={`Score trend: ${data.map(d => `${d.name} ${d.pct}%`).join(", ")}`}>
      <defs>
        <linearGradient id="sp-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--sp-line)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--sp-line)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {grid.map(g => (
        <g key={g}>
          <line x1={padX - 8} x2={W - padX + 8} y1={y(g)} y2={y(g)} stroke="var(--kap-track)" strokeDasharray="3 5" />
          <text x={0} y={y(g) + 4} fontSize="11" fill="var(--admin-text-faint)">{g}</text>
        </g>
      ))}
      <path d={area} fill="url(#sp-area)" className="sp-fade" />
      <path d={line} fill="none" stroke="var(--sp-line)" strokeWidth="3" strokeLinecap="round" className="kap-draw" />
      {pts.map(([px, py], i) => (
        <g key={i} className="sp-dot" style={{ animationDelay: `${0.5 + i * 0.12}s` }}>
          <circle cx={px} cy={py} r="6" fill="var(--admin-bg)" stroke="var(--sp-line)" strokeWidth="3" />
          <text x={px} y={py - 13} textAnchor="middle" fontSize="12.5" fontWeight="800" fill="var(--admin-text)">{data[i]!.pct}%</text>
          <text x={px} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--admin-text-faint)">{fmtDate(data[i]!.date, false)}</text>
        </g>
      ))}
    </svg>
    </div>
  );
}

// ── Attendance calendar ────────────────────────────────────────────────────────

function AttendanceCard({ attendanceLog, workingDays, presentDays, totalWorkingDays }: {
  attendanceLog: AttendanceRecord[]; workingDays: string[]; presentDays: number; totalWorkingDays: number;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const workingSet = useMemo(() => new Set(workingDays), [workingDays]);
  const attMap = useMemo(() => {
    const m = new Map<string, AttendanceRecord[]>();
    for (const rec of attendanceLog) {
      if (!m.has(rec.date)) m.set(rec.date, []);
      m.get(rec.date)!.push(rec);
    }
    return m;
  }, [attendanceLog]);

  // Nine weeks, Monday first, ending this week.
  const { weeks, monthLabels } = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const dow = today.getDay();
    const thisMon = new Date(today); thisMon.setDate(today.getDate() - (dow === 0 ? 6 : dow - 1));
    const start = new Date(thisMon); start.setDate(start.getDate() - 8 * 7);
    const cols: Date[][] = [];
    const cur = new Date(start);
    for (let w = 0; w < 9; w++) {
      const col: Date[] = [];
      for (let d = 0; d < 7; d++) { col.push(new Date(cur)); cur.setDate(cur.getDate() + 1); }
      cols.push(col);
    }
    const labels: { col: number; label: string }[] = [];
    let lastM = -1;
    cols.forEach((col, ci) => {
      const m = col[0]!.getMonth();
      if (m !== lastM) { labels.push({ col: ci, label: col[0]!.toLocaleDateString("en-IN", { month: "short" }) }); lastM = m; }
    });
    return { weeks: cols, monthLabels: labels };
  }, []);

  const recent = useMemo(() => Array.from(attMap.entries()).slice(0, 6), [attMap]);
  const absentDays = Math.max(0, totalWorkingDays - presentDays);
  const now = new Date(); now.setHours(23, 59, 59, 999);
  const DAY_LABELS = ["Mon", "", "Wed", "", "Fri", "", "Sun"];
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const hoverInfo = (() => {
    if (!hovered) return null;
    const recs = attMap.get(hovered) ?? [];
    const isWork = workingSet.has(hovered);
    const isFut = new Date(hovered + "T00:00:00") > now;
    const text = recs.length > 0 ? `Present, in at ${recs.map(r => fmtTime(r.markedAt)).join(", ")}` : isWork && !isFut ? "Absent" : isFut ? "Coming up" : "No class";
    return { day: fmtDayShort(hovered), text, ok: recs.length > 0, late: !recs.length && isWork && !isFut };
  })();

  return (
    <section className="kap-card sp-card sp-att kap-rise" style={{ animationDelay: ".2s" }}>
      <div className="sp-cardhead">
        <div>
          <h2 className="kap-h">Attendance</h2>
          <p className="kap-sub">Last 60 days</p>
        </div>
        <div className="sp-legend">
          <span><i className="sp-c sp-c-ok" />Present</span>
          <span><i className="sp-c sp-c-late" />Absent</span>
          <span><i className="sp-c" />No class</span>
        </div>
      </div>

      <div className="sp-att-body">
        <div>
          <div className="sp-cal">
            <div className="sp-cal-days">
              {DAY_LABELS.map((d, i) => <span key={i}>{d}</span>)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="sp-cal-months">
                {weeks.map((_, wi) => <span key={wi}>{monthLabels.find(m => m.col === wi)?.label ?? ""}</span>)}
              </div>
              <div className="sp-cal-grid">
                {weeks.flatMap((col, wi) => col.map((date, di) => {
                  const ds = iso(date);
                  const isFut = date > now;
                  const isWork = workingSet.has(ds);
                  const ok = (attMap.get(ds) ?? []).length > 0;
                  const cls = isFut ? "fut" : ok ? "ok" : isWork ? "late" : "";
                  return (
                    <span key={`${wi}-${di}`} className={`sp-cell ${cls}`} title={fmtDayShort(ds)}
                      style={{ animationDelay: `${wi * 35 + di * 8}ms` }}
                      onMouseEnter={() => setHovered(ds)} onMouseLeave={() => setHovered(null)} />
                  );
                }))}
              </div>
            </div>
          </div>
          <div className="sp-hover">
            {hoverInfo ? (
              <span className={`kap-tag ${hoverInfo.ok ? "kap-tag-ok" : hoverInfo.late ? "kap-tag-late" : "kap-tag-soft"}`}>
                {hoverInfo.day} · {hoverInfo.text}
              </span>
            ) : (
              <span className="sp-hint">Point at a day to see the time</span>
            )}
          </div>
        </div>

        <div className="sp-att-side">
          <div className="sp-att-nums">
            <div><b className="sp-ok"><CountUp value={presentDays} /></b><span>days present</span></div>
            <div><b className={absentDays > 0 ? "sp-late" : ""}><CountUp value={absentDays} /></b><span>days absent</span></div>
          </div>
          <div className="sp-recent-k">Recent check-ins</div>
          {recent.length === 0 ? (
            <p className="sp-hint" style={{ margin: 0 }}>No check-ins yet</p>
          ) : (
            <ul className="sp-recent">
              {recent.map(([date, recs]) => (
                <li key={date}>
                  <span className="sp-recent-dot" />
                  <span className="sp-recent-day">{fmtDayShort(date)}</span>
                  <span className="sp-recent-time">{recs.map(r => fmtTime(r.markedAt)).join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

// ── Fees (read live from the ERP) ──────────────────────────────────────────────

function FeesCard({ fees }: { fees: FeesState }) {
  const today = todayIso();
  return (
    <section className="kap-card sp-card sp-fees kap-rise" style={{ animationDelay: ".26s" }}>
      <div className="sp-cardhead">
        <div>
          <h2 className="kap-h">Fees</h2>
          <p className="kap-sub">From the ERP</p>
        </div>
        <span className="kap-navico kap-tone-butter" aria-hidden="true"><Icon name="wallet" size={15} /></span>
      </div>

      {fees.status === "loading" && (
        <div style={{ display: "grid", gap: 10 }}>
          <div className="admin-skeleton" style={{ height: 56 }} />
          <div className="admin-skeleton" style={{ height: 12 }} />
          <div className="admin-skeleton" style={{ height: 110 }} />
        </div>
      )}
      {fees.status === "off" && <p className="sp-hint" style={{ margin: 0 }}>Fees can&apos;t be loaded right now.</p>}
      {fees.status === "ok" && fees.accounts.length === 0 && <p className="sp-hint" style={{ margin: 0 }}>No admission found in the ERP for this roll number.</p>}

      {fees.status === "ok" && fees.accounts.map(a => {
        const paidPct = a.totalFee > 0 ? Math.min(100, (a.paid / a.totalFee) * 100) : 0;
        const overdue = !!a.nextDueDate && a.balance > 0 && a.nextDueDate < today;
        return (
          <div key={a.id} className="sp-fee">
            {a.program && <div className="sp-fee-prog">{a.program}</div>}
            <div className="sp-fee-nums">
              <div>
                <span>Paid</span>
                <b className="sp-ok"><CountUp value={a.paid} prefix="₹" inr /></b>
              </div>
              <div style={{ textAlign: "right" }}>
                <span>{a.left ? "Left the course" : a.refunded ? "Refunded" : "Still to pay"}</span>
                <b className={a.balance > 0 ? (overdue ? "sp-late" : "") : "sp-ok"}>{a.balance > 0 ? inr(a.balance) : "Nil"}</b>
              </div>
            </div>
            <div className="sp-bar" aria-label={`${Math.round(paidPct)}% paid`}>
              <span className="kap-growx" style={{ width: `${paidPct}%` }} />
            </div>
            <div className="sp-fee-total">
              <span>{Math.round(paidPct)}% of {inr(a.totalFee)}</span>
              {a.balance > 0 && a.nextDueDate && (
                <span className={`kap-tag ${overdue ? "kap-tag-late" : "kap-tag-warn"}`}>
                  {overdue ? "Overdue since" : "Next due"} {fmtDate(a.nextDueDate, false)}
                </span>
              )}
              {a.balance === 0 && !a.refunded && !a.left && <span className="kap-tag kap-tag-ok"><Icon name="check" size={12} stroke={3} />Fully paid</span>}
            </div>

            {a.instalments.length > 0 && (
              <ul className="sp-inst">
                {a.instalments.map(p => {
                  const late = !p.paid && !!p.dueDate && p.dueDate < today;
                  return (
                    <li key={p.n}>
                      <span className={`sp-inst-n ${p.paid ? "ok" : late ? "late" : ""}`}>
                        {p.paid ? <Icon name="check" size={12} stroke={3} /> : p.n}
                      </span>
                      <span className="sp-inst-l">Instalment {p.n}<small>{p.dueDate ? fmtDate(p.dueDate) : "No date"}</small></span>
                      <span className="sp-inst-a">{inr(p.amount)}</span>
                      <span className={`kap-tag ${p.paid ? "kap-tag-ok" : late ? "kap-tag-late" : "kap-tag-soft"}`}>{p.paid ? "Paid" : late ? "Overdue" : "Due"}</span>
                    </li>
                  );
                })}
              </ul>
            )}

            {a.instalments.length === 0 && a.payments.length > 0 && (
              <ul className="sp-inst">
                {a.payments.slice(0, 4).map((p, i) => (
                  <li key={i}>
                    <span className="sp-inst-n ok"><Icon name="check" size={12} stroke={3} /></span>
                    <span className="sp-inst-l">{p.mode ?? "Payment"}<small>{p.date ? fmtDate(p.date) : ""}</small></span>
                    <span className="sp-inst-a">{inr(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

// ── Test results (stretchy switch + full list) ────────────────────────────────

function TestsCard({ results }: { results: TestResult[] }) {
  const recent = results.slice(0, 5);
  const [pick, setPick] = useState<string>(recent[0] ? `${recent[0].testName}|${recent[0].testDate}` : "");
  const r = results.find(x => `${x.testName}|${x.testDate}` === pick) ?? results[0];
  if (!r) return null;
  const pct = realPct(r);
  const entries = Object.entries(r.scores);
  const maxes = r.subjectMaxes;
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const maxTotal = maxes ? Object.values(maxes).reduce((s, v) => s + v, 0) : null;
  const tone = scoreTone(pct);

  return (
    <section className="kap-card sp-card kap-rise" style={{ animationDelay: ".3s" }}>
      <div className="sp-cardhead sp-wrap">
        <div>
          <h2 className="kap-h">Test results</h2>
          <p className="kap-sub">{results.length} test{results.length !== 1 ? "s" : ""} taken</p>
        </div>
        {recent.length > 1 && (
          <SegPill label="Choose a test" value={pick} onChange={setPick}
            options={recent.map(t => ({ value: `${t.testName}|${t.testDate}`, label: t.testName }))} />
        )}
      </div>

      <div className="sp-test" key={pick}>
        <div className="sp-test-score">
          <TickDial pct={pct} size={136} color={`var(--kap-${tone})`}>
            <span className="sp-dial-n"><CountUp value={pct} decimals={1} /><small>%</small></span>
            <span className="sp-dial-k">{maxTotal != null ? `${total} / ${maxTotal}` : `${r.total} marks`}</span>
          </TickDial>
          <div className="sp-test-meta">
            <div className="sp-test-name">{r.testName}</div>
            <div className="kap-sub">{fmtDate(r.testDate)}</div>
            <div className="sp-test-chips">
              {r.rank != null && (
                <span className="sp-chip"><Icon name="trophy" size={14} /><b>Rank {r.rank}</b>{r.totalInBatch ? <> of {r.totalInBatch}</> : null}</span>
              )}
              {r.percentile != null && (
                <span className="sp-chip"><Icon name="target" size={14} /><b>{r.percentile}</b> percentile</span>
              )}
            </div>
          </div>
        </div>

        <div className="sp-subjects">
          {entries.map(([subj, score], i) => {
            const max = maxes?.[subj] ?? null;
            const p = max ? Math.min(100, (score / max) * 100) : null;
            return (
              <div key={subj} className="sp-subj">
                <div className="sp-subj-top">
                  <span>{subj}</span>
                  <b>{score}{max != null && <small> / {max}</small>}</b>
                </div>
                <div className="sp-bar thin">
                  <span className={`kap-growx sp-tone-${SUBJ_TONES[i % SUBJ_TONES.length]}`}
                    style={{ width: `${p ?? 100}%`, animationDelay: `${0.15 + i * 0.07}s`, opacity: p == null ? 0.35 : 1 }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {results.length > 1 && (
        <div className="sp-table-wrap">
          <table className="sp-table">
            <thead>
              <tr><th>Test</th><th className="sp-hide-sm">Date</th><th className="num">Score</th><th className="num">Rank</th><th className="num">Percentile</th></tr>
            </thead>
            <tbody>
              {results.map(t => {
                const p = realPct(t);
                const k = `${t.testName}|${t.testDate}`;
                return (
                  <tr key={k} className={k === pick ? "on" : ""} onClick={() => setPick(k)}>
                    <td className="sp-t-name">{t.testName}</td>
                    <td className="sp-hide-sm">{fmtDate(t.testDate)}</td>
                    <td className="num"><span className={`kap-tag kap-tag-${scoreTone(p)}`}>{p.toFixed(1)}%</span></td>
                    <td className="num">{t.rank != null ? <>#{t.rank}{t.totalInBatch ? <small> / {t.totalInBatch}</small> : null}</> : "—"}</td>
                    <td className="num">{t.percentile ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ── Loading skeleton ──────────────────────────────────────────────────────────

function LoadingSkeleton() {
  return (
    <div className="sp-page">
      <div className="admin-skeleton" style={{ height: 34, width: 220, borderRadius: 999, marginBottom: 18 }} />
      <div className="admin-skeleton" style={{ height: 168, borderRadius: 28, marginBottom: 16 }} />
      <div className="sp-kpis" style={{ marginBottom: 16 }}>
        {[1, 2, 3, 4].map(i => <div key={i} className="admin-skeleton" style={{ height: 150, borderRadius: 24 }} />)}
      </div>
      <div className="sp-row">
        <div className="admin-skeleton" style={{ height: 300, borderRadius: 24 }} />
        <div className="admin-skeleton" style={{ height: 300, borderRadius: 24 }} />
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function StudentProfilePage() {
  const params    = useParams();
  const router    = useRouter();
  const studentId = params["id"] as string;
  const me = useAdminMe();
  const canEdit = !!me && canEditStudents(me.role);
  const canCards = !!me && canSeeIdCards(me.role);

  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [fees, setFees] = useState<FeesState>({ status: "loading" });
  const [photoOk, setPhotoOk] = useState(true);
  const [editForm, setEditForm] = useState<FormState | null>(null);
  const [editBatches, setEditBatches] = useState<{ id: string; name: string; center?: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [reload, setReload] = useState(0);

  function showToast(msg: string, ok: boolean) { setToast({ msg, ok }); setTimeout(() => setToast(null), 3500); }

  function openEdit() {
    if (!profile) return;
    setEditForm({
      name: profile.name, enrollmentNo: profile.enrollmentNo, batch: profile.batch, center: profile.center || "College Road",
      parentName: profile.parent?.name ?? "", parentPhone: profile.parent?.phone ?? "", parentEmail: profile.parent?.email ?? "",
    });
    fetch("/api/admin/batches").then(r => r.ok ? r.json() : []).then(setEditBatches).catch(() => {});
  }

  async function saveEdit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editForm) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/students/${studentId}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...editForm, parentEmail: editForm.parentEmail || undefined }),
      });
      if (res.ok) { setEditForm(null); showToast("Details saved", true); setReload(n => n + 1); }
      else showToast((await res.json()).message ?? "Could not save", false);
    } catch { showToast("No internet connection", false); }
    setSaving(false);
  }

  async function downloadQr() {
    if (!profile) return;
    const url = await QRCode.toDataURL(profile.qrCode || `${profile.id}:${profile.enrollmentNo}`, { width: 520, margin: 2, color: { dark: "#13304F", light: "#ffffff" } });
    const a = document.createElement("a"); a.href = url; a.download = `QR_${profile.enrollmentNo}_${profile.name.replace(/\s+/g, "_")}.png`; a.click();
  }

  async function downloadCard() {
    if (!profile) return;
    const card = { id: profile.id, name: profile.name, enrollmentNo: profile.enrollmentNo, batch: profile.batch, center: profile.center,
      qrCode: profile.qrCode || `${profile.id}:${profile.enrollmentNo}`, course: profile.details?.course, dob: profile.details?.dob,
      fatherName: profile.details?.fatherName, parent: profile.parent };
    const a = document.createElement("a"); a.href = await drawIdCard(card, `/api/admin/students/${profile.id}/photo`); a.download = idCardFileName(card); a.click();
  }

  useEffect(() => {
    fetch(`/api/admin/students/${studentId}/profile`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { setProfile(d); setLoading(false); })
      .catch(() => setLoading(false));
    fetch(`/api/admin/students/${studentId}/fees`)
      .then(r => r.ok ? r.json() : null)
      .then((d: { available?: boolean; accounts?: FeeAccount[] } | null) =>
        setFees(d?.available ? { status: "ok", accounts: d.accounts ?? [] } : { status: "off" }))
      .catch(() => setFees({ status: "off" }));
  }, [studentId, reload]);

  // Subject averages as a share of the maximum (marks when no maximum is known).
  const subjectAvgs = useMemo(() => {
    if (!profile) return [];
    const tot: Record<string, { sum: number; max: number; cnt: number; hasMax: boolean }> = {};
    for (const r of profile.results) for (const [s, v] of Object.entries(r.scores)) {
      const m = r.subjectMaxes?.[s];
      tot[s] ??= { sum: 0, max: 0, cnt: 0, hasMax: true };
      tot[s].sum += v; tot[s].cnt++;
      if (m) tot[s].max += m; else tot[s].hasMax = false;
    }
    return Object.entries(tot)
      .map(([subject, d]) => ({
        subject,
        pct: d.hasMax && d.max > 0 ? Math.round((d.sum / d.max) * 100) : null,
        avg: Math.round(d.sum / d.cnt),
      }))
      .sort((a, b) => (b.pct ?? b.avg) - (a.pct ?? a.avg));
  }, [profile]);

  const trendData = useMemo(() => {
    if (!profile) return [];
    return [...profile.results].reverse().slice(-8).map(r => ({ name: r.testName, date: r.testDate, pct: realPct(r) }));
  }, [profile]);

  if (loading) return <LoadingSkeleton />;

  if (!profile) return (
    <div className="sp-page">
      <button className="kap-btn kap-btn-line" onClick={() => router.back()}><Icon name="back" size={15} />Back</button>
      <div className="kap-card" style={{ textAlign: "center", padding: "72px 24px", marginTop: 24 }}>
        <span className="kap-navico kap-tone-blue" style={{ width: 48, height: 48, borderRadius: 16 }}><Icon name="user" size={22} /></span>
        <p className="kap-h" style={{ marginTop: 14 }}>Student not found</p>
        <p className="kap-sub">This profile doesn&apos;t exist or was deleted.</p>
      </div>
    </div>
  );

  const results = profile.results;
  const avgScore = results.length ? Math.round((results.reduce((s, r) => s + realPct(r), 0) / results.length) * 10) / 10 : null;
  const best = results.reduce<TestResult | null>((b, r) => r.rank != null && (b?.rank == null || r.rank < b.rank) ? r : b, null);
  const latest = results[0] ?? null;
  const prev = results[1] ?? null;
  const change = latest && prev ? Math.round((realPct(latest) - realPct(prev)) * 10) / 10 : null;
  const att = profile.attendancePct;
  const attTone = att >= 75 ? "ok" : att >= 50 ? "warn" : "late";

  const feeTotals = fees.status === "ok" && fees.accounts.length > 0
    ? fees.accounts.reduce((t, a) => ({ paid: t.paid + a.paid, total: t.total + a.totalFee, balance: t.balance + a.balance, next: t.next ?? a.nextDueDate }), { paid: 0, total: 0, balance: 0, next: null as string | null })
    : null;

  const d = profile.details;
  const detailRows = d ? ([
    ["Course", d.course], ["Date of birth", d.dob ? fmtDate(d.dob) : null], ["Gender", d.gender],
    ["Father", d.fatherName], ["Mother", d.motherName], ["Student phone", d.studentPhone], ["Address", d.address],
  ].filter(([, v]) => v) as [string, string][]) : [];

  return (
    <div className="sp-page">
      {/* Top bar */}
      <div className="sp-top kap-noprint">
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
          <button className="kap-btn kap-btn-line" onClick={() => router.back()} aria-label="Back"><Icon name="back" size={15} />Back</button>
          <nav className="sp-crumb" aria-label="Breadcrumb">
            <Link href="/admin/students">Students</Link><Icon name="chevron" size={13} /><span>{profile.name}</span>
          </nav>
        </div>
        <div className="sp-top-acts">
          {canEdit && <button type="button" className="kap-btn kap-btn-line" onClick={openEdit}><Icon name="edit" size={15} />Edit details</button>}
          {canCards && <button type="button" className="kap-btn kap-btn-line" onClick={downloadQr}><Icon name="qr" size={15} />QR</button>}
          {canCards && <button type="button" className="kap-btn kap-btn-line" onClick={downloadCard}><Icon name="user" size={15} />ID card</button>}
          <button type="button" className="kap-btn kap-btn-ink" onClick={() => window.print()}><Icon name="printer" size={15} />Print report</button>
        </div>
      </div>
      <Toast toast={toast} />
      {editForm && (
        <Sheet title={`Edit ${profile.name}`} sub={profile.details?.fromErp ? "This student comes from the ERP. Change the name and roll number in the ERP too." : undefined} onClose={() => setEditForm(null)} width={600}>
          <form onSubmit={saveEdit}>
            <StudentForm values={editForm} onChange={(k, v) => setEditForm(p => p && ({ ...p, [k]: v }))} batches={editBatches.filter(b => !b.center || b.center === editForm.center)} />
            <div className="st-form-foot">
              <button type="button" className="kap-btn kap-btn-line" onClick={() => setEditForm(null)}>Cancel</button>
              <button type="submit" className="kap-btn kap-btn-ink" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
            </div>
          </form>
        </Sheet>
      )}

      {/* Hero: who, and the latest test */}
      <section className="kap-hero sp-hero kap-rise">
        <div className="sp-hero-who">
          <div className="sp-avatar">
            {photoOk ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/admin/students/${profile.id}/photo`} alt="" onError={() => setPhotoOk(false)} />
            ) : initials(profile.name)}
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="sp-name">{profile.name}</h1>
            <div className="sp-hero-chips">
              <span>Roll {profile.enrollmentNo}</span>
              <span>{profile.batch}</span>
              <span><Icon name="pin" size={12} />{profile.center}</span>
              {d?.course && <span>{d.course}</span>}
            </div>
          </div>
        </div>
        {latest && (
          <div className="sp-hero-latest">
            <span className="sp-hero-k">Latest test</span>
            <span className="sp-hero-test">{latest.testName}</span>
            <div className="sp-hero-big">
              <CountUp value={realPct(latest)} decimals={1} /><small>%</small>
            </div>
            <div className="sp-hero-sub">
              {latest.rank != null && <span>Rank {latest.rank}{latest.totalInBatch ? ` of ${latest.totalInBatch}` : ""}</span>}
              {change != null && (
                <span className={`sp-delta ${change >= 0 ? "up" : "down"}`}>
                  <Icon name="trend" size={13} style={change < 0 ? { transform: "scaleY(-1)" } : undefined} />
                  {change >= 0 ? "+" : ""}{change}% vs last test
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      {/* KPI tiles */}
      <div className="sp-kpis">
        <div className="kap-tile t-sage sp-kpi kap-rise" style={{ animationDelay: ".05s" }}>
          <div className="sp-kpi-k"><Icon name="calendar" size={15} style={{ opacity: .85 }} />Attendance</div>
          <div className="sp-kpi-row">
            <TickDial pct={att} size={92} color={`var(--kap-${attTone})`}>
              <span className="sp-dial-n sm"><CountUp value={att} /><small>%</small></span>
            </TickDial>
            <div className="sp-kpi-side">
              <b>{profile.presentDays} of {profile.totalWorkingDays}</b>
              <span>days present</span>
              <span className="sp-kpi-foot">Last seen {fmtAgo(profile.lastSeen).toLowerCase()}</span>
            </div>
          </div>
        </div>

        <div className="kap-tile t-blue sp-kpi kap-rise" style={{ animationDelay: ".1s" }}>
          <div className="sp-kpi-k"><Icon name="bars" size={15} style={{ opacity: .85 }} />Average score</div>
          <div className="sp-kpi-n">{avgScore != null ? <><CountUp value={avgScore} decimals={1} /><small>%</small></> : "—"}</div>
          <div className="sp-kpi-foot">{results.length ? `Across ${results.length} test${results.length !== 1 ? "s" : ""}` : "No tests yet"}</div>
        </div>

        <div className="kap-tile t-lilac sp-kpi kap-rise" style={{ animationDelay: ".15s" }}>
          <div className="sp-kpi-k"><Icon name="trophy" size={15} style={{ opacity: .85 }} />Best rank</div>
          <div className="sp-kpi-n">{best?.rank != null ? <><small>#</small><CountUp value={best.rank} /></> : "—"}</div>
          <div className="sp-kpi-foot">{best ? `${best.testName}${best.totalInBatch ? ` · of ${best.totalInBatch}` : ""}` : "No ranks yet"}</div>
        </div>

        <div className={`kap-tile ${feeTotals && feeTotals.balance > 0 && feeTotals.next && feeTotals.next < todayIso() ? "t-coral" : "t-butter"} sp-kpi kap-rise`} style={{ animationDelay: ".2s" }}>
          <div className="sp-kpi-k"><Icon name="wallet" size={15} style={{ opacity: .85 }} />Fees paid</div>
          {fees.status === "loading" ? (
            <div className="admin-skeleton" style={{ height: 40, width: "70%", marginTop: 8 }} />
          ) : feeTotals ? (
            <>
              <div className="sp-kpi-n sm"><CountUp value={feeTotals.paid} prefix="₹" inr /></div>
              <div className="sp-kpi-foot">{feeTotals.balance > 0 ? `${inr(feeTotals.balance)} left of ${inr(feeTotals.total)}` : `All ${inr(feeTotals.total)} paid`}</div>
            </>
          ) : (
            <>
              <div className="sp-kpi-n sm">—</div>
              <div className="sp-kpi-foot">{fees.status === "off" ? "Can't reach the ERP" : "Not found in the ERP"}</div>
            </>
          )}
        </div>
      </div>

      {/* Trend + subjects */}
      {results.length > 0 && (
        <div className="sp-row">
          <section className="kap-card sp-card kap-rise" style={{ animationDelay: ".12s" }}>
            <div className="sp-cardhead">
              <div>
                <h2 className="kap-h">Score trend</h2>
                <p className="kap-sub">Percentage in each test, oldest to newest</p>
              </div>
              {change != null && (
                <span className={`kap-tag ${change >= 0 ? "kap-tag-ok" : "kap-tag-late"}`}>
                  {change >= 0 ? "Improving" : "Dipped"} {change >= 0 ? "+" : ""}{change}%
                </span>
              )}
            </div>
            {trendData.length > 1 ? (
              <TrendChart data={trendData} />
            ) : (
              <div className="sp-one">
                <b>{trendData[0]?.pct.toFixed(1)}%</b>
                <span>{trendData[0]?.name}</span>
                <small>The trend line appears after the second test.</small>
              </div>
            )}
          </section>

          <section className="kap-card sp-card kap-rise" style={{ animationDelay: ".16s" }}>
            <div className="sp-cardhead">
              <div>
                <h2 className="kap-h">Subjects</h2>
                <p className="kap-sub">Average across all tests</p>
              </div>
            </div>
            <div className="sp-subjects">
              {subjectAvgs.map((s, i) => {
                const tag = subjectAvgs.length > 1 && i === 0 ? "Strongest" : subjectAvgs.length > 1 && i === subjectAvgs.length - 1 ? "Needs work" : null;
                return (
                  <div key={s.subject} className="sp-subj">
                    <div className="sp-subj-top">
                      <span>{s.subject}{tag && <em className={`kap-tag ${i === 0 ? "kap-tag-ok" : "kap-tag-warn"}`}>{tag}</em>}</span>
                      <b>{s.pct != null ? `${s.pct}%` : `${s.avg} avg`}</b>
                    </div>
                    <div className="sp-bar">
                      <span className={`kap-growx sp-tone-${SUBJ_TONES[i % SUBJ_TONES.length]}`} style={{ width: `${s.pct ?? 100}%`, animationDelay: `${0.2 + i * 0.08}s` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Attendance + fees */}
      <div className="sp-row">
        <AttendanceCard
          attendanceLog={profile.attendanceLog ?? []}
          workingDays={profile.workingDays ?? []}
          presentDays={profile.presentDays}
          totalWorkingDays={profile.totalWorkingDays}
        />
        <FeesCard fees={fees} />
      </div>

      {/* Tests */}
      {results.length > 0 ? (
        <TestsCard results={results} />
      ) : (
        <section className="kap-card sp-card sp-empty">
          <span className="kap-navico kap-tone-lilac" style={{ width: 48, height: 48, borderRadius: 16 }}><Icon name="trophy" size={22} /></span>
          <p className="kap-h" style={{ marginTop: 12 }}>No results yet</p>
          <p className="kap-sub">Upload test results on the Results page and they show here.</p>
        </section>
      )}

      {/* Parent + details */}
      <section className="kap-card sp-card sp-people kap-rise" style={{ animationDelay: ".34s" }}>
        <div className="sp-cardhead">
          <div>
            <h2 className="kap-h">Family and details</h2>
            {d?.fromErp && <p className="kap-sub">From the ERP admission</p>}
          </div>
        </div>
        <div className="sp-people-grid">
          {profile.parent && (
            <div className="sp-parent">
              <span className="kap-navico kap-tone-blue" aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 14 }}><Icon name="user" size={18} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="sp-parent-name">{profile.parent.name}</div>
                <div className="kap-sub">Parent</div>
              </div>
              <div className="sp-parent-acts kap-noprint">
                <a className="sp-roundbtn sp-call" href={`tel:${profile.parent.phone}`} aria-label={`Call ${profile.parent.name}`}><Icon name="phone" size={15} /></a>
                {profile.parent.email && <a className="sp-roundbtn" href={`mailto:${profile.parent.email}`} aria-label="Email"><Icon name="mail" size={15} /></a>}
              </div>
              <div className="sp-parent-contact">
                <span>{profile.parent.phone}</span>
                {profile.parent.email && <span>{profile.parent.email}</span>}
              </div>
            </div>
          )}
          <dl className="sp-details">
            {detailRows.map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
        </div>
      </section>
    </div>
  );
}

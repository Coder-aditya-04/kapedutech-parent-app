"use client";
import React, { useEffect, useState, useCallback, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { usePolling } from "@/lib/usePolling";
import { Icon, CountUp, SegPill, TickDial } from "../ui";
import { PageHead, Tile, Toast, Sheet, Steps, Empty, Search } from "../kit";
import "./results.css";
import Link from "next/link";
import { useAdminMe } from "@/lib/useAdminMe";
import { canManageResults } from "@/lib/admin-roles";

type Student = { id: string; name: string; enrollmentNo: string; batch: string };
type TestMeta = { testName: string; testDate: string; count: number };
type ParsedRow = { rank: number; name: string; enrollmentNo: string; scores: Record<string, number>; total: number; percentage: number };
type TestResultRow = {
  id: string; testName: string; testDate: string; rank: number | null;
  totalInBatch: number | null; scores: Record<string, number>; total: number;
  percentage: number; percentile: number | null; subjectMaxes?: Record<string, number> | null;
  student: { name: string; enrollmentNo: string; batch: string };
};

function parsePdfPaste(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines = text.trim().split("\n").filter(l => l.trim());
  if (lines.length < 2) return { headers: [], rows: [] };
  const strategies = [
    { fn: (l: string) => l.split("\t").map(v => v.trim()) },
    { fn: (l: string) => l.split(/\s{2,}/).map(v => v.trim()) },
    { fn: (l: string) => l.split(/\s{3,}/).map(v => v.trim()) },
    { fn: (l: string) => l.split(/\s{4,}/).map(v => v.trim()) },
  ];
  let bestFn = strategies[0].fn;
  let bestScore = 0;
  for (const s of strategies) {
    const counts = lines.map(l => s.fn(l).length);
    const headerCount = counts[0];
    if (headerCount <= 1) continue;
    const matching = counts.filter(c => c === headerCount).length;
    const score = (matching / counts.length) * headerCount;
    if (score > bestScore) { bestScore = score; bestFn = s.fn; }
  }
  const headers = bestFn(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const rows = lines.slice(1).map(line => {
    const vals = bestFn(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = vals[i]?.trim() ?? ""; });
    return obj;
  }).filter(r => Object.values(r).some(v => v));
  return { headers, rows };
}

function parseCSV(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines = text.trim().split("\n").filter(l => l.trim());
  if (lines.length < 2) return { headers: [], rows: [] };
  const headers = lines[0].split(",").map(h => h.replace(/^"|"$/g, "").trim().toLowerCase().replace(/[^a-z0-9]/g, ""));
  const rows = lines.slice(1).map(line => {
    const vals = line.split(",").map(v => v.replace(/^"|"$/g, "").trim());
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = vals[i] ?? ""; });
    return obj;
  });
  return { headers, rows };
}

const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  new Date(d).toLocaleDateString("en-IN", opts);

/** A short, calm label for the kind of test, read from its name. */
function testKind(name: string): { label: string; tone: string } {
  const l = name.toLowerCase();
  if (l.includes("minor")) return { label: "Minor", tone: "sage" };
  if (l.includes("major")) return { label: "Major", tone: "blue" };
  if (l.includes("crt")) return { label: "CRT", tone: "lilac" };
  if (l.includes("mock")) return { label: "Mock", tone: "coral" };
  if (l.includes("unit")) return { label: "Unit", tone: "teal" };
  return { label: "Test", tone: "butter" };
}

function scoreTag(pct: number) {
  if (pct >= 70) return "kap-tag-ok";
  if (pct >= 40) return "kap-tag-warn";
  return "kap-tag-late";
}

const MEDAL = ["#D9A030", "#8C97A8", "#C27A4A"];
const SUBJECT_TONES = ["#5B83E0", "#3BA7A4", "#D9A030", "#D9719E", "#8C74D6", "#E07B5C"];
const BUCKETS = [
  { label: "Below 40", lo: 0, hi: 40, color: "#D9654A" },
  { label: "40–50", lo: 40, hi: 50, color: "#E08A5C" },
  { label: "50–60", lo: 50, hi: 60, color: "#D9A030" },
  { label: "60–70", lo: 60, hi: 70, color: "#9DAE4A" },
  { label: "70–80", lo: 70, hi: 80, color: "#5FA36E" },
  { label: "80+", lo: 80, hi: 101, color: "#2F8A57" },
];

/** How the class scored: one soft column per score band, count on top, class average marked. */
function ScoreSpread({ rows, avg }: { rows: TestResultRow[]; avg: number }) {
  const counts = BUCKETS.map(b => rows.filter(r => r.percentage >= b.lo && r.percentage < b.hi).length);
  const max = Math.max(1, ...counts);
  const avgIdx = BUCKETS.findIndex(b => avg >= b.lo && avg < b.hi);
  return (
    <div className="rs-spread" role="img" aria-label={`Score spread: ${BUCKETS.map((b, i) => `${b.label} ${counts[i]}`).join(", ")}`}>
      {BUCKETS.map((b, i) => {
        const h = counts[i] === 0 ? 0 : Math.max(6, (counts[i] / max) * 84);
        return (
          <div key={b.label} className="rs-spread-col">
            <div className="rs-spread-well">
              <span className="rs-spread-n" style={{ bottom: `calc(${h}% + 6px)` }}>{counts[i]}</span>
              <span className="rs-spread-bar kap-grow" style={{ height: `${h}%`, background: b.color, animationDelay: `${0.06 * i}s` }} />
            </div>
            <span className={`rs-spread-lbl${i === avgIdx ? " avg" : ""}`} title={i === avgIdx ? "Class average is in this band" : undefined}>{b.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function AnalyticsView({ test, center, onBack }: { test: TestMeta; center: string; onBack: () => void }) {
  const me = useAdminMe();
  const canManage = !!me && canManageResults(me.role);
  const [results, setResults] = useState<TestResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterBatch, setFilterBatch] = useState("All");
  const [editing, setEditing] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [editToast, setEditToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [q, setQ] = useState("");

  function showEditToast(msg: string, ok: boolean) { setEditToast({ msg, ok }); setTimeout(() => setEditToast(null), 3000); }

  useEffect(() => {
    setLoading(true);
    setFilterBatch("All");
    const cp = center !== "All" ? `&center=${encodeURIComponent(center)}` : "";
    fetch(`/api/admin/results/test/${encodeURIComponent(test.testName)}?date=${test.testDate}${cp}`)
      .then(r => r.ok ? r.json() : [])
      .then((data: TestResultRow[]) => { setResults(data); setLoading(false); })
      .catch(() => setLoading(false));
  }, [test.testName, test.testDate, center]);

  async function handleRemoveStudent(id: string, name: string) {
    setRemovingId(id);
    try {
      const res = await fetch(`/api/admin/results/entry/${id}`, { method: "DELETE" });
      if (res.ok) { setResults(prev => prev.filter(r => r.id !== id)); showEditToast(`Removed ${name}`, true); }
      else showEditToast("Could not remove", false);
    } catch { showEditToast("No internet connection", false); }
    setRemovingId(null);
  }

  const kind = testKind(test.testName);
  const top = (
    <div className="rs-topbar">
      <button type="button" className="kap-btn kap-btn-line" onClick={onBack}><Icon name="back" size={14} /> All tests</button>
      <span className="kit-crumb" style={{ margin: 0 }}>KAP Connect <span aria-hidden="true">›</span> Results <span aria-hidden="true">›</span> {test.testName}</span>
    </div>
  );

  if (loading) return (
    <div>{top}
      <div className="rs-skel" style={{ height: 150 }} />
      <div className="kit-grid4" style={{ marginTop: 16 }}>{[0, 1, 2, 3].map(i => <div key={i} className="rs-skel" style={{ height: 120 }} />)}</div>
    </div>
  );
  if (!results.length) return <div>{top}<Empty icon="bars" title="No results in this test" sub="Nobody from this centre is in this test." /></div>;

  const batches = ["All", ...Array.from(new Set(results.map(r => r.student.batch))).sort()];
  const filteredResults = filterBatch === "All" ? results : results.filter(r => r.student.batch === filterBatch);
  const subjects = Array.from(new Set(filteredResults.flatMap(r => Object.keys(r.scores))));
  const maxes = (results.find(r => r.subjectMaxes)?.subjectMaxes ?? {}) as Record<string, number>;
  const n = filteredResults.length;

  const subjectRows = subjects.map((s, i) => {
    const marks = filteredResults.map(r => r.scores[s]).filter((v): v is number => typeof v === "number");
    const avg = marks.length ? marks.reduce((a, v) => a + v, 0) / marks.length : 0;
    const best = marks.length ? Math.max(...marks) : 0;
    const out = maxes[s] || Math.max(best, 1);
    return { s, avg, best, out, pct: Math.max(0, Math.min(100, (avg / out) * 100)), color: SUBJECT_TONES[i % SUBJECT_TONES.length], hasMax: !!maxes[s] };
  });
  const weakest = subjectRows.length > 1 ? subjectRows.reduce((a, b) => (b.pct < a.pct ? b : a)) : null;

  const sortedResults = [...filteredResults].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
  const topper = sortedResults[0];
  const avg = filteredResults.reduce((a, r) => a + r.percentage, 0) / n;
  const avgTotal = Math.round(filteredResults.reduce((a, r) => a + r.total, 0) / n);
  const above60 = filteredResults.filter(r => r.percentage >= 60).length;
  const below40 = sortedResults.filter(r => r.percentage < 40);
  const needle = q.trim().toLowerCase();
  const shown = needle ? sortedResults.filter(r => r.student.name.toLowerCase().includes(needle) || r.student.enrollmentNo.includes(needle)) : sortedResults;

  return (
    <div>
      <Toast toast={editToast} />
      {top}

      {/* Hero: the test and the class average */}
      <section className="kap-hero kap-rise rs-hero">
        <div style={{ minWidth: 0 }}>
          <span className="rs-hero-chip">{kind.label} test</span>
          <h1 className="rs-hero-title">{test.testName}</h1>
          <p className="rs-hero-meta">{fmtDate(test.testDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · {results.length} students{center !== "All" ? ` · ${center}` : ""}</p>
        </div>
        <div className="rs-hero-dial">
          <TickDial pct={avg} size={124} color="#FFFFFF">
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 26, fontWeight: 800, color: "#fff", letterSpacing: "-0.03em", lineHeight: 1 }}><CountUp value={avg} decimals={1} suffix="%" /></div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,.75)", marginTop: 4 }}>class average</div>
            </div>
          </TickDial>
        </div>
      </section>

      <div className="kit-bar">
        {batches.length > 2 && <SegPill label="Batch" value={filterBatch} onChange={setFilterBatch} options={batches.map(b => ({ value: b, label: b === "All" ? "All batches" : b }))} />}
        <span className="grow" />
        {canManage && <button type="button" className={`kap-btn ${editing ? "kap-btn-ink" : "kap-btn-line"}`} onClick={() => setEditing(e => !e)} aria-pressed={editing}>
          <Icon name={editing ? "check" : "edit"} size={14} /> {editing ? "Done" : "Edit list"}
        </button>}
      </div>

      <div className="kit-grid4">
        <Tile tone="butter" icon="trophy" label="Topper" small value={topper.student.name} sub={`${topper.percentage.toFixed(1)}% · ${topper.total} marks`} />
        <Tile tone="blue" icon="target" label="Class average" value={<CountUp value={avg} decimals={1} suffix="%" />} sub={`${avgTotal} marks on average`} delay={0.05} />
        <Tile tone="sage" icon="trend" label="Scored 60% or more" value={<CountUp value={above60} />} sub={`${Math.round((above60 / n) * 100)}% of ${n} students`} delay={0.1} />
        <Tile tone={below40.length ? "coral" : "teal"} icon="alert" label="Below 40%" value={<CountUp value={below40.length} />} sub={below40.length ? "Talk to these parents first" : "Nobody below 40% 🎉"} delay={0.15} />
      </div>

      <div className="rs-two">
        <section className="kap-card rs-card kap-rise" style={{ animationDelay: ".1s" }}>
          <div className="rs-card-head">
            <div><h2 className="kap-h">How the class scored</h2><p className="kap-sub">Students in each score band</p></div>
            <span className="rs-spread-key"><i />Class average band</span>
          </div>
          <ScoreSpread rows={filteredResults} avg={avg} />
        </section>

        <section className="kap-card rs-card kap-rise" style={{ animationDelay: ".15s" }}>
          <div className="rs-card-head">
            <div><h2 className="kap-h">Subjects</h2><p className="kap-sub">Class average{Object.keys(maxes).length ? " out of full marks" : ", against the best score"}</p></div>
            {weakest && <span className="kap-tag kap-tag-late">Needs work: {weakest.s}</span>}
          </div>
          <div className="rs-subjects">
            {subjectRows.map((r, i) => (
              <div key={r.s} className="rs-subj">
                <div className="rs-subj-top">
                  <span className="rs-subj-name"><i style={{ background: r.color }} />{r.s}</span>
                  <span className="rs-subj-val"><b>{Math.round(r.avg)}</b> / {r.out}</span>
                </div>
                <div className="rs-track"><span className="kap-growx" style={{ width: `${r.pct}%`, background: r.color, animationDelay: `${0.08 * i}s` }} /></div>
                <div className="rs-subj-foot"><span>{Math.round(r.pct)}%</span><span>Best {r.best}</span></div>
              </div>
            ))}
            {subjectRows.length === 0 && <p className="kap-sub">No subject marks in this test.</p>}
          </div>
        </section>
      </div>

      {below40.length > 0 && (
        <section className="kap-card rs-card rs-attn kap-rise">
          <div className="rs-card-head">
            <div><h2 className="kap-h">Talk to these parents first</h2><p className="kap-sub">{below40.length} student{below40.length !== 1 ? "s" : ""} scored below 40%</p></div>
          </div>
          <div className="rs-attn-list">
            {below40.map(r => (
              <span key={r.id} className="rs-attn-chip"><b>{r.student.name}</b><span>{r.percentage.toFixed(1)}%</span></span>
            ))}
          </div>
        </section>
      )}

      <section className="kap-card rs-card kap-rise" style={{ animationDelay: ".2s" }}>
        <div className="rs-card-head">
          <div>
            <h2 className="kap-h">Rank list{filterBatch !== "All" ? ` · ${filterBatch}` : ""}</h2>
            <p className="kap-sub">{editing ? "Tap the bin to take a student out of this result" : `${n} students, best first`}</p>
          </div>
          <Search value={q} onChange={setQ} placeholder="Find a student" />
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="kit-table rs-table">
            <thead>
              <tr>
                <th>Rank</th><th>Student</th><th className="rs-hide-sm">Batch</th>
                {subjects.map(s => <th key={s} className="num rs-hide-sm">{s}</th>)}
                <th className="num">Total</th><th className="num">Score</th><th className="num rs-hide-sm">Percentile</th>
                {editing && <th />}
              </tr>
            </thead>
            <tbody>
              {shown.map(r => {
                const place = sortedResults.indexOf(r);
                return (
                  <tr key={r.id}>
                    <td><span className="rs-rank" style={place < 3 ? { background: MEDAL[place], color: "#fff", boxShadow: "none" } : undefined}>{r.rank ?? "–"}</span></td>
                    <td><div className="rs-name">{r.student.name}</div><div className="rs-roll">{r.student.enrollmentNo}</div></td>
                    <td className="rs-hide-sm" style={{ color: "var(--admin-text-muted)" }}>{r.student.batch}</td>
                    {subjects.map(s => <td key={s} className="num rs-hide-sm">{r.scores[s] ?? "–"}</td>)}
                    <td className="num" style={{ fontWeight: 800 }}>{r.total}</td>
                    <td className="num"><span className={`kap-tag ${scoreTag(r.percentage)}`}>{r.percentage.toFixed(1)}%</span></td>
                    <td className="num rs-hide-sm" style={{ color: "var(--admin-text-muted)" }}>{r.percentile !== null ? r.percentile : "–"}</td>
                    {canManage && editing && (
                      <td className="num">
                        <button type="button" className="kit-iconbtn" onClick={() => handleRemoveStudent(r.id, r.student.name)} disabled={removingId === r.id} aria-label={`Remove ${r.student.name}`} title="Remove from this result">
                          <Icon name="trash" size={15} />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {shown.length === 0 && <tr><td colSpan={99} style={{ textAlign: "center", color: "var(--admin-text-faint)", padding: 28 }}>No student matches “{q}”.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

const CENTERS = ["All", "College Road", "Nashik Road"];
const STEPS = ["Test", "Add marks", "Columns", "Check"];

function ResultsPageInner() {
  const me = useAdminMe();
  // Faculty / counsellor logins only view results; the server refuses uploads too.
  const canManage = !!me && canManageResults(me.role);
  // Rank lists made with the result maker (published ones; every role may print them).
  const [sheets, setSheets] = useState<{ id: string; name: string; testDate: string }[]>([]);
  useEffect(() => {
    fetch("/api/admin/results/sheet").then(res => (res.ok ? res.json() : [])).then(setSheets).catch(() => {});
  }, []);
  const searchParams = useSearchParams();
  const [students, setStudents] = useState<Student[]>([]);
  const [tests, setTests] = useState<TestMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [tab, setTab] = useState<"paste" | "csv">("paste");
  const [selectedTest, setSelectedTest] = useState<TestMeta | null>(null);
  const [center, setCenter] = useState("All");
  const [q, setQ] = useState("");
  const [step, setStep] = useState(0);
  const [fileName, setFileName] = useState("");

  const [testName, setTestName] = useState("");
  const [testDate, setTestDate] = useState(new Date().toISOString().slice(0, 10));
  const [pasteText, setPasteText] = useState("");
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mappings, setMappings] = useState<{
    nameCol: string; rankCol: string; enrollmentCol: string; totalCol: string;
    subjects: { label: string; col: string; max: number }[];
  }>({ nameCol: "", rankCol: "", enrollmentCol: "", totalCol: "", subjects: [] });
  const [parsed, setParsed] = useState<ParsedRow[]>([]);
  const [preview, setPreview] = useState<{ studentId: string; name: string; rank: number; total: number; percentage: number; scores: Record<string, number> }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TestMeta | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);

  const load = useCallback(async () => {
    const cp = center !== "All" ? `?center=${encodeURIComponent(center)}` : "";
    const [sRes, tRes] = await Promise.all([
      fetch(`/api/admin/students${cp}`),
      fetch(`/api/admin/results/tests${cp}`),
    ]);
    if (sRes.ok) setStudents(await sRes.json());
    if (tRes.ok) setTests(await tRes.json());
    setLoading(false);
  }, [center]);

  useEffect(() => { load(); }, [load]);

  usePolling(load, 30000);

  useEffect(() => {
    const qTest = searchParams.get("test");
    const qDate = searchParams.get("date");
    if (!qTest || !qDate || tests.length === 0) return;
    const found = tests.find(t => t.testName === qTest && t.testDate === qDate);
    if (found) setSelectedTest(found);
  }, [searchParams, tests]);

  function showToast(msg: string, ok: boolean) { setToast({ msg, ok }); setTimeout(() => setToast(null), 4000); }

  function autoDetect(hdrs: string[]) {
    const find = (keys: string[]) => hdrs.find(h => keys.some(k => h.includes(k))) ?? "";
    const subjects: { label: string; col: string; max: number }[] = [];
    const subjectKeywords = ["physics", "chemistry", "botany", "zoology", "biology", "maths", "math", "english"];
    hdrs.forEach(h => {
      const match = subjectKeywords.find(k => h.includes(k));
      if (match) subjects.push({ label: match.charAt(0).toUpperCase() + match.slice(1), col: h, max: 100 });
    });
    setMappings({ nameCol: find(["name"]), rankCol: find(["rank"]), enrollmentCol: find(["roll", "enrollment", "rollno"]), totalCol: find(["total"]), subjects });
  }

  function handleParsePaste(): boolean {
    if (!pasteText.trim()) { showToast("Paste the table first", false); return false; }
    const { headers: hdrs, rows: r } = parsePdfPaste(pasteText);
    if (!hdrs.length) { showToast("Could not read that table. Copy it again from the PDF.", false); return false; }
    setHeaders(hdrs); setRows(r); autoDetect(hdrs);
    showToast(`Read ${r.length} rows`, true);
    return true;
  }

  function handleCSVFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const { headers: hdrs, rows: r } = parseCSV(ev.target?.result as string);
      if (!r.length) { showToast("That CSV is empty or not readable", false); return; }
      setFileName(file.name);
      setHeaders(hdrs); setRows(r); autoDetect(hdrs);
      showToast(`Read ${r.length} rows`, true);
      setStep(2);
    };
    reader.readAsText(file);
  }

  function buildPreview(): number {
    if (!mappings.nameCol || !mappings.rankCol || !mappings.totalCol) { showToast("Pick the Name, Rank and Total columns first", false); return 0; }
    const parsedRows: ParsedRow[] = rows.map(row => {
      const scores: Record<string, number> = {};
      for (const sub of mappings.subjects) {
        if (sub.label && sub.col) scores[sub.label] = parseFloat(row[sub.col] ?? "0") || 0;
      }
      const total = parseFloat(row[mappings.totalCol] ?? "0") || 0;
      const maxMarks = mappings.subjects.length > 0
        ? mappings.subjects.reduce((s, sub) => s + (sub.max || 100), 0)
        : 300;
      const percentage = parseFloat(((total / maxMarks) * 100).toFixed(2));
      return { rank: parseInt(row[mappings.rankCol] ?? "0") || 0, name: row[mappings.nameCol] ?? "", enrollmentNo: mappings.enrollmentCol ? (row[mappings.enrollmentCol] ?? "") : "", scores, total, percentage };
    }).filter(r => r.name && r.rank > 0);
    setParsed(parsedRows);
    const matched = parsedRows.map(r => {
      // Enrollment number takes strict priority — name match is only a fallback when no enrollment is present
      const student = r.enrollmentNo
        ? (students.find(s => s.enrollmentNo === r.enrollmentNo) ?? students.find(s => s.name.toLowerCase().trim() === r.name.toLowerCase().trim()))
        : students.find(s => s.name.toLowerCase().trim() === r.name.toLowerCase().trim());
      return student ? { studentId: student.id, name: r.name, rank: r.rank, total: r.total, percentage: r.percentage, scores: r.scores } : null;
    }).filter(Boolean) as typeof preview;
    setPreview(matched);
    if (matched.length === 0) showToast("Nobody matched. Roll numbers or names must match KAP Connect.", false);
    return matched.length;
  }

  async function handleDeleteTest() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/results/test/${encodeURIComponent(deleteTarget.testName)}?date=${deleteTarget.testDate}`, { method: "DELETE" });
      const d = await res.json();
      if (res.ok) { showToast(d.message, true); setDeleteTarget(null); load(); }
      else showToast(d.message ?? "Could not delete", false);
    } catch { showToast("No internet connection", false); }
    setDeleting(false);
  }

  async function handleUpload() {
    if (!testName.trim() || !preview.length) { showToast("Add the test name and check the list first", false); return; }
    setUploading(true);
    try {
      const res = await fetch("/api/admin/results", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          testName: testName.trim(), testDate,
          subjectMaxes: mappings.subjects.reduce<Record<string, number>>((m, s) => { if (s.label) m[s.label] = s.max || 100; return m; }, {}),
          results: preview.map(r => ({ studentId: r.studentId, rank: r.rank, totalInBatch: parsed.length, scores: r.scores, total: r.total, percentage: r.percentage })),
        }),
      });
      const d = await res.json();
      if (res.ok) {
        showToast(d.message, true);
        setTestName(""); setPasteText(""); setRows([]); setHeaders([]); setPreview([]); setParsed([]); setFileName(""); setStep(0);
        setShowUploadModal(false); load();
      }
      else showToast(d.message ?? "Upload failed", false);
    } catch { showToast("No internet connection", false); }
    setUploading(false);
  }

  const closeUpload = useCallback(() => setShowUploadModal(false), []);
  const closeDelete = useCallback(() => setDeleteTarget(null), []);

  const unmatched = useMemo(
    () => parsed.filter(p => !preview.some(m => m.rank === p.rank && m.name === p.name)),
    [parsed, preview],
  );

  if (selectedTest) return (
    <div className="admin-page">
      <Toast toast={toast} />
      <AnalyticsView test={selectedTest} center={center} onBack={() => setSelectedTest(null)} />
    </div>
  );

  // ── Upload wizard ────────────────────────────────────────────────────────
  function next() {
    if (step === 0) { if (!testName.trim()) { showToast("Give the test a name", false); return; } setStep(1); }
    else if (step === 1) {
      if (tab === "paste") { if (handleParsePaste()) setStep(2); }
      else if (headers.length) setStep(2);
      else showToast("Choose the CSV file first", false);
    }
    else if (step === 2) { if (buildPreview() > 0) setStep(3); }
    else handleUpload();
  }

  const colSelect = (key: "nameCol" | "rankCol" | "enrollmentCol" | "totalCol", label: string, need: boolean) => (
    <label className="kit-field">
      <span>{label}{need ? "" : " (optional)"}</span>
      <select className="kit-input" value={mappings[key]} onChange={e => setMappings(m => ({ ...m, [key]: e.target.value }))}>
        <option value="">Choose a column</option>
        {headers.map(h => <option key={h} value={h}>{h}</option>)}
      </select>
    </label>
  );

  const wizard = showUploadModal && (
    <Sheet
      title="Upload a result"
      sub="Parents see it in the app as soon as you upload."
      onClose={closeUpload}
      width={720}
      footer={<>
        {step > 0 && <button type="button" className="kap-btn kap-btn-line" onClick={() => setStep(s => s - 1)}><Icon name="back" size={14} /> Back</button>}
        <span style={{ flex: 1 }} />
        <button type="button" className="kap-btn kap-btn-ink" onClick={next} disabled={uploading}>
          {step === 3 ? (uploading ? "Uploading…" : <>Upload for {preview.length} students <Icon name="upload" size={14} /></>) : <>Next <Icon name="arrow" size={14} /></>}
        </button>
      </>}
    >
      <Steps steps={STEPS} at={step} />
      <div key={step} className="rs-pane">
        {step === 0 && (
          <div className="rs-form2">
            <label className="kit-field"><span>Test name</span>
              <input className="kit-input" value={testName} onChange={e => setTestName(e.target.value)} placeholder="e.g. Minor Test 08" autoFocus onKeyDown={e => { if (e.key === "Enter") next(); }} />
            </label>
            <label className="kit-field"><span>Test date</span>
              <input className="kit-input" type="date" value={testDate} onChange={e => setTestDate(e.target.value)} />
            </label>
          </div>
        )}

        {step === 1 && (
          <>
            <div style={{ marginBottom: 14 }}>
              <SegPill label="How to add marks" value={tab} onChange={setTab} options={[{ value: "paste", label: "Paste from PDF" }, { value: "csv", label: "CSV file" }]} />
            </div>
            {tab === "paste" ? (
              <label className="kit-field">
                <span>Open the result PDF, select the whole table, copy it and paste here</span>
                <textarea className="kit-input" rows={8} value={pasteText} onChange={e => setPasteText(e.target.value)}
                  placeholder={"Rank\tRoll No\tName\tPhysics\tChemistry\tTotal\n1\t110260012\tPranay Jagtap\t86\t116\t512"} />
              </label>
            ) : (
              <label className="rs-drop">
                <input type="file" accept=".csv" onChange={handleCSVFile} />
                <span className="rs-drop-ico"><Icon name={fileName ? "check" : "file"} size={20} /></span>
                <b>{fileName || "Choose the CSV file"}</b>
                <span>{fileName ? `${rows.length} rows read` : "The export from the result sheet"}</span>
              </label>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <p className="kap-sub" style={{ margin: "0 0 14px" }}>We picked the columns we could recognise in your {rows.length} rows. Check them.</p>
            <div className="rs-form2">
              {colSelect("nameCol", "Student name", true)}
              {colSelect("enrollmentCol", "Roll number", false)}
              {colSelect("rankCol", "Rank", true)}
              {colSelect("totalCol", "Total marks", true)}
            </div>
            <div className="rs-subhead">
              <h3 className="kap-h" style={{ fontSize: 14 }}>Subjects</h3>
              <button type="button" className="kap-btn kap-btn-line" style={{ padding: "6px 12px" }} onClick={() => setMappings(m => ({ ...m, subjects: [...m.subjects, { label: "", col: "", max: 100 }] }))}>Add subject</button>
            </div>
            {mappings.subjects.length === 0 && <p className="kap-sub">No subject columns found. Add them if you want subject marks shown.</p>}
            {mappings.subjects.map((sub, i) => (
              <div key={i} className="rs-subjrow">
                <input className="kit-input" placeholder="Subject (e.g. Physics)" value={sub.label} aria-label="Subject name" onChange={e => setMappings(m => { const s = [...m.subjects]; s[i] = { ...s[i], label: e.target.value }; return { ...m, subjects: s }; })} />
                <select className="kit-input" value={sub.col} aria-label="Column" onChange={e => setMappings(m => { const s = [...m.subjects]; s[i] = { ...s[i], col: e.target.value }; return { ...m, subjects: s }; })}>
                  <option value="">Column</option>
                  {headers.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
                <input className="kit-input" type="number" min={1} placeholder="Out of" aria-label="Full marks" value={sub.max || ""} onChange={e => setMappings(m => { const s = [...m.subjects]; s[i] = { ...s[i], max: parseInt(e.target.value) || 100 }; return { ...m, subjects: s }; })} />
                <button type="button" className="kit-iconbtn" aria-label="Remove subject" onClick={() => setMappings(m => ({ ...m, subjects: m.subjects.filter((_, j) => j !== i) }))}><Icon name="x" size={14} /></button>
              </div>
            ))}
          </>
        )}

        {step === 3 && (
          <>
            <div className="rs-check">
              <div className="rs-check-big"><span className="kap-pop">{preview.length}</span><small>of {parsed.length} students matched</small></div>
              <div className="rs-check-meta">
                <span className="kap-tag kap-tag-soft"><Icon name="file" size={12} /> {testName}</span>
                <span className="kap-tag kap-tag-soft"><Icon name="calendar" size={12} /> {fmtDate(testDate)}</span>
                {unmatched.length > 0 ? <span className="kap-tag kap-tag-warn">{unmatched.length} not found</span> : <span className="kap-tag kap-tag-ok">Everyone found</span>}
              </div>
            </div>
            {unmatched.length > 0 && (
              <div className="rs-unmatched">
                <b>Not in KAP Connect, will be left out:</b>
                <div>{unmatched.slice(0, 12).map((u, i) => <span key={i}>{u.name}</span>)}{unmatched.length > 12 && <span>+{unmatched.length - 12} more</span>}</div>
              </div>
            )}
            <table className="kit-table" style={{ marginTop: 10 }}>
              <thead><tr><th>Rank</th><th>Student</th><th className="num">Total</th><th className="num">Score</th></tr></thead>
              <tbody>
                {preview.slice(0, 8).map((r, i) => (
                  <tr key={i}><td>{r.rank}</td><td style={{ fontWeight: 700 }}>{r.name}</td><td className="num">{r.total}</td><td className="num"><span className={`kap-tag ${scoreTag(r.percentage)}`}>{r.percentage.toFixed(1)}%</span></td></tr>
                ))}
              </tbody>
            </table>
            {preview.length > 8 && <p className="kap-sub" style={{ marginTop: 8 }}>and {preview.length - 8} more</p>}
          </>
        )}
      </div>
    </Sheet>
  );

  const deleteSheet = deleteTarget && (
    <Sheet title="Delete this test?" onClose={closeDelete} width={440}
      footer={<>
        <button type="button" className="kap-btn kap-btn-line" onClick={closeDelete}>Keep it</button>
        <button type="button" className="kap-btn" style={{ background: "var(--kap-late)", color: "#fff" }} onClick={handleDeleteTest} disabled={deleting}>
          <Icon name="trash" size={14} /> {deleting ? "Deleting…" : "Delete test"}
        </button>
      </>}>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--admin-text-muted)" }}>
        <b style={{ color: "var(--admin-text)" }}>{deleteTarget.testName}</b> on {fmtDate(deleteTarget.testDate)} has {deleteTarget.count} student results.
        Deleting removes them for good, and parents will no longer see this test.
      </p>
    </Sheet>
  );

  // ── Test list ────────────────────────────────────────────────────────────
  const needle = q.trim().toLowerCase();
  const shownTests = needle ? tests.filter(t => t.testName.toLowerCase().includes(needle)) : tests;
  const groups: { month: string; items: TestMeta[] }[] = [];
  for (const t of shownTests) {
    const month = fmtDate(t.testDate, { month: "long", year: "numeric" });
    const g = groups[groups.length - 1];
    if (g && g.month === month) g.items.push(t); else groups.push({ month, items: [t] });
  }
  const marks = tests.reduce((a, t) => a + t.count, 0);
  const latest = tests[0];

  return (
    <div className="admin-page">
      <Toast toast={toast} />
      {deleteSheet}
      {wizard}

      <PageHead crumb="Results" title="Results" sub={canManage ? "Make results from the OMR export, or upload a finished sheet" : "Test results and how every class did"}
        actions={canManage ? <>
          <Link href="/admin/results/maker" className="kap-btn kap-btn-ink"><Icon name="trophy" size={14} /> Result maker</Link>
          <button type="button" className="kap-btn kap-btn-line" onClick={() => setShowUploadModal(true)}><Icon name="upload" size={14} /> Upload result</button>
        </> : undefined} />

      {sheets.length > 0 && (
        <div className="kit-bar" style={{ flexWrap: "wrap", gap: 8 }}>
          <span style={{ fontWeight: 700, color: "var(--admin-text)", fontSize: 14, marginRight: 4 }}>Rank lists</span>
          {sheets.slice(0, 12).map(t => (
            <a key={t.id} href={`/admin/results/print/${t.id}`} target="_blank" rel="noreferrer" className="kap-btn kap-btn-line">
              <Icon name="printer" size={14} /> {t.name} <small style={{ opacity: 0.6 }}>{fmtDate(t.testDate, { day: "numeric", month: "short" })}</small>
            </a>
          ))}
        </div>
      )}

      <div className="kit-grid3">
        <Tile tone="lilac" icon="bars" label="Tests uploaded" value={loading ? "—" : <CountUp value={tests.length} />} sub={center === "All" ? "Both centres" : center} />
        <Tile tone="blue" icon="users" label="Marks entered" value={loading ? "—" : <CountUp value={marks} />} sub="Student results across all tests" delay={0.05} />
        <Tile tone="butter" icon="clock" label="Latest test" small value={latest ? latest.testName : "—"} sub={latest ? `${fmtDate(latest.testDate)} · ${latest.count} students` : "Nothing uploaded yet"} delay={0.1}
          onClick={latest ? () => setSelectedTest(latest) : undefined} />
      </div>

      <div className="kit-bar">
        <SegPill label="Centre" value={center} onChange={setCenter} options={CENTERS.map(c => ({ value: c, label: c === "All" ? "All centres" : c }))} />
        <span className="grow" />
        <Search value={q} onChange={setQ} placeholder="Find a test" />
      </div>

      {loading ? (
        <div className="kap-card" style={{ padding: 18 }}>{[0, 1, 2, 3].map(i => <div key={i} className="rs-skel" style={{ height: 58, marginBottom: 8 }} />)}</div>
      ) : tests.length === 0 ? (
        <Empty icon="clipboard" title="No tests uploaded yet" sub="Upload your first result and parents will see it in the app."
          action={canManage ? <button type="button" className="kap-btn kap-btn-ink" onClick={() => setShowUploadModal(true)}><Icon name="upload" size={14} /> Upload result</button> : undefined} />
      ) : shownTests.length === 0 ? (
        <Empty icon="bars" title={`No test matches “${q}”`} />
      ) : (
        <div className="rs-groups">
          {groups.map((g, gi) => (
            <section key={g.month} className="kap-rise" style={{ animationDelay: `${0.04 * gi}s` }}>
              <h2 className="rs-month">{g.month}<span>{g.items.length} test{g.items.length !== 1 ? "s" : ""}</span></h2>
              <div className="kap-card rs-list">
                {g.items.map(t => {
                  const k = testKind(t.testName);
                  return (
                    <div key={t.testName + t.testDate} className="rs-row">
                      <button type="button" className="rs-row-main" onClick={() => setSelectedTest(t)}>
                        <span className={`rs-date tone-${k.tone}`}>
                          <b>{fmtDate(t.testDate, { day: "numeric" })}</b>
                          <small>{fmtDate(t.testDate, { month: "short" })}</small>
                        </span>
                        <span className="rs-row-text">
                          <span className="rs-row-name">{t.testName}</span>
                          <span className="rs-row-sub">{fmtDate(t.testDate, { weekday: "long" })} · {k.label} test</span>
                        </span>
                        <span className="rs-row-count"><b>{t.count}</b> students</span>
                        <span className="rs-row-go">Open <Icon name="chevron" size={14} /></span>
                      </button>
                      {canManage && <button type="button" className="kit-iconbtn" onClick={() => setDeleteTarget(t)} aria-label={`Delete ${t.testName}`} title="Delete test">
                        <Icon name="trash" size={15} />
                      </button>}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ResultsPage() {
  return (
    <Suspense>
      <ResultsPageInner />
    </Suspense>
  );
}

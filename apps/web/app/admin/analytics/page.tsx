"use client";
import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Icon, CountUp, SegPill, TickDial } from "../ui";
import { PageHead, Tile } from "../kit";
import "../results/results.css";
import "./analytics.css";

type Student = { id: string; name: string; batch: string; center: string };
type AttRecord = { studentId: string; type: "PUNCH_IN" | "PUNCH_OUT"; markedAt: string; student: Student };
type BatchAnalytics = { id: string; name: string; totalStudents: number; avgAttendancePct: number };
type TestMeta = { testName: string; testDate: string; count: number };
type TestResult = { studentId: string; scores: Record<string, number>; student: { name: string; enrollmentNo: string; batch: string; center: string } };
type SparkPoint = { date: string; label: string; cr: number; nr: number; total: number };

const CR_COLOR = "#4FA572";
const NR_COLOR = "#5B83E0";

function attColor(p: number) { return p >= 75 ? "var(--kap-ok)" : p >= 50 ? "#D9A030" : "var(--kap-late)"; }

/** Two soft columns per day, one per centre; the number shows on hover and for today. */
function DayPairs({ data, max }: { data: SparkPoint[]; max: number }) {
  return (
    <div className="an-pairs" role="img" aria-label={data.map(d => `${d.label}: College Road ${d.cr}, Nashik Road ${d.nr}`).join("; ")}>
      {data.map((d, i) => {
        const today = i === data.length - 1;
        return (
          <div key={d.date} className={`an-day${today ? " today" : ""}`}>
            <div className="an-day-bars">
              {([["cr", d.cr, CR_COLOR], ["nr", d.nr, NR_COLOR]] as const).map(([k, v, c], j) => (
                <span key={k} className="an-col">
                  <span className="an-col-n">{v}</span>
                  <span className="an-col-bar kap-grow" style={{ height: `${v === 0 ? 0 : Math.max(4, (v / max) * 86)}%`, background: c, animationDelay: `${0.03 * i + 0.05 * j}s` }} />
                </span>
              ))}
            </div>
            <span className="an-day-lbl">{today ? "Today" : d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function AnalyticsPage() {
  const router = useRouter();
  const [students, setStudents] = useState<Student[]>([]);
  const [todayRecords, setTodayRecords] = useState<AttRecord[]>([]);
  const [batches, setBatches] = useState<BatchAnalytics[]>([]);
  const [tests, setTests] = useState<TestMeta[]>([]);
  const [testResults, setTestResults] = useState<TestResult[]>([]);
  const [sparkData, setSparkData] = useState<SparkPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<7 | 14>(7);
  const [selectedTest, setSelectedTest] = useState("");
  const [selectedBatch, setSelectedBatch] = useState("All");
  const [rankCenter, setRankCenter] = useState("All");
  const [rankBatches, setRankBatches] = useState<BatchAnalytics[]>([]);

  const load = useCallback(async () => {
    try {
      const [sRes, aRes, bRes, tRes] = await Promise.all([
        fetch("/api/admin/students"),
        fetch("/api/admin/attendance/today"),
        fetch("/api/admin/batches/analytics"),
        fetch("/api/admin/results/tests"),
      ]);
      const stu: Student[] = sRes.ok ? await sRes.json() : [];
      const att: AttRecord[] = aRes.ok ? await aRes.json() : [];
      const bat: BatchAnalytics[] = bRes.ok ? await bRes.json() : [];
      const tst: TestMeta[] = tRes.ok ? await tRes.json() : [];
      setStudents(stu);
      setTodayRecords(att);
      setBatches(bat);
      setTests(tst);
      if (tst.length > 0) setSelectedTest(`${tst[0].testName}|||${tst[0].testDate}`);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Batch ranking filtered by center
  useEffect(() => {
    const cp = rankCenter !== "All" ? `?center=${encodeURIComponent(rankCenter)}` : "";
    fetch(`/api/admin/batches/analytics${cp}`)
      .then(r => r.ok ? r.json() : [])
      .then((b: BatchAnalytics[]) => setRankBatches(b))
      .catch(() => {});
  }, [rankCenter]);

  // Fetch center-split sparkline data
  useEffect(() => {
    async function fetchSpark() {
      const days = Array.from({ length: range }, (_, i) => {
        const d = new Date(); d.setDate(d.getDate() - (range - 1 - i));
        return {
          date: d.toISOString().slice(0, 10),
          label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
        };
      });
      try {
        const results = await Promise.all(days.map(async ({ date, label }) => {
          const [rAll, rCR, rNR] = await Promise.all([
            fetch(`/api/admin/attendance/date?date=${date}`).then(r => r.ok ? r.json() : []),
            fetch(`/api/admin/attendance/date?date=${date}&center=College+Road`).then(r => r.ok ? r.json() : []),
            fetch(`/api/admin/attendance/date?date=${date}&center=Nashik+Road`).then(r => r.ok ? r.json() : []),
          ]);
          const count = (recs: AttRecord[]) => new Set(recs.filter(r => r.type === "PUNCH_IN").map(r => r.studentId)).size;
          return { date, label, total: count(rAll), cr: count(rCR), nr: count(rNR) };
        }));
        setSparkData(results);
      } catch {}
    }
    fetchSpark();
  }, [range]);

  // Fetch test results when selected test changes
  useEffect(() => {
    if (!selectedTest) return;
    const [name, date] = selectedTest.split("|||");
    fetch(`/api/admin/results/test/${encodeURIComponent(name)}?date=${date}`)
      .then(r => r.ok ? r.json() : [])
      .then((res: TestResult[]) => setTestResults(res))
      .catch(() => {});
  }, [selectedTest]);

  /* ── Derived ── */
  const presentIds = new Set(todayRecords.filter(r => r.type === "PUNCH_IN").map(r => r.studentId));
  const completedIds = new Set([...presentIds].filter(id => todayRecords.some(r => r.studentId === id && r.type === "PUNCH_OUT")));
  const inProgressCount = presentIds.size - completedIds.size;
  const absentCount = Math.max(students.length - presentIds.size, 0);

  const crStudents = students.filter(s => s.center === "College Road");
  const nrStudents = students.filter(s => s.center === "Nashik Road");
  const crPresent = todayRecords.filter(r => r.type === "PUNCH_IN" && crStudents.some(s => s.id === r.studentId)).length;
  const nrPresent = todayRecords.filter(r => r.type === "PUNCH_IN" && nrStudents.some(s => s.id === r.studentId)).length;

  // Subject averages, filtered by batch
  const filteredResults = selectedBatch === "All"
    ? testResults
    : testResults.filter(r => r.student?.batch === selectedBatch);

  const allBatches = ["All", ...Array.from(new Set(testResults.map(r => r.student?.batch).filter(Boolean)))];

  const sortedRankBatches = [...(rankBatches.length > 0 ? rankBatches : batches)]
    .filter(b => b.totalStudents > 0)
    .sort((a, b) => b.avgAttendancePct - a.avgAttendancePct);

  const subjectAvgs = filteredResults.length > 0
    ? (() => {
        const COLORS = ["#5B83E0", "#3BA7A4", "#D9A030", "#D9719E", "#8C74D6", "#E07B5C"];
        const subs = Object.keys(filteredResults[0]?.scores ?? {});
        return subs.map((s, i) => ({
          subject: s,
          avg: Math.round(filteredResults.reduce((a, r) => a + (r.scores[s] ?? 0), 0) / filteredResults.length),
          fill: COLORS[i % COLORS.length],
        }));
      })()
    : [];

  const sparkMax = sparkData.length > 0 ? Math.max(...sparkData.map(d => Math.max(d.cr, d.nr)), 1) : 10;
  const presentPct = students.length ? Math.round(presentIds.size / students.length * 100) : 0;
  const punchIns = todayRecords.filter(r => r.type === "PUNCH_IN");
  const hourOf = (r: AttRecord) => new Date(r.markedAt).getHours();
  const arrivals = [
    { label: "On time", sub: "before 9 AM", value: punchIns.filter(r => hourOf(r) < 9).length, color: "var(--kap-ok)" },
    { label: "Late", sub: "9 to 10 AM", value: punchIns.filter(r => hourOf(r) >= 9 && hourOf(r) < 10).length, color: "#D9A030" },
    { label: "Very late", sub: "after 10 AM", value: punchIns.filter(r => hourOf(r) >= 10).length, color: "var(--kap-late)" },
  ];
  const health = [
    { label: "On track", value: batches.filter(b => b.avgAttendancePct >= 75).length, color: "var(--kap-ok)" },
    { label: "Watch", value: batches.filter(b => b.avgAttendancePct >= 50 && b.avgAttendancePct < 75).length, color: "#D9A030" },
    { label: "Low", value: batches.filter(b => b.avgAttendancePct < 50).length, color: "var(--kap-late)" },
  ];
  const testLabel = (v: string) => { const [n, d] = v.split("|||"); return `${n} · ${new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`; };
  const dateStr = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="admin-page">
      <PageHead crumb="Analytics" title="Analytics" sub={`${dateStr} · ${students.length} students`}
        actions={<SegPill label="Range" value={String(range)} onChange={v => setRange(Number(v) as 7 | 14)} options={[{ value: "7", label: "Last 7 days" }, { value: "14", label: "Last 14 days" }]} />} />

      <div className="kit-grid4">
        <Tile tone="sage" icon="pin" label="College Road today" value={loading ? "—" : <CountUp value={crPresent} />} sub={`of ${crStudents.length} · ${crStudents.length ? Math.round(crPresent / crStudents.length * 100) : 0}% here`} />
        <Tile tone="blue" icon="pin" label="Nashik Road today" value={loading ? "—" : <CountUp value={nrPresent} />} sub={`of ${nrStudents.length} · ${nrStudents.length ? Math.round(nrPresent / nrStudents.length * 100) : 0}% here`} delay={0.05} />
        <Tile tone="teal" icon="check" label="Stayed full day" value={loading ? "—" : <CountUp value={completedIds.size} />} sub={`${inProgressCount} still in class`} delay={0.1} />
        <Tile tone={absentCount ? "coral" : "butter"} icon="alert" label="Absent today" value={loading ? "—" : <CountUp value={absentCount} />} sub={absentCount ? "No punch-in yet" : "Everyone is here 🎉"} delay={0.15} />
      </div>

      <div className="an-row an-row-main">
        <section className="kap-card rs-card kap-rise" style={{ animationDelay: ".1s" }}>
          <div className="rs-card-head">
            <div><h2 className="kap-h">Students present each day</h2><p className="kap-sub">Both centres, last {range} days</p></div>
            <div className="an-legend"><span><i style={{ background: CR_COLOR }} />College Road</span><span><i style={{ background: NR_COLOR }} />Nashik Road</span></div>
          </div>
          {sparkData.length > 0 ? (
            <>
              <DayPairs data={sparkData} max={sparkMax} />
              <div className="an-sum">
                {[
                  { label: "College Road average", value: Math.round(sparkData.reduce((a, d) => a + d.cr, 0) / sparkData.length), color: CR_COLOR },
                  { label: "College Road best day", value: Math.max(...sparkData.map(d => d.cr)), color: CR_COLOR },
                  { label: "Nashik Road average", value: Math.round(sparkData.reduce((a, d) => a + d.nr, 0) / sparkData.length), color: NR_COLOR },
                  { label: "Nashik Road best day", value: Math.max(...sparkData.map(d => d.nr)), color: NR_COLOR },
                ].map(s => (
                  <div key={s.label}><b style={{ color: s.color }}>{s.value}</b><span>{s.label}</span></div>
                ))}
              </div>
            </>
          ) : <div className="rs-skel" style={{ height: 230 }} />}
        </section>

        <section className="kap-card rs-card kap-rise" style={{ animationDelay: ".15s" }}>
          <div className="rs-card-head"><div><h2 className="kap-h">Today so far</h2><p className="kap-sub">When students punched in</p></div></div>
          <div className="an-today">
            <TickDial pct={presentPct} size={132}>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 28, fontWeight: 800, color: "var(--admin-text)", letterSpacing: "-0.03em", lineHeight: 1 }}>{presentPct}%</div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "var(--admin-text-faint)", marginTop: 4 }}>{presentIds.size} present</div>
              </div>
            </TickDial>
          </div>
          <div className="an-list">
            {arrivals.map(a => (
              <div key={a.label} className="an-li">
                <i style={{ background: a.color }} />
                <span><b>{a.label}</b> <small>{a.sub}</small></span>
                <strong>{a.value}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="an-row">
        <section className="kap-card rs-card kap-rise" style={{ animationDelay: ".2s" }}>
          <div className="rs-card-head">
            <div><h2 className="kap-h">Batches by attendance</h2><p className="kap-sub">Average over the last 30 days</p></div>
            <SegPill label="Centre" value={rankCenter} onChange={setRankCenter} options={[{ value: "All", label: "All" }, { value: "College Road", label: "College Rd" }, { value: "Nashik Road", label: "Nashik Rd" }]} />
          </div>
          {loading ? <div className="rs-skel" style={{ height: 200 }} /> : sortedRankBatches.length === 0 ? (
            <p className="kap-sub">No batch data yet</p>
          ) : (
            <div className="an-rank">
              {sortedRankBatches.map((b, i) => (
                <button type="button" key={b.id} className="an-rank-row" onClick={() => router.push(`/admin/batches/${encodeURIComponent(b.name)}`)}>
                  <span className="an-rank-n">{i + 1}</span>
                  <span className="an-rank-main">
                    <span className="an-rank-top"><b>{b.name}</b><span>{b.totalStudents} students</span></span>
                    <span className="rs-track" style={{ height: 8 }}><span className="kap-growx" style={{ width: `${b.avgAttendancePct}%`, background: attColor(b.avgAttendancePct), animationDelay: `${0.05 * i}s` }} /></span>
                  </span>
                  <strong style={{ color: attColor(b.avgAttendancePct) }}>{b.avgAttendancePct}%</strong>
                </button>
              ))}
            </div>
          )}
          {batches.length > 0 && (
            <div className="an-health">
              {health.map(h => <span key={h.label}><i style={{ background: h.color }} />{h.value} {h.label.toLowerCase()}</span>)}
            </div>
          )}
        </section>

        <section className="kap-card rs-card kap-rise" style={{ animationDelay: ".25s" }}>
          <div className="rs-card-head">
            <div><h2 className="kap-h">Subjects</h2><p className="kap-sub">{tests.length > 0 ? "Average marks in the test you pick" : "No tests uploaded yet"}</p></div>
          </div>
          {tests.length > 0 && (
            <div className="an-pickers">
              <select className="kit-input" value={selectedTest} onChange={e => setSelectedTest(e.target.value)} aria-label="Test">
                {tests.map(t => { const v = `${t.testName}|||${t.testDate}`; return <option key={v} value={v}>{testLabel(v)}</option>; })}
              </select>
              {allBatches.length > 1 && (
                <select className="kit-input" value={selectedBatch} onChange={e => setSelectedBatch(e.target.value)} aria-label="Batch">
                  {allBatches.map(b => <option key={b} value={b}>{b === "All" ? "All batches" : b}</option>)}
                </select>
              )}
            </div>
          )}
          {subjectAvgs.length === 0 ? (
            <p className="kap-sub" style={{ padding: "18px 0" }}>{loading || tests.length > 0 ? "Loading…" : "Upload a result to see subjects here."}</p>
          ) : (
            <div className="rs-subjects">
              {[...subjectAvgs].sort((a, b) => b.avg - a.avg).map((sub, i) => {
                const maxAvg = Math.max(...subjectAvgs.map(x => x.avg), 1);
                return (
                  <div key={sub.subject}>
                    <div className="rs-subj-top">
                      <span className="rs-subj-name"><i style={{ background: sub.fill }} />{sub.subject}</span>
                      <span className="rs-subj-val"><b>{sub.avg}</b> average</span>
                    </div>
                    <div className="rs-track"><span className="kap-growx" style={{ width: `${Math.round(sub.avg / maxAvg * 100)}%`, background: sub.fill, animationDelay: `${0.06 * i}s` }} /></div>
                  </div>
                );
              })}
            </div>
          )}
          {tests.length > 1 && (
            <div className="an-tests">
              <h3>Recent tests</h3>
              {tests.slice(0, 4).map(t => (
                <button type="button" key={t.testName + t.testDate} onClick={() => router.push(`/admin/results?test=${encodeURIComponent(t.testName)}&date=${t.testDate}`)}>
                  <b>{t.testName}</b><span>{new Date(t.testDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {t.count} students</span><Icon name="chevron" size={14} />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

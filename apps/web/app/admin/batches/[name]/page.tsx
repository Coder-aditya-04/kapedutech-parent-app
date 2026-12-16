"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { Icon, CountUp, SegPill } from "../../ui";
import { PageHead, Tile, Empty, Search } from "../../kit";
import "../batches.css";

type TestResult = {
  testName: string; testDate: string;
  rank: number | null; total: number;
  percentage: number; percentile: number | null;
  scores: Record<string, number>; totalInBatch: number | null;
};
type StudentData = {
  id: string; name: string; enrollmentNo: string; batch: string;
  attendancePct: number; presentDays: number; totalWorkingDays: number;
  lastSeen: string | null; results: TestResult[];
};
type BatchDetail = {
  batchName: string; totalStudents: number;
  totalWorkingDays: number; students: StudentData[];
};
type SortBy = "attendance" | "score" | "name";

const TONES = ["sage", "blue", "lilac", "butter", "teal", "coral"];
function toneFor(name: string) { return TONES[(name.charCodeAt(0) + name.charCodeAt(name.length - 1)) % TONES.length]; }
function attColor(p: number) { return p >= 75 ? "var(--kap-ok)" : p >= 60 ? "#D9A030" : "var(--kap-late)"; }
function scoreTag(p: number) { return p >= 70 ? "kap-tag-ok" : p >= 40 ? "kap-tag-warn" : "kap-tag-late"; }
function initials(n: string) { return n.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase(); }
function fmtAgo(ts: string | null) {
  if (!ts) return "Never";
  const d = Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);
  if (d <= 0) return "Today"; if (d === 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export default function BatchDetailPage() {
  const params = useParams();
  const router = useRouter();
  const batchName = decodeURIComponent(params["name"] as string);

  const [data, setData] = useState<BatchDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("attendance");

  useEffect(() => {
    fetch(`/api/admin/batches/detail/${encodeURIComponent(batchName)}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { setData(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [batchName]);

  const filtered = useMemo(() => {
    if (!data) return [];
    let list = [...data.students];
    const q = search.trim().toLowerCase();
    if (q) list = list.filter(s => s.name.toLowerCase().includes(q) || s.enrollmentNo.toLowerCase().includes(q));
    list.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      // Attendance: lowest first, so the students to call come to the top.
      if (sortBy === "attendance") return a.attendancePct - b.attendancePct;
      return (b.results[0]?.percentage ?? -1) - (a.results[0]?.percentage ?? -1);
    });
    return list;
  }, [data, search, sortBy]);

  const stats = useMemo(() => {
    if (!data) return null;
    const atts = data.students.map(s => s.attendancePct);
    const avgAtt = atts.length ? Math.round(atts.reduce((a, b) => a + b, 0) / atts.length) : 0;
    const below75 = atts.filter(a => a < 75).length;
    const allR = data.students.flatMap(s => s.results);
    const avgScore = allR.length ? Math.round(allR.reduce((a, r) => a + r.percentage, 0) / allR.length) : null;
    const tests = new Set(allR.map(r => r.testName)).size;
    return { avgAtt, below75, avgScore, tests };
  }, [data]);

  return (
    <div className="admin-page">
      <div className="rs-topbar">
        <button type="button" className="kap-btn kap-btn-line" onClick={() => router.push("/admin/batches")}><Icon name="back" size={14} /> All batches</button>
      </div>

      <PageHead crumb={`Batches › ${batchName}`} title={batchName}
        sub={data ? `${data.totalStudents} students · ${data.totalWorkingDays} working days in the last 30 days` : " "} />

      {loading || !stats ? (
        <div className="kit-grid4">{[0, 1, 2, 3].map(i => <div key={i} className="rs-skel" style={{ height: 128 }} />)}</div>
      ) : (
        <div className="kit-grid4">
          <Tile tone="sage" icon="calendar" label="Attendance" value={<CountUp value={stats.avgAtt} suffix="%" />} sub="Average over 30 days" />
          <Tile tone={stats.below75 ? "coral" : "teal"} icon="alert" label="Below 75%" value={<CountUp value={stats.below75} />} sub={stats.below75 ? `of ${data?.totalStudents} students, call their parents` : "Everyone is coming regularly"} delay={0.05} />
          <Tile tone="blue" icon="target" label="Average score" value={stats.avgScore != null ? <CountUp value={stats.avgScore} suffix="%" /> : "—"} sub="Across all tests" delay={0.1} />
          <Tile tone="lilac" icon="bars" label="Tests" value={<CountUp value={stats.tests} />} sub="Uploaded for this batch" delay={0.15} />
        </div>
      )}

      <div className="kit-bar">
        <SegPill label="Sort" value={sortBy} onChange={setSortBy} options={[
          { value: "attendance", label: "Lowest attendance" }, { value: "score", label: "Best latest score" }, { value: "name", label: "A to Z" },
        ]} />
        <span className="grow" />
        <Search value={search} onChange={setSearch} placeholder="Find a student" />
      </div>

      {loading ? (
        <div className="kap-card" style={{ padding: 18 }}>{[0, 1, 2, 3, 4].map(i => <div key={i} className="rs-skel" style={{ height: 52, marginBottom: 8 }} />)}</div>
      ) : !data || filtered.length === 0 ? (
        <Empty icon="users" title={search ? `No student matches “${search}”` : "No students in this batch yet"} />
      ) : (
        <section className="kap-card bd-card kap-rise">
          <div style={{ overflowX: "auto" }}>
            <table className="kit-table bd-table">
              <thead>
                <tr>
                  <th>Student</th><th>Attendance</th><th className="rs-hide-sm">Latest test</th>
                  <th className="num rs-hide-sm">Tests</th><th className="rs-hide-sm">Last seen</th><th />
                </tr>
              </thead>
              <tbody>
                {filtered.map(s => {
                  const latest = s.results[0];
                  const open = () => router.push(`/admin/students/${s.id}`);
                  return (
                    <tr key={s.id} onClick={open} tabIndex={0} onKeyDown={e => { if (e.key === "Enter") open(); }} className="bd-row">
                      <td>
                        <div className="bd-who">
                          <span className={`bt-mono bd-av tone-${toneFor(s.name)}`}>{initials(s.name)}</span>
                          <div style={{ minWidth: 0 }}><div className="rs-name">{s.name}</div><div className="rs-roll">{s.enrollmentNo}</div></div>
                        </div>
                      </td>
                      <td>
                        <div className="bd-att">
                          <div className="rs-track bd-track"><span className="kap-growx" style={{ width: `${s.attendancePct}%`, background: attColor(s.attendancePct) }} /></div>
                          <b style={{ color: attColor(s.attendancePct) }}>{s.attendancePct}%</b>
                        </div>
                        <div className="rs-roll">{s.presentDays} of {s.totalWorkingDays} days</div>
                      </td>
                      <td className="rs-hide-sm">
                        {latest ? (
                          <div className="bd-test">
                            <span className={`kap-tag ${scoreTag(latest.percentage)}`}>{latest.percentage.toFixed(1)}%</span>
                            <div style={{ minWidth: 0 }}>
                              <div className="bd-test-name">{latest.testName}</div>
                              {latest.rank != null && <div className="rs-roll">Rank {latest.rank}{latest.totalInBatch ? ` of ${latest.totalInBatch}` : ""}</div>}
                            </div>
                          </div>
                        ) : <span style={{ color: "var(--admin-text-faint)" }}>No tests yet</span>}
                      </td>
                      <td className="num rs-hide-sm">{s.results.length}</td>
                      <td className="rs-hide-sm" style={{ color: "var(--admin-text-muted)" }}>{fmtAgo(s.lastSeen)}</td>
                      <td className="num"><span className="bd-go"><Icon name="chevron" size={15} /></span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

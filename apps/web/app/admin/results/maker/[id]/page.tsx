"use client";
// One result-maker test: Pattern -> Answer key -> OMR export -> Results.
import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { readSheet } from "read-excel-file/browser";
import {
  cleanAnswer, cleanKey, questionCount, sectionOf,
  type AnswerKey, type QStatus, type QuestionStat, type Section, type SubjectScore, type TestSettings,
} from "@/lib/result-engine";
import {
  detectColumns, parseCsv, parseKeyText, readResponses, type Cell, type ColumnMap, type ParsedResponse,
} from "@/lib/result-import";
import { SectionEditor } from "../SectionEditor";
import { btn, card, downloadCsv, fmtDate, fmtWhen, Icon, input, label, Modal, Pill, td, th, Toast } from "../ui";

type Row = {
  rollNo: string; name: string; rank: number; batchRank: number | null; percentile: number; percentage: number;
  total: number; maxTotal: number; subjects: Record<string, SubjectScore>; statuses: QStatus[];
  student: { id: string; name: string; batch: string; center: string } | null;
  flag: "" | "not_found" | "duplicate_roll" | "name_differs";
};
type Data = {
  test: { id: string; name: string; testDate: string; status: string; publishedAt: string | null; sections: Section[]; answerKey: AnswerKey; settings: TestSettings; updatedAt: string };
  subjects: string[]; questionCount: number; responses: number; results: Row[]; stats: QuestionStat[];
  problems: string[]; missingKeys: number[]; blocker: string;
  history: { at: string; action: string; actorName: string; detail: Record<string, unknown> | null }[];
  message?: string;
};
type Tab = "pattern" | "key" | "upload" | "results" | "history";

export default function MakerTestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("results");
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const say = useCallback((msg: string, ok: boolean) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 4000); }, []);

  const load = useCallback(async (pickTab = false) => {
    const res = await fetch(`/api/admin/results/maker/tests/${id}`);
    const d = await res.json().catch(() => null);
    if (!res.ok || !d) { setError(d?.message ?? "Could not load the test."); return; }
    setData(d);
    if (pickTab) setTab(!d.responses ? (d.missingKeys.length === d.questionCount ? "key" : "upload") : d.missingKeys.length ? "key" : "results");
  }, [id]);
  useEffect(() => { void load(true); }, [load]);

  async function patch(body: Record<string, unknown>) {
    const res = await fetch(`/api/admin/results/maker/tests/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) { setData(d); say(d.message ?? "Saved", true); return true; }
    say(d.message ?? "Could not save", false);
    return false;
  }

  if (error) return <div className="admin-page"><div style={{ ...card, padding: 30, color: "var(--admin-text-muted)" }}>{error}</div></div>;
  if (!data) return <div className="admin-page"><div style={{ ...card, padding: 30, color: "var(--admin-text-faint)" }}>Loading…</div></div>;
  const t = data.test;
  const published = t.status === "published";
  const suspects = data.stats.filter(s => s.suspect).length;

  const TABS: { id: Tab; label: string; icon: string; badge?: string }[] = [
    { id: "pattern", label: "Pattern", icon: "grid" },
    { id: "key", label: "Answer key", icon: "key", badge: data.missingKeys.length ? `${data.missingKeys.length} missing` : suspects ? `${suspects} to check` : "" },
    { id: "upload", label: "OMR export", icon: "upload", badge: data.responses ? String(data.responses) : "" },
    { id: "results", label: "Results", icon: "chart" },
    { id: "history", label: "Changes", icon: "clock" },
  ];

  return (
    <div className="admin-page">
      <Toast toast={toast} />
      <Link href="/admin/results/maker" style={{ ...btn("ghost", true), marginBottom: 16 }}><Icon name="back" size={13} /> All tests</Link>
      <Header data={data} patch={patch} onDeleted={() => router.push("/admin/results/maker")} say={say} />

      <div style={{ display: "flex", gap: 6, margin: "18px 0", flexWrap: "wrap", padding: 4, borderRadius: 100, background: "var(--admin-input-bg)", border: "1px solid var(--admin-card-border)", width: "fit-content" }}>
        {TABS.map(x => (
          <button key={x.id} onClick={() => setTab(x.id)} style={{
            display: "inline-flex", alignItems: "center", gap: 6, border: "none", cursor: "pointer", borderRadius: 100,
            padding: "8px 14px", fontSize: 13, fontWeight: 600, transition: "background .2s ease, color .2s ease, box-shadow .2s ease",
            background: tab === x.id ? "var(--admin-card-bg)" : "transparent",
            color: tab === x.id ? "var(--admin-text)" : "var(--admin-text-muted)",
            boxShadow: tab === x.id ? "0 2px 8px rgba(16,24,40,0.08)" : "none",
          }}>
            <Icon name={x.icon} size={14} /> {x.label}
            {x.badge && <span style={{ fontSize: 10, fontWeight: 700, padding: "1px 7px", borderRadius: 100, background: "rgba(245,158,11,0.14)", color: "#B45309" }}>{x.badge}</span>}
          </button>
        ))}
      </div>

      <div key={tab} style={{ animation: "rmFade .25s ease" }}>
        {tab === "pattern" && <PatternTab data={data} patch={patch} published={published} />}
        {tab === "key" && <KeyTab data={data} patch={patch} published={published} />}
        {tab === "upload" && <UploadTab data={data} onSaved={async () => { await load(); setTab("results"); }} patch={patch} say={say} />}
        {tab === "results" && <ResultsTab data={data} reload={load} say={say} goKey={() => setTab("key")} />}
        {tab === "history" && <HistoryTab data={data} />}
      </div>
      <style>{`@keyframes rmFade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}`}</style>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Header({ data, patch, onDeleted, say }: { data: Data; patch: (b: Record<string, unknown>) => Promise<boolean>; onDeleted: () => void; say: (m: string, ok: boolean) => void }) {
  const t = data.test;
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(t.name);
  const [date, setDate] = useState(t.testDate);
  const [askDelete, setAskDelete] = useState(false);
  async function del(alsoResults: boolean) {
    const res = await fetch(`/api/admin/results/maker/tests/${t.id}${alsoResults ? "?results=1" : ""}`, { method: "DELETE" });
    const d = await res.json().catch(() => ({}));
    if (res.ok) onDeleted(); else say(d.message ?? "Could not delete", false);
  }
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
      {edit ? (
        <form onSubmit={async e => { e.preventDefault(); if (await patch({ name, testDate: date })) setEdit(false); }} style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div><span style={label}>Test name</span><input style={{ ...input, width: 260 }} value={name} onChange={e => setName(e.target.value)} /></div>
          <div><span style={label}>Date</span><input style={input} type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
          <button style={btn("primary", true)} type="submit">Save</button>
          <button style={btn("ghost", true)} type="button" onClick={() => setEdit(false)}>Cancel</button>
        </form>
      ) : (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h1 style={{ fontSize: 26, fontWeight: 700, color: "var(--admin-text)", margin: 0, letterSpacing: "-0.3px" }}>{t.name}</h1>
            {t.status === "published" ? <Pill tone="green">Published {fmtWhen(t.publishedAt)}</Pill> : <Pill tone="amber">Draft</Pill>}
          </div>
          <div style={{ fontSize: 13, color: "var(--admin-text-muted)", marginTop: 4 }}>
            {fmtDate(t.testDate)} · {data.questionCount} questions · {data.subjects.join(", ")} · {data.responses} students
          </div>
        </div>
      )}
      {!edit && (
        <div style={{ display: "flex", gap: 8 }}>
          <button style={btn("ghost", true)} onClick={() => { setName(t.name); setDate(t.testDate); setEdit(true); }}>Rename / date</button>
          <button style={btn("danger", true)} onClick={() => setAskDelete(true)}><Icon name="trash" size={13} /> Delete</button>
        </div>
      )}
      {askDelete && (
        <Modal onClose={() => setAskDelete(false)}>
          <div style={{ fontWeight: 700, fontSize: 16, color: "var(--admin-text)", marginBottom: 6 }}>Delete {t.name}?</div>
          <div style={{ fontSize: 13, color: "var(--admin-text-muted)", marginBottom: 16 }}>
            {t.status === "published" ? "This test is published. Deleting it also removes these marks from the parent app." : "The pattern, key and uploaded responses are removed."}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button style={btn("ghost")} onClick={() => setAskDelete(false)}>Cancel</button>
            <button style={btn("danger")} onClick={() => void del(t.status === "published")}>Delete</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function PatternTab({ data, patch, published }: { data: Data; patch: (b: Record<string, unknown>) => Promise<boolean>; published: boolean }) {
  const [sections, setSections] = useState<Section[]>(data.test.sections);
  const [bonus, setBonus] = useState(data.test.settings.bonusPolicy);
  const [saveAs, setSaveAs] = useState("");
  const changed = JSON.stringify(sections) !== JSON.stringify(data.test.sections) || bonus !== data.test.settings.bonusPolicy;
  async function saveTemplate() {
    const res = await fetch("/api/admin/results/maker/templates", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: saveAs, sections }),
    });
    if (res.ok) setSaveAs("");
  }
  return (
    <div style={{ ...card, padding: 20 }}>
      <div style={{ fontWeight: 700, color: "var(--admin-text)", marginBottom: 4 }}>Questions and marking</div>
      <div style={{ fontSize: 13, color: "var(--admin-text-muted)", marginBottom: 14 }}>
        Sections with the same subject are added together. Changing marking re-marks every student{published ? " and updates the parent app" : ""}.
      </div>
      <SectionEditor sections={sections} onChange={setSections} />
      <div style={{ marginTop: 18, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div>
          <span style={label}>Bonus question gives full marks to</span>
          <select style={{ ...input, width: 260 }} value={bonus} onChange={e => setBonus(e.target.value as TestSettings["bonusPolicy"])}>
            <option value="all">Every student</option>
            <option value="attempted">Only students who answered it</option>
          </select>
        </div>
        <div style={{ flex: 1 }} />
        <button style={btn("primary")} disabled={!changed} onClick={() => void patch({ sections, settings: { bonusPolicy: bonus } })}><Icon name="save" /> Save pattern</button>
      </div>
      <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--admin-card-border)", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: "var(--admin-text-muted)" }}>Save this pattern as a template:</span>
        <input style={{ ...input, width: 240 }} value={saveAs} onChange={e => setSaveAs(e.target.value)} placeholder="e.g. NEET Minor (90 Q)" />
        <button style={btn("ghost", true)} disabled={saveAs.trim().length < 2} onClick={() => void saveTemplate()}>Save template</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function KeyTab({ data, patch, published }: { data: Data; patch: (b: Record<string, unknown>) => Promise<boolean>; published: boolean }) {
  const sections = data.test.sections;
  const [draft, setDraft] = useState<AnswerKey>(data.test.answerKey);
  const [paste, setPaste] = useState("");
  const [pasteFrom, setPasteFrom] = useState(1);
  const [reason, setReason] = useState("");
  const statByQ = useMemo(() => new Map(data.stats.map(s => [s.q, s])), [data.stats]);
  const n = data.results.length;

  const cleanDraft = (q: number) => { const s = sectionOf(sections, q); return s ? cleanKey(draft[String(q)], s.type) : ""; };
  const changes = useMemo(() => {
    const out: number[] = [];
    for (let q = 1; q <= data.questionCount; q++) {
      const s = sectionOf(sections, q);
      if (s && cleanKey(draft[String(q)], s.type) !== cleanKey(data.test.answerKey[String(q)], s.type)) out.push(q);
    }
    return out;
  }, [draft, data, sections]);

  function applyPaste() {
    const parsed = parseKeyText(paste, pasteFrom);
    setDraft(d => ({ ...d, ...parsed }));
    setPaste("");
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 300px", gap: 16, alignItems: "start" }} className="rm-key-grid">
      <div style={{ ...card, padding: 18 }}>
        {sections.map((s, si) => (
          <div key={si} style={{ marginBottom: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <span style={{ fontWeight: 700, color: "var(--admin-text)", fontSize: 14 }}>{s.subject}</span>
              <span style={{ fontSize: 12, color: "var(--admin-text-faint)" }}>Q{s.from}–{s.to} · {s.type === "numeric" ? "numerical (e.g. 12.5 or 1.5:1.7)" : s.type === "multi" ? "more than one (e.g. AC)" : "A / B / C / D"}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 6 }}>
              {Array.from({ length: s.to - s.from + 1 }, (_, i) => s.from + i).map(q => {
                const st = statByQ.get(q);
                const k = cleanDraft(q);
                const dirty = changes.includes(q);
                const pct = st && n ? Math.round((st.correct / n) * 100) : null;
                const border = !k ? "#F59E0B" : st?.suspect ? "#DC2626" : dirty ? "var(--admin-accent)" : "var(--admin-card-border)";
                return (
                  <label key={q} title={st ? `${pct}% got it right. Most picked: ${st.topAnswer || "-"} (${st.topCount})${st.suspect ? ". Toppers mostly picked another answer: check this key." : ""}` : ""}
                    style={{ display: "flex", flexDirection: "column", gap: 2, padding: "5px 6px", borderRadius: 10, border: `1.5px solid ${border}`, background: k === "BONUS" ? "rgba(124,58,237,0.06)" : k === "DROP" ? "var(--admin-input-bg)" : "var(--admin-card-bg)" }}>
                    <span style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 700, color: "var(--admin-text-faint)" }}>
                      <span>Q{q}</span>
                      {pct !== null && k && k !== "DROP" && <span style={{ color: st?.suspect ? "#DC2626" : "var(--admin-text-faint)" }}>{pct}%</span>}
                    </span>
                    <input value={draft[String(q)] ?? ""} onChange={e => setDraft(d => ({ ...d, [String(q)]: e.target.value }))}
                      style={{ border: "none", outline: "none", background: "transparent", fontSize: 14, fontWeight: 700, color: "var(--admin-text)", width: "100%", padding: 0, textTransform: "uppercase" }}
                      placeholder="–" />
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12, position: "sticky", top: 16 }}>
        <div style={{ ...card, padding: 16 }}>
          <div style={{ fontWeight: 700, color: "var(--admin-text)", fontSize: 14, marginBottom: 6 }}>Paste the key</div>
          <div style={{ fontSize: 12, color: "var(--admin-text-muted)", marginBottom: 8 }}>&ldquo;1 A&rdquo;, &ldquo;2. B&rdquo; per line, or a run like ABCDBCA…, or one answer per line.</div>
          <textarea style={{ ...input, minHeight: 110, fontFamily: "ui-monospace, monospace" }} value={paste} onChange={e => setPaste(e.target.value)} placeholder={"1 A\n2 C\n3 B/D\n4 BONUS"} />
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
            <span style={{ fontSize: 12, color: "var(--admin-text-muted)" }}>Unnumbered start at Q</span>
            <input style={{ ...input, width: 64, padding: "6px 8px" }} type="number" min={1} value={pasteFrom} onChange={e => setPasteFrom(Number(e.target.value) || 1)} />
            <button style={btn("soft", true)} disabled={!paste.trim()} onClick={applyPaste}>Fill</button>
          </div>
        </div>
        <div style={{ ...card, padding: 16, fontSize: 12, color: "var(--admin-text-muted)", lineHeight: 1.6 }}>
          <div style={{ fontWeight: 700, color: "var(--admin-text)", fontSize: 13, marginBottom: 4 }}>Corrections</div>
          <div><b>A/B</b>: either answer is right</div>
          <div><b>BONUS</b>: full marks (see Pattern for who gets it)</div>
          <div><b>DROP</b>: question removed, out of fewer marks</div>
          <div><b>1.5:1.7</b>: numerical range</div>
          <div style={{ marginTop: 6 }}><span style={{ color: "#DC2626", fontWeight: 700 }}>Red box</span>: most toppers picked another answer, check the key.</div>
        </div>
        <div style={{ ...card, padding: 16 }}>
          <div style={{ fontSize: 13, color: "var(--admin-text)", fontWeight: 600, marginBottom: 6 }}>
            {changes.length ? `${changes.length} change${changes.length > 1 ? "s" : ""}: Q${changes.slice(0, 8).join(", Q")}${changes.length > 8 ? "…" : ""}` : "No unsaved changes"}
          </div>
          {published && changes.length > 0 && (
            <input style={{ ...input, marginBottom: 8 }} value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason, e.g. Q12 key corrected by Physics dept" />
          )}
          <button style={{ ...btn("primary"), width: "100%", justifyContent: "center" }} disabled={!changes.length}
            onClick={async () => { if (await patch({ answerKey: draft, reason })) setReason(""); }}>
            <Icon name="save" /> {published ? "Save and re-publish" : "Save key"}
          </button>
          {changes.length > 0 && <button style={{ ...btn("ghost", true), width: "100%", justifyContent: "center", marginTop: 6 }} onClick={() => setDraft(data.test.answerKey)}><Icon name="undo" size={13} /> Undo changes</button>}
        </div>
      </div>
      <style>{`@media (max-width: 900px){.rm-key-grid{grid-template-columns:1fr !important}}`}</style>
    </div>
  );
}

// ---------------------------------------------------------------------------

function UploadTab({ data, onSaved, patch, say }: { data: Data; onSaved: () => Promise<void>; patch: (b: Record<string, unknown>) => Promise<boolean>; say: (m: string, ok: boolean) => void }) {
  const count = questionCount(data.test.sections);
  const [table, setTable] = useState<Cell[][] | null>(null);
  const [file, setFile] = useState("");
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [mode, setMode] = useState<"replace" | "merge">(data.responses ? "merge" : "replace");
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);

  const parsed = useMemo(() => (table && map ? readResponses(table, map, count) : null), [table, map, count]);
  const headers = useMemo(() => (table && map ? (table[map.headerRow] ?? []).map((h, i) => `${String(h ?? "").trim() || "(blank)"} · col ${i + 1}`) : []), [table, map]);
  const qMapped = map ? (map.stringCol >= 0 ? count : Object.keys(map.questionCols).filter(q => Number(q) <= count).length) : 0;

  async function onFile(f: File | undefined) {
    if (!f) return;
    setReading(true);
    try {
      let t: Cell[][];
      if (/\.xlsx$/i.test(f.name)) t = (await readSheet(f)) as Cell[][];
      else if (/\.(csv|txt|tsv)$/i.test(f.name)) t = parseCsv(await f.text());
      else { say("Use a .csv or .xlsx file (save .xls as .xlsx first).", false); setReading(false); return; }
      const m = detectColumns(t);
      setTable(t); setMap(m); setFile(f.name);
      if (m.rollCol < 0) say("Could not find the roll number column. Pick it below.", false);
    } catch (err) {
      console.error(err);
      say("Could not read this file.", false);
    }
    setReading(false);
  }

  async function save() {
    if (!parsed) return;
    setSaving(true);
    const res = await fetch(`/api/admin/results/maker/tests/${data.test.id}/responses`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: parsed.rows, mode, file }),
    });
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (res.ok) { say(d.message, true); setTable(null); setMap(null); await onSaved(); } else say(d.message ?? "Could not save", false);
  }

  async function applyKeyRow() {
    if (!parsed?.keyRow) return;
    const key: AnswerKey = {};
    parsed.keyRow.forEach((v, i) => { if (String(v).trim()) key[String(i + 1)] = String(v); });
    await patch({ answerKey: key, reason: `key taken from ${file}` });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <label style={{ ...card, padding: "28px 20px", textAlign: "center", cursor: "pointer", borderStyle: "dashed", borderWidth: 1.5, display: "block" }}>
        <input type="file" accept=".csv,.xlsx,.txt,.tsv" style={{ display: "none" }} onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <div style={{ color: "var(--admin-accent)", marginBottom: 6, display: "flex", justifyContent: "center" }}><Icon name="upload" size={26} /></div>
        <div style={{ fontWeight: 700, color: "var(--admin-text)" }}>{reading ? "Reading…" : file ? `${file}` : "Choose the eval / OMR software export"}</div>
        <div style={{ fontSize: 12, color: "var(--admin-text-faint)", marginTop: 4 }}>
          CSV or Excel (.xlsx). One row per student with the roll number and the marked answer for each question (Q1, Q2… columns or one answer string).
          {data.responses > 0 && ` ${data.responses} students already uploaded.`}
        </div>
      </label>

      {table && map && parsed && (
        <div style={{ ...card, padding: 18 }}>
          <div style={{ fontWeight: 700, color: "var(--admin-text)", marginBottom: 10 }}>Check the columns</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 12 }}>
            <ColPick label="Header row" value={map.headerRow} options={table.slice(0, 15).map((r, i) => `Row ${i + 1}: ${(r ?? []).slice(0, 4).map(c => String(c ?? "")).join(" | ")}`)}
              onChange={v => setMap(detectColumns(table, v))} />
            <ColPick label="Roll number" value={map.rollCol} options={headers} onChange={v => setMap({ ...map, rollCol: v })} allowNone />
            <ColPick label="Student name" value={map.nameCol} options={headers} onChange={v => setMap({ ...map, nameCol: v })} allowNone />
            <ColPick label="Answers in one column (optional)" value={map.stringCol} options={headers} onChange={v => setMap({ ...map, stringCol: v })} allowNone />
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <Pill tone={parsed.rows.length ? "green" : "red"}>{parsed.rows.length} students</Pill>
            <Pill tone={qMapped >= count ? "green" : "amber"}>{qMapped} of {count} questions found</Pill>
            {parsed.skipped > 0 && <Pill tone="amber">{parsed.skipped} rows without roll no skipped</Pill>}
            {parsed.duplicates.length > 0 && <Pill tone="red">Roll used twice: {parsed.duplicates.slice(0, 3).join(", ")} (first row kept)</Pill>}
            {parsed.keyRow && <Pill tone="violet">Answer key row found</Pill>}
          </div>
          <Preview rows={parsed.rows.slice(0, 6)} count={Math.min(count, 12)} sections={data.test.sections} />
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 14, flexWrap: "wrap" }}>
            {data.responses > 0 && (
              <select style={{ ...input, width: 300 }} value={mode} onChange={e => setMode(e.target.value as "replace" | "merge")}>
                <option value="merge">Add to the {data.responses} already uploaded (same roll = replace)</option>
                <option value="replace">Replace all {data.responses} uploaded</option>
              </select>
            )}
            {parsed.keyRow && <button style={btn("ghost")} onClick={() => void applyKeyRow()}><Icon name="key" /> Use answer key from this file</button>}
            <div style={{ flex: 1 }} />
            <button style={btn("primary")} disabled={saving || !parsed.rows.length || map.rollCol < 0} onClick={() => void save()}>
              <Icon name="check" /> {saving ? "Saving…" : `Save ${parsed.rows.length} students`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ColPick({ label: l, value, options, onChange, allowNone }: {
  label: string; value: number; options: string[]; onChange: (v: number) => void; allowNone?: boolean;
}) {
  return (
    <div>
      <span style={label}>{l}</span>
      <select style={input} value={value} onChange={e => onChange(Number(e.target.value))}>
        {allowNone && <option value={-1}>Not in this file</option>}
        {options.map((o, i) => <option key={i} value={i}>{o.length > 60 ? o.slice(0, 60) + "…" : o}</option>)}
      </select>
    </div>
  );
}

function Preview({ rows, count, sections }: { rows: ParsedResponse[]; count: number; sections: Section[] }) {
  return (
    <div style={{ overflowX: "auto", border: "1px solid var(--admin-card-border)", borderRadius: 12 }}>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead><tr><th style={th}>Roll</th><th style={th}>Name</th>{Array.from({ length: count }, (_, i) => <th key={i} style={th}>Q{i + 1}</th>)}</tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.rollNo}>
              <td style={{ ...td, fontFamily: "ui-monospace, monospace" }}>{r.rollNo}</td><td style={td}>{r.name}</td>
              {Array.from({ length: count }, (_, i) => {
                const s = sectionOf(sections, i + 1);
                return <td key={i} style={{ ...td, color: "var(--admin-text-muted)" }}>{s ? cleanAnswer(r.answers[i], s.type) || "–" : ""}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------

const FLAG: Record<Row["flag"], { text: string; tone: "red" | "amber" } | null> = {
  "": null,
  not_found: { text: "Roll not in KAP Connect", tone: "red" },
  duplicate_roll: { text: "Roll on 2 students", tone: "red" },
  name_differs: { text: "Name differs", tone: "amber" },
};

function ResultsTab({ data, reload, say, goKey }: { data: Data; reload: () => Promise<void>; say: (m: string, ok: boolean) => void; goKey: () => void }) {
  const [batch, setBatch] = useState("All");
  const [q, setQ] = useState("");
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmUnpub, setConfirmUnpub] = useState(false);
  const t = data.test;
  const published = t.status === "published";
  const batches = ["All", ...Array.from(new Set(data.results.map(r => r.student?.batch).filter((b): b is string => !!b))).sort()];
  const rows = data.results.filter(r => (batch === "All" || r.student?.batch === batch) &&
    (!q || r.rollNo.includes(q) || (r.student?.name || r.name).toLowerCase().includes(q.toLowerCase())));
  const flagged = data.results.filter(r => r.flag);
  const avg = data.results.length ? data.results.reduce((a, r) => a + r.total, 0) / data.results.length : 0;
  const suspects = data.stats.filter(s => s.suspect);

  async function publish() {
    setBusy(true);
    const res = await fetch(`/api/admin/results/maker/tests/${t.id}/publish`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notify: !published && notify }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    say(d.message ?? (res.ok ? "Published" : "Could not publish"), res.ok);
    if (res.ok) await reload();
  }
  async function unpublish() {
    setBusy(true);
    const res = await fetch(`/api/admin/results/maker/tests/${t.id}/publish`, { method: "DELETE" });
    const d = await res.json().catch(() => ({}));
    setBusy(false); setConfirmUnpub(false);
    say(d.message ?? "Done", res.ok);
    if (res.ok) await reload();
  }
  async function removeRow(roll: string) {
    if (!window.confirm(`Remove roll ${roll} from this test? Use this for a wrong or duplicate sheet.`)) return;
    const res = await fetch(`/api/admin/results/maker/tests/${t.id}/responses?roll=${encodeURIComponent(roll)}`, { method: "DELETE" });
    if (res.ok) { say(`Roll ${roll} removed${published ? ". Re-publish to update the parent app." : ""}`, true); await reload(); }
  }
  function csv() {
    const head = ["Rank", "Batch rank", "Roll no", "Name", "Batch", "Centre", ...data.subjects.flatMap(s => [`${s} (${data.results[0]?.subjects[s]?.max ?? ""})`, `${s} right`, `${s} wrong`]), `Total (${data.results[0]?.maxTotal ?? ""})`, "Percentage", "Percentile"];
    downloadCsv(`${t.name} ${t.testDate}${batch !== "All" ? ` ${batch}` : ""}.csv`, [head, ...rows.map(r => [
      r.rank, r.batchRank ?? "", r.rollNo, r.student?.name || r.name, r.student?.batch ?? "", r.student?.center ?? "",
      ...data.subjects.flatMap(s => [r.subjects[s]?.marks ?? 0, r.subjects[s]?.correct ?? 0, r.subjects[s]?.wrong ?? 0]),
      r.total, r.percentage, r.percentile,
    ])]);
  }
  const printUrl = (mode: string) => `/admin/results/print/${t.id}?mode=${mode}${batch !== "All" ? `&batch=${encodeURIComponent(batch)}` : ""}`;

  if (data.problems.length || !data.responses) {
    return (
      <div style={{ ...card, padding: 28, textAlign: "center", color: "var(--admin-text-muted)", fontSize: 14 }}>
        {data.problems[0] ?? "Upload the OMR export to see results."}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Publish bar */}
      <div style={{ ...card, padding: 16, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
        background: published ? "linear-gradient(90deg, rgba(5,150,105,0.07), transparent 60%), var(--admin-card-bg)" : "var(--admin-card-bg)" }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <div style={{ fontWeight: 700, color: "var(--admin-text)", fontSize: 14 }}>
            {published ? "Parents can see this result" : data.blocker ? "Not ready to publish" : "Ready to publish"}
          </div>
          <div style={{ fontSize: 12, color: data.blocker ? "#B45309" : "var(--admin-text-muted)", marginTop: 2 }}>
            {data.blocker || (published ? "Any key or pattern change re-publishes on save." : `${data.results.filter(r => r.student && r.flag !== "duplicate_roll").length} students go to the parent app.`)}
          </div>
        </div>
        {!published && !data.blocker && (
          <label style={{ fontSize: 12, color: "var(--admin-text-muted)", display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} /> Notify parents
          </label>
        )}
        <a href={printUrl("list")} target="_blank" rel="noreferrer" style={btn("ghost", true)}><Icon name="print" size={13} /> Rank list PDF</a>
        <a href={printUrl("cards")} target="_blank" rel="noreferrer" style={btn("ghost", true)}><Icon name="file" size={13} /> Result cards</a>
        <button style={btn("ghost", true)} onClick={csv}><Icon name="download" size={13} /> CSV</button>
        {published && <button style={btn("ghost", true)} disabled={busy} onClick={() => setConfirmUnpub(true)}>Unpublish</button>}
        <button style={btn("primary")} disabled={busy || !!data.blocker} onClick={() => void publish()}>
          <Icon name="send" /> {busy ? "Working…" : published ? "Re-publish" : "Publish"}
        </button>
      </div>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        <Stat label="Students" value={String(data.results.length)} />
        <Stat label="Highest" value={`${data.results[0]?.total ?? 0} / ${data.results[0]?.maxTotal ?? 0}`} />
        <Stat label="Average" value={avg.toFixed(1)} />
        <Stat label="Need a look" value={String(flagged.length)} tone={flagged.length ? "amber" : undefined} />
        <Stat label="Keys to check" value={String(suspects.length)} tone={suspects.length ? "red" : undefined} onClick={suspects.length ? goKey : undefined} />
      </div>

      {suspects.length > 0 && (
        <div style={{ ...card, padding: 14, borderColor: "#FCA5A5", fontSize: 13, color: "var(--admin-text)" }}>
          <b style={{ color: "#DC2626" }}>Check the key:</b>{" "}
          {suspects.slice(0, 10).map(s => `Q${s.q} (key ${s.key}, toppers mostly ${s.topAnswer})`).join(" · ")}
          {" "}<button style={{ ...btn("ghost", true), marginLeft: 6 }} onClick={goKey}>Open key</button>
        </div>
      )}

      {/* Table */}
      <div style={{ ...card, overflow: "hidden" }}>
        <div style={{ display: "flex", gap: 8, padding: 12, flexWrap: "wrap", alignItems: "center", borderBottom: "1px solid var(--admin-card-border)" }}>
          <input style={{ ...input, width: 220 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Search roll or name" />
          <select style={{ ...input, width: 220 }} value={batch} onChange={e => setBatch(e.target.value)}>
            {batches.map(b => <option key={b} value={b}>{b === "All" ? "All batches" : b}</option>)}
          </select>
          <span style={{ fontSize: 12, color: "var(--admin-text-faint)" }}>{rows.length} shown</span>
        </div>
        <div style={{ overflow: "auto", maxHeight: "65vh" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>Rank</th><th style={th}>Batch rank</th><th style={th}>Roll</th><th style={th}>Name</th><th style={th}>Batch</th>
                {data.subjects.map(s => <th key={s} style={{ ...th, textAlign: "right" }}>{s}</th>)}
                <th style={{ ...th, textAlign: "right" }}>Total</th><th style={{ ...th, textAlign: "right" }}>%</th><th style={{ ...th, textAlign: "right" }}>Percentile</th><th style={th} /><th style={th} />
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const f = FLAG[r.flag];
                return (
                  <tr key={r.rollNo}>
                    <td style={{ ...td, fontWeight: 700 }}>{r.rank}</td>
                    <td style={{ ...td, color: "var(--admin-text-muted)" }}>{r.batchRank ?? "–"}</td>
                    <td style={{ ...td, fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{r.rollNo}</td>
                    <td style={td}>
                      {r.student ? <Link href={`/admin/students/${r.student.id}`} style={{ color: "var(--admin-text)", textDecoration: "none", fontWeight: 600 }}>{r.student.name}</Link> : r.name}
                      {r.flag === "name_differs" && <div style={{ fontSize: 11, color: "var(--admin-text-faint)" }}>Sheet: {r.name}</div>}
                    </td>
                    <td style={{ ...td, color: "var(--admin-text-muted)" }}>{r.student?.batch ?? ""}</td>
                    {data.subjects.map(s => (
                      <td key={s} style={{ ...td, textAlign: "right" }} title={`${r.subjects[s]?.correct ?? 0} right · ${r.subjects[s]?.wrong ?? 0} wrong · ${r.subjects[s]?.unattempted ?? 0} left`}>
                        {r.subjects[s]?.marks ?? 0}
                      </td>
                    ))}
                    <td style={{ ...td, textAlign: "right", fontWeight: 700 }}>{r.total}</td>
                    <td style={{ ...td, textAlign: "right" }}>{r.percentage}</td>
                    <td style={{ ...td, textAlign: "right" }}>{r.percentile}</td>
                    <td style={td}>{f && <Pill tone={f.tone}>{f.text}</Pill>}</td>
                    <td style={td}><button aria-label="Remove" title="Remove this roll from the test" style={{ ...btn("ghost", true), padding: "4px 8px" }} onClick={() => void removeRow(r.rollNo)}><Icon name="trash" size={12} /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <QuestionTable data={data} />

      {confirmUnpub && (
        <Modal onClose={() => setConfirmUnpub(false)}>
          <div style={{ fontWeight: 700, fontSize: 16, color: "var(--admin-text)", marginBottom: 6 }}>Unpublish {t.name}?</div>
          <div style={{ fontSize: 13, color: "var(--admin-text-muted)", marginBottom: 16 }}>Parents stop seeing these marks. Everything stays here and can be published again.</div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button style={btn("ghost")} onClick={() => setConfirmUnpub(false)}>Cancel</button>
            <button style={btn("danger")} onClick={() => void unpublish()}>Unpublish</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Stat({ label: l, value, tone, onClick }: { label: string; value: string; tone?: "amber" | "red"; onClick?: () => void }) {
  return (
    <div onClick={onClick} style={{ ...card, padding: "12px 14px", cursor: onClick ? "pointer" : "default" }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--admin-text-faint)", textTransform: "uppercase", letterSpacing: 0.4 }}>{l}</div>
      <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: tone === "red" ? "#DC2626" : tone === "amber" ? "#B45309" : "var(--admin-text)", fontVariantNumeric: "tabular-nums" }}>{value}</div>
    </div>
  );
}

function QuestionTable({ data }: { data: Data }) {
  const [open, setOpen] = useState(false);
  const n = data.results.length || 1;
  return (
    <div style={{ ...card, overflow: "hidden" }}>
      <button onClick={() => setOpen(o => !o)} style={{ width: "100%", textAlign: "left", padding: 14, border: "none", background: "transparent", cursor: "pointer", color: "var(--admin-text)", fontWeight: 700, fontSize: 14, display: "flex", gap: 8, alignItems: "center" }}>
        <Icon name="eye" /> Question-wise analysis <span style={{ fontWeight: 400, fontSize: 12, color: "var(--admin-text-faint)" }}>{open ? "hide" : "show"}</span>
      </button>
      {open && (
        <div style={{ overflow: "auto", maxHeight: "55vh" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Q</th><th style={th}>Subject</th><th style={th}>Key</th><th style={{ ...th, textAlign: "right" }}>Right</th><th style={{ ...th, textAlign: "right" }}>Attempted</th><th style={th}>Most picked</th><th style={th} /></tr></thead>
            <tbody>
              {data.stats.map(s => (
                <tr key={s.q}>
                  <td style={{ ...td, fontWeight: 700 }}>Q{s.q}</td><td style={td}>{s.subject}</td><td style={{ ...td, fontWeight: 700 }}>{s.key || "–"}</td>
                  <td style={{ ...td, textAlign: "right" }}>{Math.round((s.correct / n) * 100)}%</td>
                  <td style={{ ...td, textAlign: "right" }}>{Math.round((s.attempted / n) * 100)}%</td>
                  <td style={td}>{s.topAnswer || "–"} ({s.topCount})</td>
                  <td style={td}>{s.suspect && <Pill tone="red">Check key</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

const ACTION_TEXT: Record<string, string> = {
  "resultmaker.create": "Created the test",
  "resultmaker.edit": "Edited",
  "resultmaker.responses": "Uploaded responses",
  "resultmaker.responses.remove": "Removed a student",
  "resultmaker.publish": "Published",
  "resultmaker.unpublish": "Unpublished",
};

function describe(action: string, d: Record<string, unknown> | null): string {
  if (!d) return "";
  const parts: string[] = [];
  const key = d["key"];
  if (Array.isArray(key)) parts.push(key.map(k => `Q${k.q}: ${k.from || "–"} → ${k.to || "–"}`).join(", "));
  else if (key && typeof key === "object") parts.push(`${(key as { count: number }).count} key answers changed`);
  if (d["name"]) parts.push(`name ${(d["name"] as string[]).join(" → ")}`);
  if (d["testDate"]) parts.push(`date ${(d["testDate"] as string[]).join(" → ")}`);
  if (d["sections"]) parts.push("pattern changed");
  if (d["settings"]) parts.push("bonus rule changed");
  if (action === "resultmaker.responses") parts.push(`${d["rows"]} students (${d["mode"]})${d["file"] ? ` from ${d["file"]}` : ""}`);
  if (action === "resultmaker.responses.remove") parts.push(`roll ${d["roll"]}`);
  if (action === "resultmaker.publish") parts.push(`${d["students"]} students${d["leftOut"] ? `, ${d["leftOut"]} left out` : ""}${d["notify"] ? ", parents notified" : ""}`);
  if (d["reason"]) parts.push(`reason: ${d["reason"]}`);
  return parts.join(" · ");
}

function HistoryTab({ data }: { data: Data }) {
  return (
    <div style={{ ...card, padding: 6 }}>
      {data.history.length === 0 && <div style={{ padding: 20, color: "var(--admin-text-faint)", fontSize: 13 }}>No changes recorded yet.</div>}
      {data.history.map((h, i) => (
        <div key={i} style={{ display: "flex", gap: 12, padding: "11px 14px", borderTop: i ? "1px solid var(--admin-card-border)" : "none" }}>
          <div style={{ width: 8, height: 8, borderRadius: 8, background: h.action.includes("publish") ? "var(--admin-accent)" : "var(--admin-card-border)", marginTop: 6, flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, color: "var(--admin-text)" }}><b>{h.actorName || "system"}</b> · {ACTION_TEXT[h.action] ?? h.action}</div>
            <div style={{ fontSize: 12, color: "var(--admin-text-muted)", marginTop: 2 }}>{describe(h.action, h.detail)}</div>
          </div>
          <div style={{ fontSize: 11, color: "var(--admin-text-faint)", whiteSpace: "nowrap" }}>{fmtWhen(h.at)}</div>
        </div>
      ))}
    </div>
  );
}

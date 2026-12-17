"use client";
import { useEffect, useState } from "react";
import ErpBatchNames from "./ErpBatchNames";
import { Icon } from "../ui";
import { PageHead, Toast, Empty } from "../kit";
import "../pages.css";

type Batch = { id: string; name: string };
type SubjectConfig = { name: string; max: number };
type BatchConfig = { subjects: SubjectConfig[]; passPercent: number };
type AllConfigs = Record<string, BatchConfig>;

const STORAGE_KEY = "kap_batch_subject_configs";
const SUBJECT_COLORS = ["#5B6FD6", "#2F9467", "#D9A030", "#2E8FA5", "#8C74D6", "#D9719E"];

const DEFAULT_CONFIG: BatchConfig = { subjects: [{ name: "Subject 1", max: 100 }], passPercent: 35 };

function loadConfigs(): AllConfigs {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"); } catch { return {}; }
}
function saveConfigs(c: AllConfigs) { localStorage.setItem(STORAGE_KEY, JSON.stringify(c)); }

export default function SettingsPage() {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [configs, setConfigs] = useState<AllConfigs>({});
  const [activeBatch, setActiveBatch] = useState<string>("");
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setConfigs(loadConfigs());
    fetch("/api/admin/batches")
      .then(r => r.ok ? r.json() : [])
      .then((b: Batch[]) => {
        setBatches(b);
        if (b.length > 0) setActiveBatch(b[0].name);
      })
      .finally(() => setLoading(false));
  }, []);

  function getConfig(batchName: string): BatchConfig {
    return configs[batchName] ?? { ...DEFAULT_CONFIG, subjects: [{ name: "Subject 1", max: 100 }] };
  }

  function updateConfig(batchName: string, cfg: BatchConfig) {
    setConfigs(prev => ({ ...prev, [batchName]: cfg }));
  }

  function addSubject(batchName: string) {
    const cfg = getConfig(batchName);
    updateConfig(batchName, { ...cfg, subjects: [...cfg.subjects, { name: `Subject ${cfg.subjects.length + 1}`, max: 100 }] });
  }

  function removeSubject(batchName: string, idx: number) {
    const cfg = getConfig(batchName);
    updateConfig(batchName, { ...cfg, subjects: cfg.subjects.filter((_, i) => i !== idx) });
  }

  function updateSubject(batchName: string, idx: number, field: "name" | "max", value: string | number) {
    const cfg = getConfig(batchName);
    const subjects = cfg.subjects.map((s, i) => i === idx ? { ...s, [field]: value } : s);
    updateConfig(batchName, { ...cfg, subjects });
  }

  function handleSave() {
    saveConfigs(configs);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  const activeCfg = activeBatch ? getConfig(activeBatch) : null;
  const totalMax = activeCfg?.subjects.reduce((a, s) => a + (Number(s.max) || 0), 0) ?? 0;

  return (
    <div className="admin-page">
      <Toast toast={saved ? { msg: "Settings saved on this computer", ok: true } : null} />
      <PageHead crumb="Settings" title="Settings" sub="ERP batch names, and the subjects and marks for each batch"
        actions={<button type="button" className="kap-btn kap-btn-ink" onClick={handleSave}><Icon name={saved ? "check" : "file"} size={14} /> {saved ? "Saved" : "Save settings"}</button>} />

      <ErpBatchNames />

      <section className="kap-card pg-card kap-rise">
        <div className="pg-card-head">
          <div>
            <h2 className="kap-h">Subjects and marks per batch</h2>
            <p className="kap-sub">Shown as a guide when results are uploaded for that batch.</p>
          </div>
          {activeCfg && <span className="pg-badge ink">Total {totalMax} marks</span>}
        </div>

        {loading ? (
          <div className="rs-skel" style={{ height: 240 }} />
        ) : batches.length === 0 ? (
          <Empty icon="folder" title="No batches yet" sub="Create batches first on the Batches page." />
        ) : (
          <div className="se-grid">
            <div className="se-batches" role="list">
              {batches.map(b => {
                const cfg = configs[b.name];
                return (
                  <button key={b.id} type="button" className="se-batch" aria-pressed={activeBatch === b.name} onClick={() => setActiveBatch(b.name)}>
                    <b>{b.name}</b>
                    <span>{cfg ? `${cfg.subjects.length} subject${cfg.subjects.length !== 1 ? "s" : ""} · ${cfg.subjects.reduce((a, x) => a + (Number(x.max) || 0), 0)} marks` : "Not set yet"}</span>
                  </button>
                );
              })}
            </div>

            {activeBatch && activeCfg && (
              <div>
                <div className="se-row se-head"><span>Subject</span><span>Max marks</span><span /></div>
                {activeCfg.subjects.map((x, i) => (
                  <div key={i} className="se-row">
                    <input className="kit-input" value={x.name} onChange={e => updateSubject(activeBatch, i, "name", e.target.value)} placeholder="e.g. Physics" aria-label="Subject name" />
                    <input className="kit-input" type="number" min={1} value={x.max} onChange={e => updateSubject(activeBatch, i, "max", Number(e.target.value))} aria-label="Max marks" />
                    <button type="button" className="kit-iconbtn" onClick={() => removeSubject(activeBatch, i)} disabled={activeCfg.subjects.length <= 1} aria-label={`Remove ${x.name}`} style={{ opacity: activeCfg.subjects.length <= 1 ? .35 : 1 }}><Icon name="x" size={14} /></button>
                  </div>
                ))}
                <div className="se-foot">
                  <button type="button" className="kap-btn kap-btn-line pg-small" onClick={() => addSubject(activeBatch)}><Icon name="book" size={13} /> Add subject</button>
                  <label className="se-pass">Pass mark
                    <input className="kit-input" type="number" min={1} max={100} value={activeCfg.passPercent} onChange={e => updateConfig(activeBatch, { ...activeCfg, passPercent: Number(e.target.value) })} />%
                  </label>
                </div>
                <div className="se-bar" aria-hidden="true">
                  {activeCfg.subjects.map((x, i) => <span key={i} style={{ width: `${totalMax > 0 ? ((Number(x.max) || 0) / totalMax) * 100 : 0}%`, background: SUBJECT_COLORS[i % SUBJECT_COLORS.length] }} />)}
                </div>
                <div className="se-key">
                  {activeCfg.subjects.map((x, i) => (
                    <span key={i}><i style={{ background: SUBJECT_COLORS[i % SUBJECT_COLORS.length] }} />{x.name || "—"} <b style={{ color: "var(--admin-text)" }}>{Number(x.max) || 0}</b> ({totalMax > 0 ? Math.round(((Number(x.max) || 0) / totalMax) * 100) : 0}%)</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="kap-card pg-card kap-rise" style={{ animationDelay: ".05s" }}>
        <div className="pg-card-head">
          <div>
            <h2 className="kap-h">How results are worked out</h2>
            <p className="kap-sub">Parents see these three numbers for every test in the app, with marks per subject.</p>
          </div>
        </div>
        <div className="se-how">
          <div className="kap-tile t-sage"><b>Score %</b><code>Total ÷ max marks × 100</code><p>162 out of 200 is 81%.</p></div>
          <div className="kap-tile t-blue"><b>Rank</b><code>Highest total = rank 1</code><p>Among the students of the batch who sat the test.</p></div>
          <div className="kap-tile t-butter"><b>Percentile</b><code>Students below ÷ (students − 1) × 100</code><p>90 percentile means 90% of the batch scored lower.</p></div>
        </div>
      </section>
    </div>
  );
}

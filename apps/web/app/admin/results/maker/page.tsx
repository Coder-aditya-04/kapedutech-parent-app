"use client";
// Result maker: list of tests + new test (from a preset or saved template).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Section } from "@/lib/result-engine";
import { SectionEditor } from "./SectionEditor";
import { btn, card, fmtDate, fmtWhen, Icon, input, label, Modal, Pill, Toast } from "./ui";

type TestRow = { id: string; name: string; testDate: string; status: string; publishedAt: string | null; updatedAt: string; createdBy: string; responses: number };
type Tpl = { id: string; name: string; sections: Section[]; createdBy?: string };

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export default function ResultMakerPage() {
  const router = useRouter();
  const [tests, setTests] = useState<TestRow[]>([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [presets, setPresets] = useState<Tpl[]>([]);
  const [templates, setTemplates] = useState<Tpl[]>([]);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const say = (msg: string, ok: boolean) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 3500); };

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([
      fetch("/api/admin/results/maker/tests").then(r => r.json()).catch(() => ({ ready: false, tests: [] })),
      fetch("/api/admin/results/maker/templates").then(r => r.json()).catch(() => ({ presets: [], templates: [] })),
    ]);
    setTests(t.tests ?? []); setReady(t.ready !== false);
    setPresets(p.presets ?? []); setTemplates(p.templates ?? []);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="admin-page">
      <Toast toast={toast} />
      <Link href="/admin/results" style={{ ...btn("ghost", true), marginBottom: 16 }}><Icon name="back" size={13} /> Results</Link>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
        <div>
          <h1 style={{ fontSize: 28, fontWeight: 700, color: "var(--admin-text)", margin: 0, letterSpacing: "-0.4px" }}>Result maker</h1>
          <p style={{ color: "var(--admin-text-muted)", margin: "6px 0 0", fontSize: 14, maxWidth: 620 }}>
            Set the pattern and answer key, upload the OMR export, and marks, rank and percentile are worked out for you.
            Fix the key any time and everyone is re-marked.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={btn("ghost")} onClick={() => setShowTemplates(true)}><Icon name="grid" /> Templates</button>
          <button style={btn("primary")} onClick={() => setShowNew(true)} disabled={!ready}><Icon name="plus" /> New test</button>
        </div>
      </div>

      {!ready && (
        <div style={{ ...card, padding: 14, marginBottom: 16, background: "#FFF7ED", borderColor: "#FED7AA", color: "#9A3412", fontSize: 13 }}>
          The result maker tables are not on the database yet. They are added with the next database update.
        </div>
      )}

      <Steps />

      <div style={{ ...card, overflow: "hidden", marginTop: 18 }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--admin-text-faint)", fontSize: 13 }}>Loading…</div>
        ) : tests.length === 0 ? (
          <div style={{ padding: "48px 24px", textAlign: "center" }}>
            <div style={{ color: "var(--admin-accent)", marginBottom: 8 }}><Icon name="file" size={30} /></div>
            <div style={{ fontWeight: 700, color: "var(--admin-text)" }}>No tests yet</div>
            <div style={{ fontSize: 13, color: "var(--admin-text-faint)", margin: "4px 0 14px" }}>Start with a NEET, JEE Main or CET pattern, or make your own.</div>
            {ready && <button style={btn("primary")} onClick={() => setShowNew(true)}><Icon name="plus" /> New test</button>}
          </div>
        ) : (
          tests.map((t, i) => (
            <Link key={t.id} href={`/admin/results/maker/${t.id}`} className="rm-row"
              style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 18px", textDecoration: "none", borderTop: i ? "1px solid var(--admin-card-border)" : "none" }}>
              <div style={{ width: 38, height: 38, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                background: t.status === "published" ? "rgba(5,150,105,0.10)" : "var(--admin-input-bg)", color: t.status === "published" ? "#059669" : "var(--admin-text-muted)" }}>
                <Icon name={t.status === "published" ? "check" : "file"} size={17} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: "var(--admin-text)", fontSize: 14 }}>{t.name}</div>
                <div style={{ fontSize: 12, color: "var(--admin-text-faint)", marginTop: 2 }}>
                  {fmtDate(t.testDate)} · {t.responses} students · edited {fmtWhen(t.updatedAt)}{t.createdBy ? ` · by ${t.createdBy}` : ""}
                </div>
              </div>
              {t.status === "published" ? <Pill tone="green">Published</Pill> : <Pill tone="amber">Draft</Pill>}
            </Link>
          ))
        )}
      </div>
      <style>{`.rm-row{transition:background .15s ease}.rm-row:hover{background:var(--admin-input-bg)}`}</style>

      {showNew && (
        <NewTest presets={presets} templates={templates} onClose={() => setShowNew(false)}
          onCreated={id => router.push(`/admin/results/maker/${id}`)} say={say} />
      )}
      {showTemplates && (
        <Templates templates={templates} onClose={() => setShowTemplates(false)} onChanged={load} say={say} presets={presets} />
      )}
    </div>
  );
}

function Steps() {
  const steps = [
    { icon: "grid", t: "Pattern", d: "Subjects, question ranges and marking" },
    { icon: "key", t: "Answer key", d: "Paste or type, bonus and dropped questions" },
    { icon: "upload", t: "OMR export", d: "CSV or Excel from the eval software" },
    { icon: "chart", t: "Results", d: "Rank list PDF, CSV, parent app" },
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
      {steps.map((s, i) => (
        <div key={s.t} style={{ ...card, padding: "12px 14px", display: "flex", gap: 10, alignItems: "center" }}>
          <div style={{ width: 30, height: 30, borderRadius: 10, background: "rgba(8,189,128,0.10)", color: "var(--admin-accent)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Icon name={s.icon} size={15} />
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--admin-text)" }}>{i + 1}. {s.t}</div>
            <div style={{ fontSize: 11, color: "var(--admin-text-faint)" }}>{s.d}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function NewTest({ presets, templates, onClose, onCreated, say }: {
  presets: Tpl[]; templates: Tpl[]; onClose: () => void; onCreated: (id: string) => void; say: (m: string, ok: boolean) => void;
}) {
  const all = [...templates.map(t => ({ ...t, id: `t:${t.id}` })), ...presets.map(p => ({ ...p, id: `p:${p.id}` }))];
  const [name, setName] = useState("");
  const [date, setDate] = useState(today());
  const [pick, setPick] = useState(all[0]?.id ?? "");
  const [sections, setSections] = useState<Section[]>(all[0]?.sections ?? []);
  const [saving, setSaving] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/admin/results/maker/tests", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, testDate: date, sections }),
    });
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (res.ok) onCreated(d.id); else say(d.message ?? "Could not create the test", false);
  }

  return (
    <Modal onClose={onClose} width={880}>
      <form onSubmit={create}>
        <div style={{ fontSize: 18, fontWeight: 700, color: "var(--admin-text)", marginBottom: 14 }}>New test</div>
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 2fr", gap: 12, marginBottom: 16 }}>
          <div><span style={label}>Test name (parents see this)</span><input style={input} value={name} onChange={e => setName(e.target.value)} placeholder="CRT - 03" required autoFocus /></div>
          <div><span style={label}>Test date</span><input style={input} type="date" value={date} onChange={e => setDate(e.target.value)} required /></div>
          <div><span style={label}>Pattern</span>
            <select style={input} value={pick} onChange={e => { setPick(e.target.value); setSections(all.find(a => a.id === e.target.value)?.sections ?? []); }}>
              {templates.length > 0 && <optgroup label="Saved templates">{templates.map(t => <option key={t.id} value={`t:${t.id}`}>{t.name}</option>)}</optgroup>}
              <optgroup label="Ready-made">{presets.map(p => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}</optgroup>
              <option value="">Blank (make my own)</option>
            </select>
          </div>
        </div>
        <span style={label}>Questions and marking (change anything for this test)</span>
        <SectionEditor sections={sections} onChange={setSections} />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button type="button" style={btn("ghost")} onClick={onClose}>Cancel</button>
          <button type="submit" style={btn("primary")} disabled={saving}>{saving ? "Creating…" : "Create test"}</button>
        </div>
      </form>
    </Modal>
  );
}

function Templates({ templates, presets, onClose, onChanged, say }: {
  templates: Tpl[]; presets: Tpl[]; onClose: () => void; onChanged: () => void; say: (m: string, ok: boolean) => void;
}) {
  const [editing, setEditing] = useState<{ name: string; sections: Section[] } | null>(null);
  async function save() {
    if (!editing) return;
    const res = await fetch("/api/admin/results/maker/templates", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(editing),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) { say(`Template "${editing.name}" saved`, true); setEditing(null); onChanged(); } else say(d.message ?? "Could not save", false);
  }
  async function remove(t: Tpl) {
    if (!confirmDelete(t.name)) return;
    const res = await fetch(`/api/admin/results/maker/templates/${t.id}`, { method: "DELETE" });
    if (res.ok) { say("Template deleted", true); onChanged(); } else say("Could not delete", false);
  }
  return (
    <Modal onClose={onClose} width={880}>
      <div style={{ fontSize: 18, fontWeight: 700, color: "var(--admin-text)", marginBottom: 4 }}>Templates</div>
      <div style={{ fontSize: 13, color: "var(--admin-text-muted)", marginBottom: 14 }}>Save your OMR patterns once (e.g. NEET Minor 90 Q, JEE CRT) and start every test from them.</div>
      {editing ? (
        <div>
          <span style={label}>Template name</span>
          <input style={{ ...input, marginBottom: 12, maxWidth: 360 }} value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="NEET Minor (90 Q)" />
          <SectionEditor sections={editing.sections} onChange={s => setEditing({ ...editing, sections: s })} />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
            <button style={btn("ghost")} onClick={() => setEditing(null)}>Back</button>
            <button style={btn("primary")} onClick={() => void save()}><Icon name="save" /> Save template</button>
          </div>
        </div>
      ) : (
        <>
          {templates.length === 0 && <div style={{ fontSize: 13, color: "var(--admin-text-faint)", padding: "6px 0 12px" }}>No saved templates yet.</div>}
          {templates.map(t => (
            <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: "1px solid var(--admin-card-border)" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: "var(--admin-text)", fontSize: 14 }}>{t.name}</div>
                <div style={{ fontSize: 12, color: "var(--admin-text-faint)" }}>{t.sections.map(s => `${s.subject} ${s.from}-${s.to}`).join(" · ")}</div>
              </div>
              <button style={btn("ghost", true)} onClick={() => setEditing({ name: t.name, sections: t.sections })}>Edit</button>
              <button style={btn("danger", true)} onClick={() => void remove(t)}><Icon name="trash" size={13} /></button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <button style={btn("primary", true)} onClick={() => setEditing({ name: "", sections: presets[0]?.sections ?? [] })}><Icon name="plus" size={13} /> New template</button>
            {presets.map(p => (
              <button key={p.id} style={btn("ghost", true)} onClick={() => setEditing({ name: `${p.name.split(" (")[0]} copy`, sections: p.sections })}>Start from {p.name.split(" (")[0]}</button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

function confirmDelete(name: string) {
  // Plain browser confirm is fine here: deleting a template never touches results.
  return typeof window !== "undefined" && window.confirm(`Delete template "${name}"? Tests already made from it are not changed.`);
}

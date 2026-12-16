"use client";
// Edit a test pattern: which questions belong to which subject and how
// each section is marked. Used for new tests, templates and the Pattern tab.
import type { QType, Section } from "@/lib/result-engine";
import { templateProblems } from "@/lib/result-engine";
import { btn, Icon, input, th, td } from "./ui";

const TYPE_LABEL: Record<QType, string> = {
  single: "Single answer (MCQ)",
  multi: "More than one answer",
  numeric: "Numerical value",
};

export function SectionEditor({ sections, onChange, readOnly = false }: {
  sections: Section[]; onChange: (s: Section[]) => void; readOnly?: boolean;
}) {
  const set = (i: number, patch: Partial<Section>) => onChange(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const add = () => {
    const last = sections[sections.length - 1];
    const from = last ? last.to + 1 : 1;
    onChange([...sections, {
      subject: last?.subject ?? "", from, to: from + 44, type: "single",
      correct: last?.correct ?? 4, wrong: last?.wrong ?? -1, partial: 0, maxAttempt: null,
    }]);
  };
  const num = (v: string) => (v === "" || v === "-" ? 0 : Number(v));
  const problems = templateProblems(sections);
  const total = sections.reduce((a, s) => a + Math.max(0, (s.maxAttempt ?? s.to - s.from + 1)) * s.correct, 0);
  const qCount = sections.reduce((a, s) => a + Math.max(0, s.to - s.from + 1), 0);
  const cell = { ...input, padding: "6px 8px", fontSize: 13 };

  return (
    <div>
      <div style={{ overflowX: "auto", border: "1px solid var(--admin-card-border)", borderRadius: 12 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
          <thead>
            <tr>
              <th style={th}>Subject</th><th style={th}>From Q</th><th style={th}>To Q</th><th style={th}>Question type</th>
              <th style={th}>Right</th><th style={th}>Wrong</th><th style={th} title="Multi-answer: marks per right option when no wrong option is marked">Partial</th>
              <th style={th} title="Only the first N attempted questions of this section count">Count first</th>{!readOnly && <th style={th} />}
            </tr>
          </thead>
          <tbody>
            {sections.map((s, i) => (
              <tr key={i}>
                <td style={td}><input style={{ ...cell, minWidth: 110 }} value={s.subject} disabled={readOnly} onChange={e => set(i, { subject: e.target.value })} placeholder="Physics" /></td>
                <td style={td}><input style={{ ...cell, width: 64 }} type="number" min={1} value={s.from} disabled={readOnly} onChange={e => set(i, { from: num(e.target.value) })} /></td>
                <td style={td}><input style={{ ...cell, width: 64 }} type="number" min={1} value={s.to} disabled={readOnly} onChange={e => set(i, { to: num(e.target.value) })} /></td>
                <td style={td}>
                  <select style={{ ...cell, minWidth: 150 }} value={s.type} disabled={readOnly} onChange={e => set(i, { type: e.target.value as QType })}>
                    {(Object.keys(TYPE_LABEL) as QType[]).map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                  </select>
                </td>
                <td style={td}><input style={{ ...cell, width: 58 }} type="number" step="0.25" value={s.correct} disabled={readOnly} onChange={e => set(i, { correct: num(e.target.value) })} /></td>
                <td style={td}><input style={{ ...cell, width: 58 }} type="number" step="0.25" value={s.wrong} disabled={readOnly} onChange={e => set(i, { wrong: num(e.target.value) })} /></td>
                <td style={td}>
                  <input style={{ ...cell, width: 58, opacity: s.type === "multi" ? 1 : 0.35 }} type="number" step="0.25" min={0}
                    value={s.partial ?? 0} disabled={readOnly || s.type !== "multi"} onChange={e => set(i, { partial: num(e.target.value) })} />
                </td>
                <td style={td}>
                  <input style={{ ...cell, width: 64 }} type="number" min={1} placeholder="all" value={s.maxAttempt ?? ""} disabled={readOnly}
                    onChange={e => set(i, { maxAttempt: e.target.value ? Number(e.target.value) : null })} />
                </td>
                {!readOnly && (
                  <td style={td}>
                    <button type="button" aria-label="Remove section" style={btn("ghost", true)} onClick={() => onChange(sections.filter((_, j) => j !== i))}>
                      <Icon name="trash" size={13} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10, flexWrap: "wrap" }}>
        {!readOnly && <button type="button" style={btn("soft", true)} onClick={add}><Icon name="plus" size={13} /> Add section</button>}
        <span style={{ fontSize: 12, color: "var(--admin-text-muted)" }}>{qCount} questions · out of {total} marks</span>
      </div>
      {problems.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 12, color: "#B45309", display: "flex", gap: 6, alignItems: "flex-start" }}>
          <Icon name="alert" size={14} /> <span>{problems[0]}</span>
        </div>
      )}
    </div>
  );
}

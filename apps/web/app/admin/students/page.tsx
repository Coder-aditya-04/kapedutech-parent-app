"use client";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { usePolling } from "@/lib/usePolling";
import { useAdminYear } from "@/lib/useAdminYear";
import { sessionOfRoll } from "@/lib/academic-year";
import ErpSyncBar from "../ErpSyncBar";
import { useAdminMe } from "@/lib/useAdminMe";
import { canEditStudents } from "@/lib/admin-roles";
import { Icon, CountUp, SegPill } from "../ui";
import { PageHead, Tile, Toast, Sheet, Search, type Tone } from "../kit";
import "../batches/batches.css";
import "./students.css";
import { StudentForm } from "./StudentForm";

type Student = { id: string; name: string; enrollmentNo: string; batch: string; center: string; erpAdmissionId?: string | null; parent: { phone: string; name: string; email?: string | null } };
type Batch = { id: string; name: string };
type ImportRow = { name: string; enrollmentNo: string; batch: string; parentName: string; parentPhone: string; parentEmail: string; center?: string };

const CENTERS = ["All", "College Road", "Nashik Road"];

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else { inQuotes = !inQuotes; }
    } else if (c === ',' && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += c;
    }
  }
  result.push(current.trim());
  return result;
}

function parseImportCSV(text: string): ImportRow[] {
  const lines = text.trim().split("\n").filter(l => l.trim());
  if (lines.length < 2) return [];
  const headers = parseCSVLine(lines[0]!).map(h => h.toLowerCase().replace(/\s+/g, ""));
  return lines.slice(1).map(line => {
    const vals = parseCSVLine(line);
    const get = (keys: string[]) => vals[headers.findIndex(h => keys.includes(h))] ?? "";
    return {
      name: get(["name", "studentname"]),
      enrollmentNo: get(["enrollmentno", "enrollment", "rollno", "roll"]),
      batch: get(["batch", "class"]),
      parentName: get(["parentname", "parent", "fathername"]),
      parentPhone: get(["parentphone", "phone", "mobile", "contact"]),
      parentEmail: get(["parentemail", "email", "mail"]),
      center: get(["center", "branch", "location"]) || undefined,
    };
  }).filter(r => r.name && r.parentPhone);
}

const TONES: Tone[] = ["sage", "blue", "lilac", "butter", "teal", "coral"];
function toneFor(name: string) { return TONES[((name.charCodeAt(0) || 0) + (name.charCodeAt(name.length - 1) || 0)) % TONES.length]; }
function initials(n: string) { return n.trim().split(/\s+/).slice(0, 2).map(w => w[0] ?? "").join("").toUpperCase(); }
const PAGE = 120;

export default function StudentsPage() {
  const me = useAdminMe();
  // Faculty / counsellor logins only look; the server refuses their edits too.
  const canEdit = !!me && canEditStudents(me.role);
  const canAdmin = !!me && (me.role === "owner" || me.role === "admin");
  const [students, setStudents] = useState<Student[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [center, setCenter] = useState("All");
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ name: "", enrollmentNo: "", batch: "", center: "College Road", parentName: "", parentPhone: "", parentEmail: "" });
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [editStudent, setEditStudent] = useState<Student | null>(null);
  const [editForm, setEditForm] = useState({ name: "", enrollmentNo: "", batch: "", center: "College Road", parentName: "", parentPhone: "", parentEmail: "" });
  const [deleteStudent, setDeleteStudent] = useState<Student | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showBulkDelete, setShowBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [filterBatch, setFilterBatch] = useState("All");
  const [year] = useAdminYear();
  const [limit, setLimit] = useState(PAGE);

  const load = useCallback(async (q?: string) => {
    try {
      const cp = center !== "All" ? `center=${encodeURIComponent(center)}` : "";
      const [sRes, bRes] = await Promise.all([
        fetch(q
          ? `/api/admin/students/search?q=${encodeURIComponent(q)}${cp ? `&${cp}` : ""}`
          : `/api/admin/students${cp ? `?${cp}` : ""}`),
        fetch(`/api/admin/batches${cp ? `?${cp}` : ""}`),
      ]);
      const s = sRes.ok ? await sRes.json() : [];
      const b: Batch[] = bRes.ok ? await bRes.json() : [];
      setStudents(s);
      setBatches(b);
      setForm(f => ({ ...f, batch: f.batch || b[0]?.name || "" }));
      setSelected(new Set());
      setFilterBatch("All");
      setLimit(PAGE);
    } catch {}
    setLoading(false);
  }, [center]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setTimeout(() => load(search || undefined), 300); return () => clearTimeout(t); }, [search, load]);


  const pollStudents = useCallback(() => { load(search || undefined); }, [load, search]);
  usePolling(pollStudents, 30000);

  function showToast(msg: string, ok: boolean) { setToast({ msg, ok }); setTimeout(() => setToast(null), 3500); }

  async function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/students", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, parentEmail: form.parentEmail || undefined }),
      });
      if (res.ok) {
        showToast("Student added", true);
        setShowModal(false);
        setForm({ name: "", enrollmentNo: "", batch: batches[0]?.name || "", center: "College Road", parentName: "", parentPhone: "", parentEmail: "" });
        load();
      } else { showToast((await res.json()).message ?? "Failed", false); }
    } catch { showToast("No internet connection", false); }
    setSubmitting(false);
  }

  function openEdit(s: Student) {
    setEditStudent(s);
    setEditForm({ name: s.name, enrollmentNo: s.enrollmentNo, batch: s.batch || batches[0]?.name || "", center: s.center || "College Road", parentName: s.parent?.name ?? "", parentPhone: s.parent?.phone ?? "", parentEmail: s.parent?.email ?? "" });
  }

  async function handleEditSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editStudent) return;
    setEditing(true);
    try {
      const res = await fetch(`/api/admin/students/${editStudent.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...editForm, parentEmail: editForm.parentEmail || undefined }),
      });
      if (res.ok) { showToast("Student updated", true); setEditStudent(null); load(); }
      else { showToast((await res.json()).message ?? "Failed", false); }
    } catch { showToast("No internet connection", false); }
    setEditing(false);
  }

  async function handleDelete() {
    if (!deleteStudent) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/students/${deleteStudent.id}`, { method: "DELETE" });
      if (res.ok) { showToast("Student deleted", true); setDeleteStudent(null); load(); }
      else { showToast((await res.json()).message ?? "Failed", false); }
    } catch { showToast("No internet connection", false); }
    setDeleting(false);
  }

  async function handleBulkDelete() {
    if (selected.size === 0) return;
    setBulkDeleting(true);
    try {
      const res = await fetch("/api/admin/students/bulk-delete", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(selected) }),
      });
      const d = await res.json();
      if (res.ok) { showToast(`Deleted ${d.count} student${d.count !== 1 ? "s" : ""}`, true); setShowBulkDelete(false); load(); }
      else { showToast(d.message ?? "Failed", false); }
    } catch { showToast("No internet connection", false); }
    setBulkDeleting(false);
  }

  const inYear = year ? students.filter(s => sessionOfRoll(s.enrollmentNo) === year) : students;
  const displayStudents = filterBatch === "All" ? inYear : inYear.filter(s => s.batch === filterBatch);
  const allSelected = displayStudents.length > 0 && displayStudents.every(s => selected.has(s.id));
  const someSelected = selected.size > 0;

  function toggleAll() {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(displayStudents.map(s => s.id)));
  }

  function toggleOne(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const rows = parseImportCSV(ev.target?.result as string);
      setImportRows(rows);
      if (!rows.length) showToast("No valid rows found. Check CSV format.", false);
      else showToast(`${rows.length} students ready to import`, true);
    };
    reader.readAsText(file);
  }

  async function handleImport() {
    if (!importRows.length) return;
    setImporting(true);
    try {
      const res = await fetch("/api/admin/students/import", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: importRows, center: center !== "All" ? center : undefined }),
      });
      const d = await res.json();
      if (res.ok) {
        showToast(`Imported ${d.created} students. Skipped ${d.skipped}.`, true);
        setShowImport(false); setImportRows([]); load();
      } else showToast(d.message ?? "Import failed", false);
    } catch { showToast("No internet connection", false); }
    setImporting(false);
  }

  const closeAdd = () => setShowModal(false);
  const closeEdit = () => setEditStudent(null);
  const closeImport = () => { setShowImport(false); setImportRows([]); };
  const fromErp = students.filter(s => s.erpAdmissionId).length;
  const noEmail = inYear.filter(s => !s.parent?.email).length;
  const shown = displayStudents.slice(0, limit);

  return (
    <div className="admin-page">
      <Toast toast={toast} />

      <PageHead crumb="Students" title="Students"
        sub={loading ? "Loading…" : `${displayStudents.length} of ${students.length} students${center !== "All" ? ` · ${center}` : ""}${filterBatch !== "All" ? ` · ${filterBatch}` : ""}${year ? ` · Session ${year}` : ""}`}
        actions={<>
          {canAdmin && <Link href="/admin/students/duplicates" className="kap-btn kap-btn-line"><Icon name="users" size={14} /> Duplicates</Link>}
          {canEdit && <button type="button" className="kap-btn kap-btn-line" onClick={() => setShowImport(true)}><Icon name="upload" size={14} /> Import CSV</button>}
          {canEdit && <button type="button" className="kap-btn kap-btn-ink" onClick={() => setShowModal(true)}><Icon name="user" size={14} /> Add student</button>}
        </>} />

      {canEdit && <ErpSyncBar onSynced={pollStudents} />}

      <div className="kit-grid4" style={{ marginTop: 14 }}>
        <Tile tone="blue" icon="users" label="Students" value={loading ? "—" : <CountUp value={inYear.length} />} sub={year ? `Session ${year}` : "All sessions"} />
        <Tile tone="butter" icon="folder" label="Batches" value={loading ? "—" : <CountUp value={batches.length} />} sub={center === "All" ? "Both centres" : center} delay={0.05} />
        <Tile tone="sage" icon="spark" label="From the ERP" value={loading ? "—" : <CountUp value={fromErp} />} sub="Added by the ERP link" delay={0.1} />
        <Tile tone={noEmail ? "coral" : "teal"} icon="mail" label="No parent email" value={loading ? "—" : <CountUp value={noEmail} />} sub="They log in with mobile" delay={0.15} />
      </div>

      <div className="kit-bar">
        <SegPill label="Centre" value={center} onChange={setCenter} options={CENTERS.map(c => ({ value: c, label: c === "All" ? "All centres" : c }))} />
        <select className="kit-input st-pill-select" value={filterBatch} onChange={e => { setFilterBatch(e.target.value); setLimit(PAGE); }} aria-label="Batch">
          <option value="All">All batches</option>
          {batches.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}
        </select>
        <span className="grow" />
        {canAdmin && someSelected && (
          <button type="button" className="kap-btn" style={{ background: "var(--kap-latebg)", color: "var(--kap-late)" }} onClick={() => setShowBulkDelete(true)}>
            <Icon name="trash" size={14} /> Delete {selected.size}
          </button>
        )}
        <Search value={search} onChange={setSearch} placeholder="Name or roll number" />
      </div>

      <section className="kap-card kap-rise st-card">
        <div style={{ overflowX: "auto" }}>
          <table className="kit-table st-table">
            <thead>
              <tr>
                <th style={{ width: 34 }}><input type="checkbox" className="st-check" checked={allSelected} onChange={toggleAll} aria-label="Select all" /></th>
                <th>Student</th><th>Batch</th><th className="rs-hide-sm">Centre</th><th className="rs-hide-sm">Parent</th><th className="rs-hide-sm">Email</th><th />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7}><div className="rs-skel" style={{ height: 220 }} /></td></tr>
              ) : displayStudents.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: 36, textAlign: "center", color: "var(--admin-text-faint)" }}>{search ? `No student matches “${search}”` : "No students here"}</td></tr>
              ) : shown.map(s => {
                const isChecked = selected.has(s.id);
                return (
                  <tr key={s.id} className={isChecked ? "st-on" : undefined}>
                    <td><input type="checkbox" className="st-check" checked={isChecked} onChange={() => toggleOne(s.id)} aria-label={`Select ${s.name}`} /></td>
                    <td>
                      <Link href={`/admin/students/${s.id}`} className="st-who">
                        <span className={`bt-mono st-av tone-${toneFor(s.name)}`}>{initials(s.name)}</span>
                        <span style={{ minWidth: 0 }}><span className="rs-name st-name">{s.name}</span><span className="rs-roll" style={{ display: "block" }}>{s.enrollmentNo}</span></span>
                      </Link>
                    </td>
                    <td><span className="st-batch">{s.batch || "—"}</span></td>
                    <td className="rs-hide-sm" style={{ color: "var(--admin-text-muted)" }}>{s.center || "—"}</td>
                    <td className="rs-hide-sm">
                      <div style={{ color: "var(--admin-text)", fontWeight: 600 }}>{s.parent?.name ?? "—"}</div>
                      {s.parent?.phone && <a href={`tel:${s.parent.phone}`} className="rs-roll st-phone">{s.parent.phone}</a>}
                    </td>
                    <td className="rs-hide-sm st-email">{s.parent?.email ? s.parent.email : <span style={{ color: "var(--admin-text-faint)" }}>Not set</span>}</td>
                    <td className="num">
                      <div className="st-actions">
                        <Link href={`/admin/students/${s.id}`} className="kit-iconbtn st-open" aria-label={`Open ${s.name}`} title="Open profile"><Icon name="arrow" size={15} /></Link>
                        {canEdit && <button type="button" className="kit-iconbtn st-open" onClick={() => openEdit(s)} aria-label={`Edit ${s.name}`} title="Edit details"><Icon name="edit" size={15} /></button>}
                        {canAdmin && <button type="button" className="kit-iconbtn" onClick={() => setDeleteStudent(s)} aria-label={`Delete ${s.name}`} title="Delete"><Icon name="trash" size={15} /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {displayStudents.length > shown.length && (
          <div className="st-more">
            <span className="kap-sub" style={{ margin: 0 }}>Showing {shown.length} of {displayStudents.length}</span>
            <button type="button" className="kap-btn kap-btn-line" onClick={() => setLimit(l => l + PAGE)}>Show {Math.min(PAGE, displayStudents.length - shown.length)} more</button>
          </div>
        )}
      </section>

      {showModal && (
        <Sheet title="Add a student" sub="Students from the ERP are added for you. Use this only for someone not in the ERP." onClose={closeAdd} width={600}>
          <form onSubmit={handleSubmit}>
            <StudentForm values={form} onChange={(k, v) => setForm(p => ({ ...p, [k]: v }))} batches={batches} />
            <div className="st-form-foot">
              <button type="button" className="kap-btn kap-btn-line" onClick={closeAdd}>Cancel</button>
              <button type="submit" className="kap-btn kap-btn-ink" disabled={submitting}>{submitting ? "Adding…" : "Add student"}</button>
            </div>
          </form>
        </Sheet>
      )}

      {editStudent && (
        <Sheet title={`Edit ${editStudent.name}`} sub={editStudent.erpAdmissionId ? "This student comes from the ERP. Name and roll number changes should also be made in the ERP." : undefined} onClose={closeEdit} width={600}>
          <form onSubmit={handleEditSubmit}>
            <StudentForm values={editForm} onChange={(k, v) => setEditForm(p => ({ ...p, [k]: v }))} batches={batches} />
            <div className="st-form-foot">
              <button type="button" className="kap-btn kap-btn-line" onClick={closeEdit}>Cancel</button>
              <button type="submit" className="kap-btn kap-btn-ink" disabled={editing}>{editing ? "Saving…" : "Save changes"}</button>
            </div>
          </form>
        </Sheet>
      )}

      {showImport && (
        <Sheet title="Import students from CSV" onClose={closeImport} width={560}
          footer={<>
            <button type="button" className="kap-btn kap-btn-line" onClick={closeImport}>Cancel</button>
            <button type="button" className="kap-btn kap-btn-ink" onClick={handleImport} disabled={importing || importRows.length === 0} style={{ opacity: importing || !importRows.length ? .55 : 1 }}>
              {importing ? "Importing…" : `Import ${importRows.length} students`}
            </button>
          </>}>
          <p className="kap-sub" style={{ margin: "0 0 12px", lineHeight: 1.6 }}>
            Columns needed: <b style={{ color: "var(--admin-text)" }}>Name, EnrollmentNo, Batch, ParentName, ParentPhone</b>. Optional: ParentEmail, Center.
          </p>
          <label className="rs-drop">
            <input type="file" accept=".csv" onChange={handleImportFile} />
            <span className="rs-drop-ico"><Icon name={importRows.length ? "check" : "file"} size={20} /></span>
            <b>{importRows.length ? `${importRows.length} students ready` : "Choose the CSV file"}</b>
            <span>{importRows.length ? "Check the list below" : "Saved from Excel as CSV"}</span>
          </label>
          {importRows.length > 0 && (
            <table className="kit-table" style={{ marginTop: 12 }}>
              <thead><tr><th>Student</th><th>Batch</th><th>Mobile</th></tr></thead>
              <tbody>
                {importRows.slice(0, 6).map((r, i) => <tr key={i}><td style={{ fontWeight: 700 }}>{r.name}</td><td>{r.batch}</td><td>{r.parentPhone}</td></tr>)}
              </tbody>
            </table>
          )}
          {importRows.length > 6 && <p className="kap-sub" style={{ marginTop: 8 }}>and {importRows.length - 6} more</p>}
        </Sheet>
      )}

      {showBulkDelete && (
        <Sheet title={`Delete ${selected.size} student${selected.size !== 1 ? "s" : ""}?`} onClose={() => setShowBulkDelete(false)} width={440}
          footer={<>
            <button type="button" className="kap-btn kap-btn-line" onClick={() => setShowBulkDelete(false)}>Keep them</button>
            <button type="button" className="kap-btn" style={{ background: "var(--kap-late)", color: "#fff" }} onClick={handleBulkDelete} disabled={bulkDeleting}>
              <Icon name="trash" size={14} /> {bulkDeleting ? "Deleting…" : `Delete ${selected.size}`}
            </button>
          </>}>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--admin-text-muted)" }}>
            This deletes the students and all their attendance for good. Students that come from the ERP come back with the next sync while their admission is active.
          </p>
        </Sheet>
      )}

      {deleteStudent && (
        <Sheet title="Delete this student?" onClose={() => setDeleteStudent(null)} width={440}
          footer={<>
            <button type="button" className="kap-btn kap-btn-line" onClick={() => setDeleteStudent(null)}>Keep</button>
            <button type="button" className="kap-btn" style={{ background: "var(--kap-late)", color: "#fff" }} onClick={handleDelete} disabled={deleting}>
              <Icon name="trash" size={14} /> {deleting ? "Deleting…" : "Delete"}
            </button>
          </>}>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--admin-text-muted)" }}>
            <b style={{ color: "var(--admin-text)" }}>{deleteStudent.name}</b> ({deleteStudent.enrollmentNo}) and all their attendance will be removed.
          </p>
          {deleteStudent.erpAdmissionId && (
            <p style={{ margin: "12px 0 0", padding: "10px 12px", borderRadius: 14, background: "var(--kap-warnbg)", fontSize: 13, lineHeight: 1.55, color: "var(--admin-text)" }}>
              This student comes from the ERP and will come back with the next sync while the admission is active.
              If it is a double, use <Link href="/admin/students/duplicates" style={{ color: "var(--kap-ok)", fontWeight: 700 }}>Duplicates</Link> instead.
            </p>
          )}
        </Sheet>
      )}
    </div>
  );
}

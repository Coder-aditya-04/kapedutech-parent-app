"use client";
/* Add / edit form body for a student, used on the Students list and the student profile. */
import "../results/results.css";
import "./students.css";

export type FormState = { name: string; enrollmentNo: string; batch: string; center: string; parentName: string; parentPhone: string; parentEmail: string };
type Batch = { id: string; name: string };

/** Add / edit form body: student, parent, batch and centre. */
export function StudentForm({ values, onChange, batches }: { values: FormState; onChange: (k: keyof FormState, v: string) => void; batches: Batch[] }) {
  const field = (key: keyof FormState, label: string, type = "text", placeholder = "", required = true) => (
    <label className="kit-field">
      <span>{label}{!required && <em className="st-opt">optional</em>}</span>
      <input className="kit-input" type={type} placeholder={placeholder} required={required} value={values[key]} onChange={e => onChange(key, e.target.value)} />
    </label>
  );
  return (
    <div className="st-form">
      <h3 className="st-form-h">Student</h3>
      <div className="rs-form2">
        {field("name", "Full name", "text", "Student's full name")}
        {field("enrollmentNo", "Roll number", "text", "e.g. 111270001")}
        <label className="kit-field"><span>Centre</span>
          <select className="kit-input" value={values.center} onChange={e => onChange("center", e.target.value)}>
            <option value="College Road">College Road</option>
            <option value="Nashik Road">Nashik Road</option>
          </select>
        </label>
        <label className="kit-field"><span>Batch</span>
          <select className="kit-input" value={values.batch} onChange={e => onChange("batch", e.target.value)}>
            {batches.length === 0 && <option value="">No batches yet, create one first</option>}
            {values.batch && !batches.some(b => b.name === values.batch) && <option value={values.batch}>{values.batch}</option>}
            {batches.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}
          </select>
        </label>
      </div>
      <h3 className="st-form-h">Parent</h3>
      <div className="rs-form2">
        {field("parentName", "Parent name", "text", "Parent's full name")}
        {field("parentPhone", "Mobile (for app login)", "tel", "10 digit mobile")}
      </div>
      {field("parentEmail", "Email", "email", "parent@email.com", false)}
    </div>
  );
}


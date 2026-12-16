"use client";
import { useAdminYear } from "@/lib/useAdminYear";
import { sessionFor, sessionKey } from "@/lib/academic-year";

// Academic year picker for the admin portal. A year runs December to
// November, like the ERP. The year of a student comes from the enrollment
// number (ERP roll: 110 26 xxxx = 2025-26).
export default function YearPicker({ dark = false }: { dark?: boolean }) {
  const [year, pick] = useAdminYear();
  const end = Number(sessionFor().slice(0, 4)) + 1;
  const years = Array.from({ length: 4 }, (_, i) => sessionKey(end - i));
  return (
    <select value={year} onChange={e => pick(e.target.value)} aria-label="Academic year"
      style={{
        width: "100%", padding: "7px 10px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer",
        border: dark ? "1px solid rgba(255,255,255,0.14)" : "1px solid var(--admin-card-border)",
        background: dark ? "rgba(255,255,255,0.06)" : "var(--admin-input-bg)",
        color: dark ? "rgba(255,255,255,0.85)" : "var(--admin-text)",
      }}>
      <option value="" style={{ color: "#111" }}>All academic years</option>
      {years.map(y => <option key={y} value={y} style={{ color: "#111" }}>{`Academic year ${y}`}</option>)}
    </select>
  );
}

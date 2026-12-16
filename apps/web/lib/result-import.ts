// Result maker: reads the OMR / eval software export (a 2D table from a
// CSV or Excel file) and finds the roll number, name and answer columns.
// Pure functions, shared by the browser upload screen and tests.

export type Cell = string | number | boolean | Date | null | undefined;

export type ColumnMap = {
  headerRow: number;              // index of the header row in the table
  rollCol: number;                // -1 when not found
  nameCol: number;                // -1 when not found
  /** per-question columns: question number -> column index */
  questionCols: Record<number, number>;
  /** or one column with every answer in a row, e.g. "ABCD-CBA..." */
  stringCol: number;              // -1 when not used
};

export type ParsedResponse = { rollNo: string; name: string; answers: string[] };

const ROLL_RE = /(roll|enrol|enroll|reg(istration)?\s*no|seat|admission\s*no|student\s*id|^id$|hall\s*ticket)/i;
const NAME_RE = /name/i;
const NOT_NAME_RE = /(father|mother|parent|test|exam|batch|centre|center|school|file)/i;
const QUESTION_RE = /^(?:q|qn|qno|q\.?\s*no|que|ques|question|ans|answer|r|resp|response)?[\s._#:-]*(\d{1,3})$/i;
const STRING_RE = /(response|answers?\s*string|answer\s*sheet|marked|omr\s*string|answers?$)/i;

function text(c: Cell): string {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c).trim();
}

/** Split CSV text into rows (handles quotes, commas, CRLF, tab-separated). */
export function parseCsv(input: string): string[][] {
  const src = input.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t"
    : (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") { quoted = true; continue; }
    if (ch === delim) { row.push(cell); cell = ""; continue; }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
      continue;
    }
    cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ""));
}

/** Guess which columns hold the roll number, name and answers. */
export function detectColumns(table: Cell[][], onlyRow?: number): ColumnMap {
  let best: ColumnMap = { headerRow: 0, rollCol: -1, nameCol: -1, questionCols: {}, stringCol: -1 };
  let bestScore = -1;
  const limit = Math.min(table.length, 15);
  for (let r = onlyRow ?? 0; r < (onlyRow === undefined ? limit : onlyRow + 1); r++) {
    const cells = (table[r] ?? []).map(text);
    const map: ColumnMap = { headerRow: r, rollCol: -1, nameCol: -1, questionCols: {}, stringCol: -1 };
    cells.forEach((h, c) => {
      if (!h) return;
      const qm = h.match(QUESTION_RE);
      if (qm) {
        const q = Number(qm[1]);
        if (q >= 1 && q <= 500 && map.questionCols[q] === undefined) { map.questionCols[q] = c; return; }
      }
      if (map.rollCol < 0 && ROLL_RE.test(h)) { map.rollCol = c; return; }
      if (map.nameCol < 0 && NAME_RE.test(h) && !NOT_NAME_RE.test(h)) { map.nameCol = c; return; }
      if (map.stringCol < 0 && STRING_RE.test(h)) { map.stringCol = c; return; }
    });
    const qCount = Object.keys(map.questionCols).length;
    const score = qCount + (map.rollCol >= 0 ? 50 : 0) + (map.nameCol >= 0 ? 10 : 0) + (map.stringCol >= 0 ? 20 : 0);
    if (score > bestScore) { bestScore = score; best = map; }
  }
  // Only number headers ("1", "2", ...) and no roll header: fine, keep them.
  // Answer-string column only counts when there are no question columns.
  if (Object.keys(best.questionCols).length >= 5) best.stringCol = -1;
  return best;
}

/** Split an answer string like "AB-D C" or "A,B,,D" into one answer per question. */
export function splitAnswerString(s: string, count: number): string[] {
  const v = s.trim();
  if (/[,;|]/.test(v)) return v.split(/[,;|]/).map(x => x.trim()).slice(0, count);
  // One character per question; space, dash, dot, underscore or 0 = blank.
  return v.split("").map(ch => (/[\s\-._0]/.test(ch) ? "" : ch)).slice(0, count);
}

const KEY_ROLL_RE = /^(answer\s*)?key$|^ans(wer)?\s*key$|^key$|^master$|^correct(\s*answers?)?$/i;

/** True for a row that is the answer key (many OMR exports put it first). */
export function isKeyRow(roll: string, name: string): boolean {
  return KEY_ROLL_RE.test(roll.trim()) || KEY_ROLL_RE.test(name.trim());
}

/**
 * Table -> responses. Rows without a roll number are skipped. A row whose roll
 * or name says "Answer key" is returned separately as the key.
 */
export function readResponses(
  table: Cell[][], map: ColumnMap, count: number,
): { rows: ParsedResponse[]; keyRow: string[] | null; skipped: number; duplicates: string[] } {
  const rows: ParsedResponse[] = [];
  let keyRow: string[] | null = null;
  let skipped = 0;
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (let r = map.headerRow + 1; r < table.length; r++) {
    const cells = table[r] ?? [];
    const roll = map.rollCol >= 0 ? text(cells[map.rollCol]).replace(/\.0+$/, "") : "";
    const name = map.nameCol >= 0 ? text(cells[map.nameCol]) : "";
    let answers: string[];
    if (map.stringCol >= 0) {
      answers = splitAnswerString(text(cells[map.stringCol]), count);
    } else {
      answers = [];
      for (let q = 1; q <= count; q++) {
        const c = map.questionCols[q];
        answers.push(c === undefined ? "" : text(cells[c]));
      }
    }
    while (answers.length < count) answers.push("");
    if (isKeyRow(roll, name)) { keyRow = answers; continue; }
    if (!roll) { if (cells.some(c => text(c))) skipped++; continue; }
    if (seen.has(roll)) { duplicates.push(roll); continue; }
    seen.add(roll);
    rows.push({ rollNo: roll, name, answers });
  }
  return { rows, keyRow, skipped, duplicates };
}

/**
 * Pasted answer key -> question -> answer. Accepts:
 *  - one per line: "1 A", "1. A", "1) B", "Q1 - C", "1,A"
 *  - a run of letters: "ABCDABCD..." (question 1 first)
 *  - one answer per line without numbers
 */
export function parseKeyText(input: string, startAt = 1): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = input.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const numbered = lines.filter(l => /^\D{0,3}\d{1,3}\s*[.):,\-\s]\s*\S/.test(l));
  if (numbered.length >= Math.max(1, Math.ceil(lines.length / 2))) {
    for (const l of lines) {
      // Several pairs per line are fine: "1 A  2 B  3 C"
      const re = /(?:^|\s|,|;)(?:q\.?\s*)?(\d{1,3})\s*[.):\-,]?\s*([A-Za-z0-9.:/|\-]+(?:\s*(?:\/|or)\s*[A-Za-z0-9.:\-]+)*)/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(l))) out[m[1]!] = m[2]!.trim();
    }
    return out;
  }
  if (lines.length === 1 && /^[A-Da-d\-*\s]+$/.test(lines[0]!) && lines[0]!.replace(/\s/g, "").length > 3) {
    lines[0]!.replace(/\s/g, "").split("").forEach((ch, i) => { out[String(startAt + i)] = ch === "-" ? "" : ch.toUpperCase(); });
    return out;
  }
  lines.forEach((l, i) => { out[String(startAt + i)] = l; });
  return out;
}

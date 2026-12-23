/** Reads an Excel or CSV file into the rows of the sheets. It judges only the form; what the rows say is judged in book.ts. */
import readExcelFile from "read-excel-file/universal-single-thread";
import { type Connection, connectionOf, DIRECT, headingOf, locate } from "./connection.ts";
import { type SheetKind, SHEETS } from "./spec.ts";

export type Cell = string | number | null;
export interface Row { row: number; cells: Record<string, Cell> }
/** Everything the engine is given: the rows of each sheet, by the keys of spec.ts. It is also what is saved. */
export type Book = Partial<Record<SheetKind, Row[]>>;

const cell = (x: unknown): Cell => {
  if (x === null || x === undefined) return null;
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  if (typeof x === "number") return x;
  if (typeof x === "boolean") return x ? "yes" : "no";
  const s = String(x).trim();
  return s === "" ? null : s;
};

function recognise(data: unknown[][], names: Connection): { kind: SheetKind; rows: Row[] } | null {
  const top = data.findIndex((r) => r.filter((x) => cell(x) !== null).length > 1);
  if (top < 0) return null;
  // The sheet whose required columns are all there; the one that knows most of the headings where several fit.
  const fits = SHEETS.map((s) => ({ s, at: locate(s.kind, data[top], names) }))
    .filter(({ s, at }) => s.columns.every((c, i) => !c.required || at[i] >= 0)).sort((a, b) => b.at.filter((i) => i >= 0).length - a.at.filter((i) => i >= 0).length);
  // Some sheets require nothing that others do not have as well; one column tells them. A trial balance without tags is the one to compare with.
  const mark: Partial<Record<SheetKind, string>> = { accounts: "target", balances: "code", countries: "iir" };
  const found = fits.find(({ s, at }) => !mark[s.kind] || at[s.columns.findIndex((c) => c.key === mark[s.kind])] >= 0);
  if (!found) return null;
  const rows: Row[] = [];
  data.slice(top + 1).forEach((r, i) => {
    const cells = Object.fromEntries(found.s.columns.map((c, k) => [c.key, found.at[k] < 0 ? null : cell(r[found.at[k]])]));
    if (Object.values(cells).every((x) => x === null)) return;
    // The template explains its headings in a second row.
    if (i === 0 && found.s.columns.every((c) => cells[c.key] === null || cells[c.key] === c.label)) return;
    rows.push({ row: top + i + 2, cells });
  });
  return { kind: found.s.kind, rows };
}

function decode(bytes: Uint8Array): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("euc-kr").decode(bytes); }
}
/** Values between quotes may hold the delimiter, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const first = text.slice(0, text.indexOf("\n") + 1 || undefined), delimiter = [",", ";", "\t", "|"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [[]];
  let value = "", quoted = false;
  const next = () => { rows[rows.length - 1].push(value); value = ""; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') value += c; else if (text[i + 1] === '"') { value += c; i++; } else quoted = false; }
    else if (c === '"' && value.trim() === "") { quoted = true; value = ""; }
    else if (c === delimiter) next();
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; next(); rows.push([]); }
    else value += c;
  }
  if (quoted) throw new Error("The CSV file cannot be read: a quotation mark is not closed.");
  next();
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

/**
 * known: what was read before, whose sheets Settings and Names may already connect the headings of this file. A file that
 * brings these two sheets itself is read with them.
 */
export async function readFile(name: string, bytes: Uint8Array, known: Book = {}): Promise<Book> {
  let sheets: { sheet: string; data: unknown[][] }[];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try { sheets = await readExcelFile(bytes.slice().buffer as ArrayBuffer) as unknown as typeof sheets; } catch { throw new Error(`${name} cannot be read as an Excel file. Check whether it has a password.`); }
  } else if (/\.xls$/i.test(name)) throw new Error("The old .xls format cannot be read. Save the file as .xlsx or CSV.");
  else sheets = [{ sheet: name, data: parseCsv(decode(bytes).replace(/^\ufeff/, "")) }];

  const out: Book = {}, take = (names: Connection, only: (k: SheetKind) => boolean) => {
    for (const s of sheets) {
      const found = recognise(s.data, names);
      if (found && only(found.kind)) out[found.kind] = [...(out[found.kind] ?? []), ...found.rows];
    }
  };
  const first = (k: SheetKind) => k === "settings" || k === "names";
  take(DIRECT, first);
  const names = connectionOf(out.names ?? known.names, preset(out) ?? preset(known)).connection;
  take(names, (k) => !first(k));
  if (!Object.keys(out).length) {
    const s = SHEETS.find((x) => x.kind === "balances")!, wanted = s.columns.filter((c) => c.required || c.key === "code").map((c) => headingOf("balances", c, names));
    throw new Error(`${name}: no sheet with the headings of the engine was found. A tagged trial balance needs ${wanted.join(", ")}. If your headings differ, connect them in the sheet Names.`);
  }
  return out;
}
const preset = (b: Book): string | null => { const v = b.settings?.find((r) => String(r.cells.field ?? "").trim() === "names_preset")?.cells.value; return v ? String(v).trim() : null; };

/** Numbers as an ERP writes them, a minus behind the number included. undefined: not a number. */
export function toNumber(x: Cell): number | null | undefined {
  if (x === null) return null;
  if (typeof x === "number") return x;
  let s = x.replace(/[\s\u00a0]/g, "");
  if (s.endsWith("-")) s = `-${s.slice(0, -1)}`;
  // Thousands may be set off by commas; a comma as the decimal sign would be ambiguous and is refused.
  if (!/^[-+]?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s)) return undefined;
  return Number(s.replaceAll(",", ""));
}
/** A day as 2025-06-30. Excel gives dates as such, a CSV file as text. undefined: not a day. */
export function toDay(x: Cell): string | null | undefined {
  if (x === null) return null;
  const m = /^(\d{4})[-./]?(\d{2})[-./]?(\d{2})$/.exec(String(x).trim());
  if (!m) return undefined;
  const day = `${m[1]}-${m[2]}-${m[3]}`, d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(day) ? day : undefined;
}
/** yes, no, and what else people write for them. undefined: neither. */
export function toYes(x: Cell): boolean | null | undefined {
  if (x === null) return null;
  const s = String(x).trim().toLowerCase();
  return ["yes", "y", "true", "1", "x"].includes(s) ? true : ["no", "n", "false", "0", "-"].includes(s) ? false : undefined;
}
/** Keys compare without leading zeros, which Excel drops and an ERP keeps. */
export const toKey = (x: Cell | undefined) => String(x ?? "").trim().toUpperCase().replace(/^0+(?=\d+$)/, "");

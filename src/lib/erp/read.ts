/** Reads an Excel or CSV file into the rows of the interface. It judges only the form; what fits the books is checked in db/erp.ts. */
import { parse } from "csv-parse/sync";
import readExcelFile from "read-excel-file/node";
import { type Column, type SheetKind, SHEETS } from "./spec.ts";

export type Cell = string | number | null;
export interface Row { row: number; cells: Record<string, Cell> }
export type Workbook = Partial<Record<SheetKind, Row[]>>;

/** YY1_P2CODE_COB, ZZP2CODE and P2CODE are the same field: SAP makes a company put its own prefix before it. */
const heading = (x: unknown) => String(x ?? "").trim().toUpperCase().replace(/^(YY1_|ZZ1_|ZZ_?|YY_?)(?=P2)/, "").replace(/^(P2\w+?)_(COB|JEI)$/, "$1");
const cell = (x: unknown): Cell => {
  if (x === null || x === undefined) return null;
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  if (typeof x === "number") return x;
  const s = String(x).trim();
  return s === "" ? null : s;
};
const same = (c: Column, h: string) => h === c.field || h === c.label || Boolean(c.aliases?.includes(h));

function recognise(data: unknown[][]): { kind: SheetKind; rows: Row[] } | null {
  const top = data.findIndex((r) => r.filter((x) => cell(x) !== null).length > 1);
  if (top < 0) return null;
  const heads = data[top].map(heading);
  // The sheet whose required columns are all there; the one that knows most of the headings where several fit.
  const fits = SHEETS.map((s) => ({ s, at: s.columns.map((c) => heads.findIndex((h) => same(c, h))) }))
    .filter(({ s, at }) => s.columns.every((c, i) => !c.required || at[i] >= 0)).sort((a, b) => b.at.filter((i) => i >= 0).length - a.at.filter((i) => i >= 0).length);
  // A mapping file needs nothing but the account by rule, which every journal has as well.
  const found = fits.find(({ s, at }) => s.kind !== "accounts" || at[s.columns.findIndex((c) => c.key === "target")] >= 0);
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

export async function readFile(name: string, bytes: Uint8Array): Promise<Workbook> {
  let sheets: { sheet: string; data: unknown[][] }[];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try { sheets = await readExcelFile(Buffer.from(bytes)) as typeof sheets; } catch { throw new Error("엑셀 파일을 읽을 수 없습니다. 암호가 걸렸는지 확인해 주세요."); }
  } else if (/\.xls$/i.test(name)) throw new Error("옛 형식(.xls)은 읽을 수 없습니다. .xlsx나 CSV로 저장해 주세요.");
  else {
    const text = decode(bytes), first = text.slice(0, text.indexOf("\n") + 1 || undefined);
    const delimiter = [",", ";", "\t", "|"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    try { sheets = [{ sheet: name, data: parse(text, { delimiter, bom: true, relax_column_count: true, skip_empty_lines: true }) as unknown[][] }]; } catch (e) { throw new Error(`CSV를 읽을 수 없습니다: ${(e as Error).message}`); }
  }
  const out: Workbook = {};
  for (const s of sheets) {
    const found = recognise(s.data);
    if (found) out[found.kind] = [...(out[found.kind] ?? []), ...found.rows];
  }
  if (!Object.keys(out).length) throw new Error("규격에 맞는 시트를 찾지 못했습니다. 첫 줄에 RBUKRS, BELNR 같은 열 이름이 있는지 확인해 주세요.");
  return out;
}

/** Numbers as SAP writes them, a minus behind the number included. undefined: not a number. */
export function toNumber(x: Cell): number | null | undefined {
  if (x === null) return null;
  if (typeof x === "number") return x;
  let s = x.replace(/[\s\u00a0]/g, "");
  if (s.endsWith("-")) s = `-${s.slice(0, -1)}`;
  // Thousands may be set off by commas; a comma as the decimal sign would be ambiguous and is refused.
  if (!/^[-+]?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s)) return undefined;
  return Number(s.replaceAll(",", ""));
}
/** YYYY-MM-DD, or null where it is no date. */
export function toDate(x: Cell): string | null {
  const m = String(x ?? "").match(/^(\d{4})[-./]?(\d{2})[-./]?(\d{2})$/);
  if (!m) return null;
  const s = `${m[1]}-${m[2]}-${m[3]}`, d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}
/** Keys compare without leading zeros, which Excel drops and SAP keeps. */
export const toKey = (x: Cell) => String(x ?? "").trim().toUpperCase().replace(/^0+(?=\d+$)/, "");

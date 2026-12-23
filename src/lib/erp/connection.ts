/** How the names and tag values of a company meet those of the interface. */
import { codesOf, joined, p2Code, P2_CODES } from "./codes.ts";
import { PRESETS } from "./presets.ts";
import type { Row } from "./read.ts";
import { type Column, type SheetKind, sheetOf, SHEETS } from "./spec.ts";

export interface Connection {
  /** An example of PRESETS to start from. */
  preset: string | null;
  /** Names of the company itself, by sheet and column. They come before every other. */
  columns: Partial<Record<SheetKind, Record<string, string>>>;
  /** Tag values of the company, and the tags of the interface each stands for. */
  tags: Record<string, string>;
}
export const DIRECT: Connection = { preset: null, columns: {}, tags: {} };

export const plain = (x: unknown) => String(x ?? "").trim().toUpperCase();

/** Where each column of a sheet stands among the headings of a file; -1 where it is missing. */
export function locate(kind: SheetKind, headings: unknown[], c: Connection): number[] {
  const columns = sheetOf(kind).columns, preset = c.preset ? PRESETS[c.preset] : undefined, own = c.columns[kind] ?? {}, heads = headings.map(plain);
  const mine = columns.map((x) => (own[x.key] ? heads.indexOf(plain(own[x.key])) : -1)), taken = new Set(mine.filter((i) => i >= 0));
  const find = (test: (h: string) => boolean) => heads.findIndex((h, i) => h !== "" && !taken.has(i) && test(h));
  return columns.map((x, k) => {
    // A saved input has our headings whatever the names of the company are.
    if (mine[k] >= 0) return mine[k];
    const names = preset?.columns[kind]?.[x.key]?.names ?? [], at = find((h) => names.includes(preset?.clean?.(h) ?? h));
    return at >= 0 ? at : find((h) => h === plain(x.field) || h === plain(x.label));
  });
}
/** The heading a company would see for a column. */
export const headingOf = (kind: SheetKind, x: Column, c: Connection) => c.columns[kind]?.[x.key] || (c.preset && PRESETS[c.preset]?.columns[kind]?.[x.key]?.names[0]) || x.field;

/**
 * The tags a value stands for: one, or several set apart by a space, a comma, a plus or a slash. A value nobody has
 * connected stays as it is, whole, and waits for accounting.
 */
export function tagOf(value: string | null, c: Connection): string | null {
  if (!value) return null;
  const v = plain(value), one = (x: string) => c.tags[x] ?? p2Code(x)?.code ?? P2_CODES.find((k) => plain(k.name) === x)?.code;
  const pieces = one(v) ? [v] : v.split(/[,;+/]/).map((x) => x.trim()).filter(Boolean).flatMap((x) => (one(x) ? [x] : x.split(/\s+/))), codes = pieces.map(one);
  return codes.every((x) => x !== undefined) ? joined(codes.flatMap(codesOf)) : v;
}

/** Reads the sheets Settings and Names. What cannot be read is returned as faults. */
export function connectionOf(names: Row[] = [], preset: string | null = null): { connection: Connection; faults: string[] } {
  const connection: Connection = { preset, columns: {}, tags: {} }, faults: string[] = [], at = (r: Row) => `Names, row ${r.row}`;
  for (const r of names) {
    const [sheet, key, name] = ["sheet", "key", "name"].map((k) => String(r.cells[k] ?? "").trim());
    if (!sheet || !key || !name) { faults.push(`${at(r)}: sheet, key and own_name are all needed`); continue; }
    if (plain(sheet) === "TAG") {
      const codes = tagOf(key, DIRECT);
      if (!codes || !codesOf(codes).every((c) => p2Code(c))) faults.push(`${at(r)}: unknown tag ${key}`);
      else connection.tags[plain(name)] = codes;
      continue;
    }
    const s = SHEETS.find((x) => plain(x.name) === plain(sheet) || plain(x.kind) === plain(sheet)), c = s?.columns.find((x) => plain(x.field) === plain(key) || plain(x.label) === plain(key));
    if (!s || !c) faults.push(`${at(r)}: ${s ? `${s.name} has no column ${key}` : `there is no sheet ${sheet}`}`);
    else if (Object.entries(connection.columns[s.kind] ?? {}).some(([k, x]) => k !== c.key && plain(x) === plain(name))) faults.push(`${at(r)}: ${name} already stands for another column of ${s.name}`);
    else (connection.columns[s.kind] ??= {})[c.key] = name;
  }
  return { connection, faults };
}

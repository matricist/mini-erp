/** How the names and tag values of a company meet those of the interface. */
import { p2Code, P2_CODES } from "./codes.ts";
import { PRESETS } from "./presets.ts";
import { type Column, type SheetKind, sheetOf } from "./spec.ts";

export interface Connection {
  /** An example of PRESETS to start from. */
  preset: string | null;
  /** Names of the company itself, by sheet and column. They come before every other. */
  columns: Partial<Record<SheetKind, Record<string, string>>>;
  /** Tag values of the company, and the tag of the interface each stands for. */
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
    if (own[x.key]) return mine[k];
    const names = preset?.columns[kind][x.key]?.names ?? [], at = find((h) => names.includes(preset?.clean?.(h) ?? h));
    return at >= 0 ? at : find((h) => h === plain(x.field) || h === plain(x.label));
  });
}
/** The heading a company would see for a column. */
export const headingOf = (kind: SheetKind, x: Column, c: Connection) => c.columns[kind]?.[x.key] || (c.preset && PRESETS[c.preset]?.columns[kind][x.key]?.names[0]) || x.field;

/** The tag a value stands for. A value nobody has connected stays as it is, and waits for accounting. */
export function tagOf(value: string | null, c: Connection): string | null {
  if (!value) return null;
  const v = plain(value);
  return c.tags[v] ?? p2Code(v)?.code ?? P2_CODES.find((x) => plain(x.name) === v)?.code ?? v;
}

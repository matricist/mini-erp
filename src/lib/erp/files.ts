/** The files that go out: the template, the input as it stands, and the entries for the ERP. */
import { ACCOUNTS, CATEGORIES } from "../accounts.ts";
import { ELECTION_KEYS, ELECTIONS } from "../pillar2/elections.ts";
import { type Line, type Page, workbook } from "../workbook.ts";
import { P2_CODES } from "./codes.ts";
import { ENTRIES } from "./entries.ts";
import { SETTINGS } from "./info.ts";
import type { Next } from "../run.ts";
import type { Book } from "./read.ts";
import { POSTING_COLUMNS, type Sheet, SHEETS } from "./spec.ts";

type Cells = (string | number | null)[];
const isManaged = (s: Sheet, cells: Cells) => /^M\d/i.test(String(cells[s.columns.findIndex((c) => c.key === "item")] ?? "").trim());
/** Managed items get a sheet of their own beside the balances brought forward, in the same form. */
function pagesOf(s: Sheet, rows: Cells[]): Page[] {
  const page = (name: string, list: Cells[]): Page => ({ name, raw: true, widths: s.columns.map((c) => Math.max(12, Math.min(34, c.label.length + 4))), sticky: 2, lines: [
    { cells: s.columns.map((c) => c.field), style: "head" }, { cells: s.columns.map((c) => c.label), style: "note" }, ...list.map((cells): Line => ({ cells }))] });
  return s.kind === "entries" ? [page("Brought forward", rows.filter((r) => !isManaged(s, r))), page("Managed items", rows.filter((r) => isManaged(s, r)))] : [page(s.name, rows)];
}
/** The input as a workbook that can be opened again. */
export const bookPages = (b: Book): Page[] => SHEETS.flatMap((s) => (b[s.kind]?.length ? pagesOf(s, b[s.kind]!.map((r) => s.columns.map((c) => r.cells[c.key] ?? null))) : []));
export const bookFile = (b: Book) => workbook(bookPages(b));

const list = (name: string, widths: number[], head: string[], rows: (string | null | undefined)[][]): Page => ({ name, widths, sticky: 1, lines: [{ cells: head, style: "head" }, ...rows.map((cells): Line => ({ cells }))] });
/** example: with the example rows, so that the file can be read; without, ready to be filled in. */
export function templatePages(example = false): Page[] {
  const need = (x?: { what: string; required: boolean }) => x && `${x.required ? "Required" : "Optional"}. ${x.what}`;
  return [
    { name: "Read me", widths: [30, 110], lines: [
      { cells: ["Input of the Pillar 2 engine"], style: "title" }, { cells: [] }, ...SHEETS.map((s): Line => ({ cells: [s.name, s.note] })), { cells: [] },
      ...["Every sheet can also be a CSV file of its own. Sheets that are not used can stay empty or be deleted.",
        "The first row holds the headings. Their order does not matter, and the second row can be deleted. Headings of your own can be connected in the sheet Names.",
        "Amounts of the trial balance are in the currency of the company, debit positive and credit negative. Commas between thousands and a minus behind the number are understood; the decimal sign is a point.",
        "Rows without a tag that need one are listed for review. A trial balance that does not fit is left out of the calculation and listed with the reason."].map((x): Line => ({ cells: ["", x] })),
    ] },
    ...SHEETS.flatMap((s) => pagesOf(s, example ? s.example : [])),
    list("Columns", [26, 20, 34, 10, 10, 90], ["Sheet", "Heading", "Name", "Type", "Required", "Note"], SHEETS.flatMap((s) => s.columns.map((c) => [s.name, c.field, c.label, c.type, c.required ? "yes" : "", [c.note, c.options?.map(([v, l]) => `${v} ${l}`).join("; ")].filter(Boolean).join(". ")]))),
    list("Fields", [22, 60, 18, 30, 60, 44], ["Field", "Setting", "Part", "While empty", "Note", "XML element"], SETTINGS.map((x) => [x.field, x.label, x.part, x.required ? "Required" : x.otherwise, [x.note, x.options?.map(([v, l]) => `${v} ${l}`).join("; ")].filter(Boolean).join(". "), x.element])),
    list("Tags", [8, 44, 16, 90, 60, 50], ["Tag", "Name", "Article", "Meaning", "Tag amount", "Tag rate"], P2_CODES.map((c) => [c.code, c.name, c.article, c.meaning, need(c.base), need(c.rate)])),
    list("Items", [10, 14, 70, 16, 12, 34, 40, 80, 70], ["Item", "Changes the tax", "Name", "Article", "Given for", "Year", "Counterparty", "XML element", "Note"],
      ENTRIES.map((e) => [e.code, e.effect === "tax" ? "yes" : "no", e.name, e.article, e.of === "company" ? "company" : "jurisdiction", e.year, e.partner, e.element, e.note])),
    list("Election codes", [12, 14, 60, 14, 14, 90], ["Election", "Article", "Name", "Given for", "Term", "Note"],
      ELECTION_KEYS.map((k) => { const e = ELECTIONS[k]; return [k, e.article, e.name, e.scope, { five: "five years", annual: "one year", once: "first return" }[e.term], e.note]; })),
    list("Engine accounts", [10, 40, 12], ["target", "Name", "Kind"], ACCOUNTS.map((a) => [a.code, a.name, CATEGORIES[a.category]])),
  ];
}
export const template = (example = false) => workbook(templatePages(example));

export interface Posting { company: string; date: string; currency: string; reference: string; description: string; lines: { account: string; amount: number }[] }
/** One row for each line of the entries. */
export const postingRows = (entries: Posting[]): (string | number)[][] =>
  entries.flatMap((p) => p.lines.map((l, i) => [p.company, p.date, p.currency, p.reference, p.description, i + 1, l.account, l.amount > 0 ? l.amount : "", l.amount < 0 ? -l.amount : ""]));
export const postingPage = (entries: Posting[]): Page => ({ name: "Top-up tax entries", raw: true, widths: POSTING_COLUMNS.map(([, l]) => Math.max(14, l.length * 2)), sticky: 2, lines: [
  { cells: POSTING_COLUMNS.map(([f]) => f), style: "head" }, { cells: POSTING_COLUMNS.map(([, l]) => l), style: "note" },
  // Numbers of accounts and companies stay texts, so that zeros in front survive.
  ...postingRows(entries).map((cells): Line => ({ cells }))] });

/** What the ERP keeps from this year. The first two sheets have the form of the input, so they can be put into next year's. */
export function nextPages(n: Next): Page[] {
  const sheet = (kind: "entries" | "countries", rows: Record<string, string | number | null>[]) => { const s = SHEETS.find((x) => x.kind === kind)!; return pagesOf(s, rows.map((r) => s.columns.map((c) => r[c.key] ?? null)))[0]; };
  return [
    sheet("entries", n.balances.map((b) => ({ item: b.item, company: b.company || null, country: b.company ? null : b.jurisdiction, value: b.amount }))),
    sheet("countries", n.countries.map((c) => ({ country: c.jurisdiction, onceOut: c.onceOut ? "yes" : "no", revenue1: c.revenue1, income1: c.income1, fanil1: c.fanil1, revenue2: c.revenue2, income2: c.income2, fanil2: c.fanil2 }))),
    list("Movements", [8, 60, 14, 14, 24], ["Item", "Name", "Jurisdiction", "Company", "Amount"], []),
    list("Records", [22, 14, 30, 10, 46, 46], ["Section", "Jurisdiction", "Subgroup", "Type", "DocRefId", "CorrDocRefId"], [["MessageSpec", "", "", "", n.messageRefId, ""], ...n.records.map((r) => [r.section, r.jurisdiction, r.subgroup, r.type, r.docRefId, r.corrDocRefId])]),
  ].map((p) => (p.name === "Movements" ? { ...p, lines: [p.lines[0], ...n.movements.map((m): Line => ({ cells: [m.item, m.name, m.jurisdiction, m.company, m.amount] }))] } : p));
}
export const nextFile = (n: Next) => workbook(nextPages(n));

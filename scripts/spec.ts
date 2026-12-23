/** Writes the tables of docs/interface.md and docs/sap-example.md from the engine itself. Run after changing src/lib/erp. */
import { readFileSync, writeFileSync } from "node:fs";
import { P2_CODES } from "../src/lib/erp/codes.ts";
import { type Input, INPUTS, ITEM_INPUTS, type Source } from "../src/lib/erp/coverage.ts";
import { ENTRIES } from "../src/lib/erp/entries.ts";
import { SETTINGS } from "../src/lib/erp/info.ts";
import { BASIS, OVERLAPS } from "../src/lib/erp/overlaps.ts";
import { type Origin, PRESETS } from "../src/lib/erp/presets.ts";
import { POSTING_COLUMNS, SHEETS } from "../src/lib/erp/spec.ts";
import { ELECTION_KEYS, ELECTIONS } from "../src/lib/pillar2/elections.ts";
import { type ItemCode, itemName } from "../src/lib/pillar2/items.ts";

const table = (head: string[], rows: string[][]) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
const need = (x?: { what: string; required: boolean }) => (x ? `${x.required ? "**Required**" : "Optional"}. ${x.what}` : "");
const effect = (c: (typeof P2_CODES)[number]) => (c.items.length ? c.items.map((i: ItemCode) => `${itemName(i)} (${i})`).join(", ") : c.tag ? "Only how it is calculated" : "None");
const inputs = (source: Source) => table(["Input", "Content", source === "tag" ? "Accounts or tags" : source === "data" ? "Where it is entered" : "At present"], [...INPUTS, ...ITEM_INPUTS].filter((x) => x.source === source).map((x: Input) => [x.input, x.what, x.from]));
const items = (effect: "tax" | "return") => table(["Item", "Name", "Article", "Given for", "Value", "Year / counterparty", "XML element", "Note"], ENTRIES.filter((e) => e.effect === effect).map((e) => [`\`${e.code}\``, e.name, e.article, e.of === "company" ? "company" : "jurisdiction", e.value, [e.year, e.partner].filter(Boolean).join(" / "), `\`${e.element}\``, e.note ?? ""]));
const ORIGIN: Record<Origin, string> = { standard: "SAP standard", custom: "**Added development**", ours: "Not in SAP" };

/** The tables of each document, by the name of their place in it. */
export const DOCS: Record<string, Record<string, () => string>> = {
  "docs/interface.md": {
    sheets: () => SHEETS.map((s) => `#### ${s.name}\n\n${s.note}\n\n${table(["Column", "Name", "Type", "Required", "Note"], s.columns.map((c) => [`\`${c.field}\``, c.label, c.type, c.required ? "yes" : "", [c.note, c.options?.map(([v, l]) => `\`${v}\` ${l}`).join("; ")].filter(Boolean).join(". ")]))}`).join("\n\n"),
    codes: () => table(["Tag", "Name", "Article", "Meaning", "Tag amount", "Tag rate", "Adjustment it changes"], P2_CODES.map((c) => [`\`${c.code}\``, c.name, c.article, c.meaning, need(c.base), need(c.rate), effect(c)])),
    overlaps: () => table(["Tags", "Together with", "Result", "Why", "Article", "Basis"], OVERLAPS.map((o) => [o.a.join(", "), o.b.join(", "), o.result === "both" ? "Both count" : `${o.a.length > 1 ? "The first tags prevail" : `${o.a[0]} prevails`}`, o.why, o.article, `[${BASIS[o.basis]}](${o.source.split(" ")[0]})${o.source.includes(" ") ? ` ${o.source.slice(o.source.indexOf(" ") + 1)}` : ""}`])),
    fields: () => table(["Field", "Setting", "While empty", "Note", "XML element"], SETTINGS.map((x) => [`\`${x.field}\``, x.label, x.required ? "**Required**" : x.otherwise ?? "", [x.note, x.options?.map(([v, l]) => `\`${v}\` ${l}`).join("; ")].filter(Boolean).join(". "), x.element ? `\`${x.element}\`` : ""])),
    brought: () => items("tax"), managed: () => items("return"),
    elections: () => table(["Election", "Article", "Name", "Given for", "Term", "Note"], ELECTION_KEYS.map((k) => { const e = ELECTIONS[k]; return [`\`${k}\``, e.article, e.name, e.scope, { five: "five years", annual: "one year", once: "first return" }[e.term], e.note]; })),
    posting: () => table(["Column", "Name"], POSTING_COLUMNS.map(([f, l]) => [`\`${f}\``, l])),
    tagged: () => inputs("tag"), data: () => inputs("data"), missing: () => inputs("none"),
  },
  "docs/sap-example.md": {
    names: () => SHEETS.filter((s) => PRESETS.sap.columns[s.kind]).map((s) => `#### ${s.name}\n\n${table(["Column", "Name", "SAP", "Origin"], s.columns.map((c) => { const x = PRESETS.sap.columns[s.kind]![c.key]; return [`\`${c.field}\``, c.label, x.names.map((n) => `\`${n}\``).join(", "), ORIGIN[x.origin]]; }))}`).join("\n\n"),
  },
};
/** The document with its tables made anew. */
export const refreshed = (name: string, doc: string) => Object.entries(DOCS[name]).reduce((s, [place, make]) => {
  const [from, to] = [`<!-- ${place} -->`, `<!-- /${place} -->`], a = s.indexOf(from), b = s.indexOf(to);
  if (a < 0 || b < a) throw new Error(`${name}: the place for the table ${place} is missing.`);
  return `${s.slice(0, a + from.length)}\n${make()}\n${s.slice(b)}`;
}, doc);

if (import.meta.main) for (const name of Object.keys(DOCS)) writeFileSync(name, refreshed(name, readFileSync(name, "utf8")));

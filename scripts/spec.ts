/** Writes the tables of docs/sap-interface.md from the interface itself. Run after changing codes.ts or spec.ts. */
import { readFileSync, writeFileSync } from "node:fs";
import { P2_CODES } from "../src/lib/erp/codes.ts";
import { ORIGIN } from "../src/lib/erp/files.ts";
import { POSTING_COLUMNS, SHEETS } from "../src/lib/erp/spec.ts";
import type { ItemCode } from "../src/lib/pillar2/items.ts";
import { itemName } from "../src/lib/pillar2/items.ts";

const DOC = "docs/sap-interface.md";
const table = (head: string[], rows: string[][]) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
const need = (x?: { what: string; required: boolean }) => (x ? `${x.required ? "**필수**" : "선택"}. ${x.what}` : "");
const effect = (c: (typeof P2_CODES)[number]) => (c.items.length ? c.items.map((i: ItemCode) => `${itemName(i)} (${i})`).join(", ") : c.tag ? "계산 방식만 바뀜" : "없음");

const TABLES: Record<string, () => string> = {
  sheets: () => SHEETS.map((s) => `#### ${s.name}\n\n${s.note}\n\n${table(["열", "이름", "형식", "필수", "구분", "설명"], s.columns.map((c) => [`\`${c.field}\``, c.label, c.type, c.required ? "필수" : "", ORIGIN[c.origin], c.note]))}`).join("\n\n"),
  codes: () => table(["P2CODE", "이름", "모델규정", "붙이는 때", "P2BASE", "P2RATE", "바뀌는 조정"], P2_CODES.map((c) => [`\`${c.code}\``, c.name, c.article, c.when, need(c.base), need(c.rate), effect(c)])),
  posting: () => table(["열", "이름"], POSTING_COLUMNS.map(([f, l]) => [`\`${f}\``, l])),
};
/** The document with its tables made anew. */
export const refreshed = (doc: string) => Object.entries(TABLES).reduce((s, [name, make]) => {
  const [from, to] = [`<!-- ${name} -->`, `<!-- /${name} -->`], a = s.indexOf(from), b = s.indexOf(to);
  if (a < 0 || b < a) throw new Error(`${DOC}: ${name} 표의 자리가 없습니다.`);
  return `${s.slice(0, a + from.length)}\n${make()}\n${s.slice(b)}`;
}, doc);

if (import.meta.main) writeFileSync(DOC, refreshed(readFileSync(DOC, "utf8")));

/** Writes the tables of docs/interface.md and docs/sap-example.md from the interface itself. Run after changing src/lib/erp. */
import { readFileSync, writeFileSync } from "node:fs";
import { P2_CODES } from "../src/lib/erp/codes.ts";
import { type Input, INPUTS, ITEM_INPUTS, type Source } from "../src/lib/erp/coverage.ts";
import { type Origin, PRESETS } from "../src/lib/erp/presets.ts";
import { POSTING_COLUMNS, SHEETS } from "../src/lib/erp/spec.ts";
import type { ItemCode } from "../src/lib/pillar2/items.ts";
import { itemName } from "../src/lib/pillar2/items.ts";

const table = (head: string[], rows: string[][]) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
const need = (x?: { what: string; required: boolean }) => (x ? `${x.required ? "**필수**" : "선택"}. ${x.what}` : "");
const effect = (c: (typeof P2_CODES)[number]) => (c.items.length ? c.items.map((i: ItemCode) => `${itemName(i)} (${i})`).join(", ") : c.tag ? "계산 방식만 바뀜" : "없음");
const inputs = (source: Source) => table(["입력값", "내용", source === "tag" ? "태그나 계정" : source === "data" ? "넣는 곳" : "지금은"], [...INPUTS, ...ITEM_INPUTS].filter((x) => x.source === source).map((x: Input) => [x.input, x.what, x.from]));
const ORIGIN: Record<Origin, string> = { standard: "SAP 표준", custom: "**추가 개발**", ours: "SAP에 없음" };

/** The tables of each document, by the name of their place in it. */
export const DOCS: Record<string, Record<string, () => string>> = {
  "docs/interface.md": {
    sheets: () => SHEETS.map((s) => `#### ${s.name}\n\n${s.note}\n\n${table(["열", "이름", "형식", "필수", "설명"], s.columns.map((c) => [`\`${c.field}\``, c.label, c.type, c.required ? "필수" : "", c.note]))}`).join("\n\n"),
    codes: () => table(["태그", "이름", "모델규정", "뜻", "태그 금액", "태그 세율", "바뀌는 조정"], P2_CODES.map((c) => [`\`${c.code}\``, c.name, c.article, c.meaning, need(c.base), need(c.rate), effect(c)])),
    posting: () => table(["열", "이름"], POSTING_COLUMNS.map(([f, l]) => [`\`${f}\``, l])),
    tagged: () => inputs("tag"), data: () => inputs("data"), missing: () => inputs("none"),
  },
  "docs/sap-example.md": {
    names: () => SHEETS.map((s) => `#### ${s.name}\n\n${table(["인터페이스", "이름", "SAP", "구분"], s.columns.map((c) => { const x = PRESETS.sap.columns[s.kind][c.key]; return [`\`${c.field}\``, c.label, x.names.map((n) => `\`${n}\``).join(", "), ORIGIN[x.origin]]; }))}`).join("\n\n"),
  },
};
/** The document with its tables made anew. */
export const refreshed = (name: string, doc: string) => Object.entries(DOCS[name]).reduce((s, [place, make]) => {
  const [from, to] = [`<!-- ${place} -->`, `<!-- /${place} -->`], a = s.indexOf(from), b = s.indexOf(to);
  if (a < 0 || b < a) throw new Error(`${name}: ${place} 표의 자리가 없습니다.`);
  return `${s.slice(0, a + from.length)}\n${make()}\n${s.slice(b)}`;
}, doc);

if (import.meta.main) for (const name of Object.keys(DOCS)) writeFileSync(name, refreshed(name, readFileSync(name, "utf8")));

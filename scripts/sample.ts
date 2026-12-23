/** Writes the sample input to samples/: once with the headings of the engine, once with those of the SAP example. Run after changing scripts/sample-data.ts. */
import { mkdirSync, writeFileSync } from "node:fs";
import { headingOf } from "../src/lib/erp/connection.ts";
import { bookPages } from "../src/lib/erp/files.ts";
import { SHEETS } from "../src/lib/erp/spec.ts";
import { sample } from "./sample-data.ts";
import { workbook } from "../src/lib/workbook.ts";

const plain = sample(), named = { ...plain, settings: [...plain.settings!, { row: 99, cells: { field: "names_preset", value: "sap" } }] };
const pages = bookPages(named), names = { preset: "sap", columns: {}, tags: {} };
for (const p of pages) {
  const s = SHEETS.find((x) => x.name === p.name);
  if (s && s.kind !== "settings") p.lines[0] = { cells: s.columns.map((c) => headingOf(s.kind, c, names)), style: "head" };
}
mkdirSync("samples", { recursive: true });
writeFileSync("samples/sample-2025.xlsx", await workbook(bookPages(plain)));
writeFileSync("samples/sap-example-2025.xlsx", await workbook(pages));

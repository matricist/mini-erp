/** node src/cli.ts <input.xlsx or .csv …> [--schema 1.0|2.0] [--out folder]: from files to files, without a browser. */
import { mkdir, readFile as read, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { nextFile, postingPage, type Book, readFile, returnWorkbook, run, schemaErrors, workbook } from "./node.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { schema: { type: "string" }, out: { type: "string", default: "out" } } });
if (!positionals.length) { console.error("Usage: node src/cli.ts <input.xlsx or .csv …> [--schema 1.0|2.0] [--out folder]"); process.exit(2); }
let book: Book = {};
for (const file of positionals) book = { ...book, ...(await readFile(path.basename(file), await read(file), book)) };
if (values.schema) book = { ...book, settings: [...(book.settings ?? []).filter((r) => r.cells.field !== "schema_version"), { row: 0, cells: { field: "schema_version", value: values.schema } }] };
const r = run(book, { now: new Date() });
for (const p of r.problems) console.log(`${p.stops ? "STOP" : "note"}  ${p.sheet ? `[${p.sheet}] ` : ""}${p.text}`);
for (const a of r.review.open) console.log(`review [balances] Row ${a.row}, ${a.name}, ${a.account} ${a.accountName}, ${a.amount} ${a.currency}: ${a.issue}`);
if (!r.gir?.xml || !r.gir.tree) { console.error("No return was made."); process.exit(1); }
const wrong = await schemaErrors(r.gir.xml), country = (code: string) => r.data!.rules.find((x) => x.jurisdiction === code)?.name ?? code;
for (const w of wrong) console.log(`SCHEMA ${w}`);
await mkdir(values.out, { recursive: true });
await writeFile(path.join(values.out, "gir.xml"), r.gir.xml);
await writeFile(path.join(values.out, "gir.xlsx"), await returnWorkbook(r.gir.tree, { country }));
await writeFile(path.join(values.out, "top-up-tax-entries.xlsx"), await workbook([postingPage(r.entries)]));
await writeFile(path.join(values.out, "next-year.xlsx"), await nextFile(r.next!));
console.log(`Written to ${values.out}: gir.xml, gir.xlsx, top-up-tax-entries.xlsx, next-year.xlsx`);
if (wrong.length) process.exit(1);

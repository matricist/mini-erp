/** The engine for Node: the same functions as in the browser, with the schema files read from this folder. */
import { readFile as read } from "node:fs/promises";
import { mainOf, provideSchemas, type Schemas, TYPES } from "./lib/gir/schema.ts";

provideSchemas(async (version) => {
  const file = (name: string) => read(new URL(`../schemas/gir-${version}/${name}`, import.meta.url), "utf8");
  return { main: await file(mainOf(version)), types: Object.fromEntries(await Promise.all(TYPES.map(async (f) => [f, await file(f)]))) as Schemas["types"] };
});

export { run, type Run } from "./lib/run.ts";
export { type Book, readFile } from "./lib/erp/read.ts";
export { bookFile, nextFile, postingPage, postingRows, template } from "./lib/erp/files.ts";
export { schemaErrors } from "./lib/gir/validate.ts";
export { returnWorkbook } from "./lib/gir/excel.ts";
export { workbook } from "./lib/workbook.ts";

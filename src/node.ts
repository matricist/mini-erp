/** The engine for Node: the same functions as in the browser, with the schema files read from this folder. */
import { readFile as read } from "node:fs/promises";
import { FILES, provideSchemas, type Schemas } from "./lib/gir/schema.ts";

const FOLDER = new URL("../schemas/gir-1.0/", import.meta.url);
provideSchemas(async () => Object.fromEntries(await Promise.all(FILES.map(async (f) => [f, await read(new URL(f, FOLDER), "utf8")]))) as Schemas);

export { run, type Run } from "./lib/run.ts";
export { type Book, readFile } from "./lib/erp/read.ts";
export { bookFile, nextFile, postingPage, postingRows, template } from "./lib/erp/files.ts";
export { schemaErrors } from "./lib/gir/validate.ts";
export { returnWorkbook } from "./lib/gir/excel.ts";
export { workbook } from "./lib/workbook.ts";

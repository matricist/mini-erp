/** The Excel files in the points where Excel is stricter than the programs that merely read them. */
import { readdirSync, readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { sample } from "../scripts/sample-data.ts";
import { bookFile, nextFile, postingPage, returnWorkbook, run, template, workbook } from "../src/node.ts";

const r = run(sample(), { now: new Date("2026-12-01T00:00:00Z") }), samples = new URL("../samples/", import.meta.url);
const files: [string, () => Promise<Uint8Array> | Uint8Array][] = [
  ["template", () => template()], ["saved input", () => bookFile(sample())], ["return", () => returnWorkbook(r.gir!.tree!, { country: (c) => c })],
  ["top-up tax entries", () => workbook([postingPage(r.entries)])], ["figures for next year", () => nextFile(r.next!)],
  ...readdirSync(samples).filter((f) => f.endsWith(".xlsx")).map((f): [string, () => Uint8Array] => [f, () => readFileSync(new URL(f, samples))]),
];

describe("Excel files", () => {
  it.each(files)("%s has nothing for Excel to repair", async (_, make) => {
    const parts = Object.entries(unzipSync(await make())), sheets = parts.filter(([n]) => /^xl\/worksheets\/[^/]+\.xml$/.test(n));
    const names = [...strFromU8(parts.find(([n]) => n === "xl/workbook.xml")![1]).matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => m[1].toLowerCase());
    expect(sheets).toHaveLength(names.length);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[^[\]:*?/\\]{1,31}$/);
    let frozen = 0;
    for (const [name, bytes] of sheets) {
      const xml = strFromU8(bytes), panes = xml.match(/<pane [^>]*>/g) ?? [];
      expect(xml, name).not.toMatch(/<v>(NaN|-?Infinity)?<\/v>/);
      expect(xml, name).not.toContain("<cols></cols>");
      frozen += panes.length;
      // MS-OI29500, 2.1.640: no split of zero. The active pane and the selection have to be in a pane that is there.
      for (const p of panes) {
        const rows = Number(p.match(/ySplit="(\d+)"/)?.[1]), first = `A${rows + 1}`;
        expect(rows, name).toBeGreaterThan(0);
        expect(p).toBe(`<pane ySplit="${rows}" topLeftCell="${first}" activePane="bottomLeft" state="frozen"/>`);
        expect(xml).toContain(`${p}<selection pane="bottomLeft" activeCell="${first}" sqref="${first}"/></sheetView>`);
      }
    }
    expect(frozen).toBeGreaterThan(0);
  });
});

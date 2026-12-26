/** The made-up multinational as companies would send it (tests/fixtures/messy.py): one workbook with mistakes and one corrected. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readFile, run, schemaErrors } from "../src/node.ts";

const file = (name: string) => readFileSync(new URL(`./fixtures/messy/${name}`, import.meta.url));
const load = async (name: string) => run(await readFile(name, file(name), {}), { now: new Date("2026-12-23T00:00:00Z") });

describe("a messy workbook", () => {
  it("says something about every mistake and makes no return", async () => {
    const r = await load("input-with-mistakes.xlsx"), { faults, held, open, differences } = r.review;
    expect(r.gir?.xml ?? null).toBeNull();
    const said: Record<string, string[]> = { faults: faults.map((x) => JSON.stringify(x)), held: held.map((x) => JSON.stringify(x)), open: open.map((x) => JSON.stringify(x)), differences: differences.map((x) => JSON.stringify(x)) };
    const mistakes: { what: string; where: string; words: string[] }[] = JSON.parse(file("mistakes.json").toString());
    expect(mistakes.length).toBeGreaterThan(20);
    expect(mistakes.filter((m) => !said[m.where].some((x) => m.words.every((w) => x.includes(w)))).map((m) => m.what)).toEqual([]);
    // And nothing else.
    expect([held.length, open.length, differences.length]).toEqual([5, 9, 2]);
  });

  it("makes the return that was compared value by value with gir_compare.py --messy", async () => {
    const r = await load("input-corrected.xlsx");
    expect(r.problems.filter((p) => p.stops)).toEqual([]);
    expect([r.review.held, r.review.open, r.review.differences]).toEqual([[], [], []]);
    expect(await schemaErrors(r.gir!.xml!)).toEqual([]);
    expect(r.gir!.xml).toBe(file("gir.xml").toString());
  });
  it("makes a valid return in version 2.0 as well", async () => {
    const b = await readFile("input-corrected.xlsx", file("input-corrected.xlsx"), {}), r = run({ ...b, settings: [...b.settings!, { row: 999, cells: { field: "schema_version", value: "2.0" } }] }, { now: new Date("2026-12-23T00:00:00Z") });
    expect(r.problems.filter((p) => p.stops)).toEqual([]);
    expect(await schemaErrors(r.gir!.xml!)).toEqual([]);
  });
});

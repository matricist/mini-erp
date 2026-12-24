/** What the site offers: the control chart and the sample file. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sample } from "../scripts/sample-data.ts";
import { trialBalance } from "../src/lib/balance.ts";
import { layout, type Node, select } from "../src/lib/chart.ts";
import { readFile, run, schemaErrors } from "../src/node.ts";

describe("control chart", () => {
  // The example of Structure Chart.md: A controls B and C, B controls D and E.
  const [A, B, C, D, E] = [1, 2, 3, 4, 5];
  const nodes: Node[] = [[A, null], [B, A], [C, A], [D, B], [E, B]].map(([id, controllerId]) => ({ id: id!, controllerId }));
  const places = (n: Node[]) => Object.fromEntries(layout(n).placed.map((p) => [p.id, [p.level, p.column]]));
  const only = (...ids: number[]) => select(nodes, (id) => ids.includes(id));

  it("places the example as the model does", () => {
    expect(select(nodes, () => true)).toEqual(nodes.map((n) => ({ ...n, skipped: 0 })));
    expect(places(only(A, B, C, D, E))).toEqual({ [A]: [0, 0], [B]: [1, 0], [C]: [1, 2], [D]: [2, 0], [E]: [2, 1] });
  });
  it("keeps the chain through a company left out", () => {
    const n = only(A, D, E);
    expect(n).toEqual([{ id: A, controllerId: null, skipped: 0 }, { id: D, controllerId: A, skipped: 1 }, { id: E, controllerId: A, skipped: 1 }]);
    expect(places(n)).toEqual({ [A]: [0, 0], [D]: [1, 0], [E]: [1, 1] });
  });
  it("makes a root of a company whose controllers are all left out", () => {
    expect(only(C, D)).toEqual([{ id: C, controllerId: null, skipped: 0 }, { id: D, controllerId: null, skipped: 0 }]);
    expect(only()).toEqual([]);
  });
  it("stacks the companies that control nothing, for a large group", () => {
    const n: Node[] = [{ id: 1, controllerId: null }, { id: 2, controllerId: 1 }, ...Array.from({ length: 7 }, (_, i) => ({ id: 10 + i, controllerId: 2 })), { id: 3, controllerId: 1 }, { id: 20, controllerId: 3 }];
    const { placed, columns } = layout(n, 3), at = (id: number) => { const p = placed.find((x) => x.id === id)!; return [p.level, p.column, p.row]; };
    expect([10, 11, 12, 13, 16].map(at)).toEqual([[2, 0, 0], [2, 0, 1], [2, 0, 2], [2, 1, 0], [2, 2, 0]]);
    expect([at(3), at(20), columns]).toEqual([[1, 3, null], [2, 3, null], 4]);
    expect(placed).toHaveLength(n.length);
    expect(new Set(placed.map((p) => `${p.level}|${p.column}|${p.row ?? 0}`)).size).toBe(n.length);
  });
  it("agrees with the matrix definition for every selection", () => {
    const controls = (i: number, j: number): boolean => { const up = nodes.find((n) => n.id === j)!.controllerId; return up !== null && (up === i || controls(i, up)); };
    for (let mask = 0; mask < 32; mask++) {
      const shown = nodes.map((n) => n.id).filter((id) => mask & (1 << (id - 1)));
      for (const n of only(...shown)) {
        const direct = shown.filter((i) => controls(i, n.id) && !shown.some((k) => controls(i, k) && controls(k, n.id)));
        expect(direct).toEqual(n.controllerId === null ? [] : [n.controllerId]);
        expect(n.skipped > 0).toBe(n.controllerId !== null && nodes.find((x) => x.id === n.id)!.controllerId !== n.controllerId);
      }
    }
  });
});

describe("sample file of the start page", () => {
  const file = readFileSync(new URL("../samples/sample-2025.xlsx", import.meta.url));

  it("leads to a valid return and has the open points the page names", async () => {
    const now = new Date("2026-12-01T00:00:00Z"), r = run(await readFile("sample.xlsx", file), { now });
    expect(r.gir!.xml).toBe(run(sample(), { now }).gir!.xml); // else: npm run sample
    expect(await schemaErrors(r.gir!.xml!)).toEqual([]);
    expect(r.review.open).toHaveLength(3);
    expect(r.review.held).toHaveLength(0);
  });
});

describe("separate trial balance", () => {
  const book = sample(), codes = [...new Set(book.balances!.map((r) => String(r.cells.company)))];

  it("holds every row of the company once and balances", () => {
    for (const code of codes) {
      const b = trialBalance(book, code)!, rows = b.sections.flatMap((s) => s.accounts).flatMap((a) => a.parts.map((p) => p.row));
      expect(rows.sort((x, y) => x - y)).toEqual(book.balances!.filter((r) => r.cells.company === code).map((r) => r.row).sort((x, y) => x - y));
      for (const k of ["opening", "movement", "closing"] as const) expect(b.debit[k] + b.credit[k]).toBeCloseTo(0, 2);
    }
  });
  it("adds up the rows of an account that is split by tag", () => {
    const row = (n: number, account: string, code: string | null, opening: number | null, closing: number) => ({ row: n, cells: { company: "0100", account, code, opening, closing, partner: null, name: null } });
    const b = trialBalance({
      companies: [{ row: 2, cells: { company: "100", name: "A" } }],
      accounts: [{ row: 2, cells: { account: "10", target: "1010", name: "Bank" } }, { row: 3, cells: { account: "61", target: "5110", name: "Wages" } }],
      balances: [row(2, "10", null, 50, -50), row(3, "61", "W01", null, 70), row(4, "61", "I12 W01", null, 30), row(5, "99", null, -50, -50)],
    }, "100")!;
    expect(b.sections.map((s) => [s.category, s.sum.closing])).toEqual([["asset", -50], ["expense", 100], [null, -50]]);
    expect(b.sections[1].accounts).toMatchObject([{ account: "61", name: "Wages", movement: 100, parts: [{ tags: ["W01"] }, { tags: ["I12", "W01"] }] }]);
    expect([b.debit.closing, b.credit.closing]).toEqual([100, -100]);
  });
  it("is missing where the input has none", () => expect(trialBalance(book, "nobody")).toBeNull());
});

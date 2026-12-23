/** What the site offers: the control chart and the sample file. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sample } from "../scripts/sample-data.ts";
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

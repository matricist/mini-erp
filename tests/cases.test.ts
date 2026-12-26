/** The case studies against figures worked out by hand from the rules they cite, in millions. */
import { describe, expect, it } from "vitest";
import { CASES } from "../src/lib/cases.ts";
import { bookFile } from "../src/lib/erp/files.ts";
import { readFile, run, schemaErrors } from "../src/node.ts";

const now = new Date("2026-12-01T00:00:00Z");
interface Expected { /** Top-up Tax before a QDMTT. */ topup: number; /** By company. */ iir?: Record<string, number>; qdmtt?: Record<string, number>; /** By jurisdiction. */ utpr?: Record<string, number>; /** In percent, by the company that heads the calculation or the jurisdiction. */ etr: Record<string, number>; review?: number }
const none = { topup: 0 };
const HAND: Record<string, Expected[]> = {
  // 15% of 100 on Island Sub. 80% of it, the whole of it, 79% of it.
  "minority-in-the-holding": [{ topup: 15, iir: { P: 12 }, etr: { KY: 0 } }, { topup: 15, iir: { H: 15 }, etr: { KY: 0 } }, { topup: 15, iir: { P: 11.85 }, etr: { KY: 0 } }],
  // Outside share of Holding A: 18%, and (18% + 10% × 20%) / (1 − 80% × 10%) = 21.7%.
  "shares-held-in-a-circle": [{ topup: 15, iir: { P: 12.3 }, etr: { KY: 0 } }, { topup: 15, iir: { A: 15 }, etr: { KY: 0 } }],
  // 15 × 80%; 15 × 79% with 15 − 11.85 left for the UTPR, also where only employees are there to divide it.
  "one-percent-held-directly": [{ topup: 15, iir: { H: 12 }, etr: { KY: 0 } }, { topup: 15, iir: { H: 11.85 }, utpr: { NL: 3.15 }, etr: { KY: 0 } }, { topup: 15, iir: { H: 11.85 }, utpr: { NL: 3.15 }, etr: { KY: 0 } }],
  // (5 + 25) / 200; apart, (15% − 5%) × 100 times 30% or 100%.
  "thirty-or-thirty-one-percent": [{ ...none, etr: { PH: 15 } }, { topup: 10, iir: { P: 3 }, etr: { M: 5, PH: 25 } }, { topup: 10, iir: { P: 10 }, etr: { M: 25, PH: 5 } }],
  // 85%, 85% / 3 = 28.3% and 79% / 3 = 26.3% of all rights: together 15%, then (15% − 5%) × 100 times 85%, or in full on the Holding.
  "minority-owned-but-no-pope": [{ ...none, etr: { PH: 15 } }, { topup: 10, iir: { P: 8.5 }, etr: { H: 5, PH: 25 } }, { topup: 10, iir: { H: 10 }, etr: { H: 5, PH: 25 } }],
  "half-of-a-company": [{ ...none, etr: { PH: 15 } }, { topup: 10, iir: { P: 5 }, etr: { J: 5, PH: 25 } }, { ...none, etr: { PH: 25 } }, { ...none, etr: { PH: 25 } }],
  // (15% − 5%) × 100, by the UTPR, by nobody, by a domestic IIR of Korea, by the IIR of Japan twice, by the QDMTT. Employees 900 to 100 and assets 70 to 30 give 80% and 20%.
  "out-and-back-again": [{ topup: 10, utpr: { KR: 8, DE: 2 }, etr: { KR: 5, DE: 30 } }, { topup: 10, etr: { KR: 5, DE: 30 } }, { topup: 10, iir: { P: 10 }, etr: { KR: 5, DE: 30 } }, { topup: 10, iir: { J: 10 }, etr: { KR: 5, DE: 30 } }, { topup: 10, iir: { J: 10 }, etr: { KR: 5, DE: 30 } }, { topup: 10, qdmtt: { S: 10 }, etr: { KR: 5, DE: 30 } }],
  // HQ (24 + 12) / 100 or 24; Manila Sub 5, 5 + 12 or 5 + 8.
  "tax-on-a-dividend": [{ topup: 10, iir: { P: 10 }, etr: { KR: 36, PH: 5 }, review: 1 }, { topup: 10, iir: { P: 10 }, etr: { KR: 24, PH: 5 } }, { ...none, etr: { KR: 24, PH: 17 } }, { topup: 2, iir: { P: 2 }, etr: { KR: 24, PH: 13 } }],
  "three-tags-in-a-circle": [{ ...none, etr: { KR: 24, PH: 17 } }, { topup: 10, iir: { P: 10 }, etr: { KR: 24, PH: 5 } }, { topup: 10, iir: { P: 10 }, etr: { KR: 24, PH: 5 } }, { topup: 10, iir: { P: 10 }, etr: { KR: 36, PH: 5 }, review: 1 }],
  // Home 60 / 300, 60 / 200, 48 / 200, 40 / 200; the branch 0, 12 and 20.
  "a-branch-in-the-books": [{ ...none, etr: { KR: 20 } }, { topup: 15, iir: { P: 15 }, etr: { KR: 30, PH: 0 } }, { topup: 3, iir: { P: 3 }, etr: { KR: 24, PH: 12 } }, { ...none, etr: { KR: 20, PH: 20 } }],
  // 18 / 200, 18 / 140, 16 / 100.
  "shares-in-a-reorganisation": [{ topup: 12, iir: { P: 12 }, etr: { PH: 9 }, review: 1 }, { topup: 3, iir: { P: 3 }, etr: { PH: 1800 / 140 } }, { ...none, etr: { PH: 16 } }],
  "a-loss-at-nine-percent": [{ topup: 6, qdmtt: { S: 6 }, etr: { HU: 9 } }, { ...none, etr: { HU: 15 } }, { ...none, etr: { HU: 15 } }, { topup: 6, qdmtt: { S: 6 }, etr: { HU: 9 }, review: 1 }],
  // Exclusion 9.6% of 100: (15% − 9.8%) × 190.4, 1% × 130.4, 1% × 140.
  "share-options": [{ topup: 9.9008, iir: { P: 9.9008 }, etr: { PH: 9.8 } }, { topup: 1.304, iir: { P: 1.304 }, etr: { PH: 14 } }, { topup: 1.4, iir: { P: 1.4 }, etr: { PH: 14 }, review: 1 }],
  // The example of the Commentary to Article 4.1.5, para. 21: 22.5 − 15.
  "top-up-tax-on-a-loss": [{ ...none, etr: {} }, { topup: 7.5, iir: { P: 7.5 }, etr: {} }, { ...none, etr: {} }, { topup: 15, iir: { P: 15 }, etr: { RS: 0 } }],
};
const million = (x: number) => Math.round(x) / 1e6, some = (list: [string, number][]) => Object.fromEntries(list.filter(([, v]) => v));

describe("case studies", () => {
  it("are all worked out by hand", () => expect(CASES.map((c) => [c.id, c.variants.length])).toEqual(Object.entries(HAND).map(([id, v]) => [id, v.length])));

  describe.each(CASES)("$title", (c) => {
    it.each(c.variants.map((v, i) => [v.label, i] as const))("%s", async (_, i) => {
      const r = run(c.variants[i].book, { now }), p = r.result!, x = HAND[c.id][i], code = (k: number) => r.data!.entities[k].code;
      const got = {
        topup: million(p.topupTax.reduce((a, b) => a + b, 0) + p.qdmttTax.reduce((a, b) => a + b, 0)),
        iir: some(p.payable.map((y, k) => [code(k), million(y.iir)])), qdmtt: some(p.payable.map((y, k) => [code(k), million(y.qdmtt)])),
        utpr: some(p.utpr.attribution.map((a) => [a.jurisdiction, million(a.tax)])), review: r.review.open.length,
        etr: Object.fromEntries(p.groups.filter((g) => g.netIncome > 0).map((g) => [g.key.split("|")[1] === "main" ? g.jurisdiction : g.key.split("|")[1], Number((g.etr! * 100).toFixed(6))])),
      };
      expect(got).toEqual({ iir: {}, qdmtt: {}, utpr: {}, review: 0, ...x, etr: Object.fromEntries(Object.entries(x.etr).map(([k, v]) => [k, Number(v.toFixed(6))])) });
      expect(r.problems.filter((y) => y.stops)).toEqual([]);
      expect(await schemaErrors(r.gir!.xml!)).toEqual([]);
    });
  });

  it("carry nothing forward but 7.5 million by election and 7.5 million in a year with income", () => {
    const kept = CASES.flatMap((c) => c.variants.flatMap((v) => run(v.book, { now }).next!.balances.map((b) => [c.id, b.item, b.amount])));
    expect(kept).toEqual([["top-up-tax-on-a-loss", "C01", 7_500_000], ["top-up-tax-on-a-loss", "C01", 7_500_000]]);
  });

  it("sets 15% of the loss against the deferred tax in the books", () => {
    const losses = CASES.find((c) => c.id === "top-up-tax-on-a-loss")!.variants.map((v) => run(v.book, { now }).result!.groups.find((g) => g.netIncome !== 0)!);
    expect(losses.map((g) => [g.expected, g.tax - g.enteAdded, g.enteGenerated].map((x) => x / 1e6))).toEqual([[-15, -15, 0], [-15, -22.5, 0], [-15, -22.5, 7.5], [15, -7.5, 7.5]]);
  });
  it("can be downloaded and opened again", async () => {
    for (const c of CASES) expect(run(await readFile("case.xlsx", await bookFile(c.variants.at(-1)!.book)), { now }).gir!.xml).toBe(run(c.variants.at(-1)!.book, { now }).gir!.xml);
  });
});

describe("a company under the equity method that is no Joint Venture", () => {
  const book = CASES.find((c) => c.id === "half-of-a-company")!.variants[1].book;
  const as = (kind: string) => run({ ...book, companies: book.companies!.map((r) => (r.cells.company === "J" ? { ...r, cells: { ...r.cells, kind, excludedType: kind === "EXCLUDED" ? "GIR1008" : null } } : r)) }, { now }).result!;
  it.each(["EXCLUDED", "NOT_JV"])("%s is left out of the calculation (Article 10.1)", (kind) => {
    expect(as(kind).structure.jv.some(Boolean)).toBe(false);
    expect(as(kind).iir.flat().reduce((a, b) => a + b, 0)).toBe(0);
  });
});

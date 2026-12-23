/** A made-up multinational through the whole path, from the tagged trial balances of its ERP to the Top-up Tax, against a calculation that shares no code with it. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Database, migrate, openPglite } from "../src/db/client.ts";
import { loadFiling } from "../src/db/filing.ts";
import { listOpenLines, listReviews, reconcile } from "../src/db/erp.ts";
import { consolidation, loadWithCarry, type Pillar2, pillar2, type YearData } from "../src/db/queries.ts";
import { P2_CODES } from "../src/lib/erp/codes.ts";
import { informationReturn } from "../src/lib/gir/build.ts";
import { schemaErrors } from "../src/lib/gir/validate.ts";
import { type Figures, load, readBook, TAGS } from "./realistic.ts";

const book = readBook(), { expected } = book;
let db: Database, d: YearData, p: Pillar2;
/** Within two won, or a ten-millionth: the ledger rounds to whole units of each currency. */
function near(got: number, want: number, label: string) {
  if (!(Math.abs(got - want) <= Math.max(2, Math.abs(want) * 1e-7))) throw new Error(`${label}: ${got}, separate calculation ${want}`);
}
beforeAll(async () => {
  db = await openPglite();
  await migrate(db);
  await load(db, book);
  d = await loadWithCarry(db, book.year);
  p = pillar2(d);
}, 120_000);
afterAll(() => db.close());

describe("a multinational with every tag", () => {
  it("uses each tag of the interface", () => {
    const used = new Set(book.companies.flatMap((c) => c.docs.flatMap((x) => x[2].flatMap((l) => (l[2]?.split("+") ?? []).map((t) => TAGS[t])))));
    // A01 comes from the default of its account.
    expect(P2_CODES.map((c) => c.code).filter((c) => c !== "A01" && !used.has(c))).toEqual([]);
  });

  it("is taken in whole, with nothing left to look at", async () => {
    expect(await listReviews(db)).toEqual([]);
    expect(await listOpenLines(db, book.year)).toEqual([]);
    expect((await reconcile(db, book.year)).flatMap((x) => x.differences)).toEqual([]);
  });

  it("comes to the same income, taxes and adjustments for each company", () => {
    for (const e of d.entities) {
      const got = p.base.get(e.id)!, want = expected.companies[e.code];
      for (const k of ["fanil", "income", "covered", "deferred", "payroll", "tangible", "sbie"] as const satisfies (keyof Figures)[]) near(got[k], want[k], `${e.code} ${k}`);
      near(got.allocated, want.moved, `${e.code} taxes moved`);
      for (const [item, x] of Object.entries(got.items)) if (item !== "GIR2416") near(x, want.items[item] ?? 0, `${e.code} ${item}`);
    }
  });

  it("comes to the same Top-up Tax, and the same companies and countries pay it", () => {
    const members = (g: { members: number[] }) => g.members.map((i) => d.entities[i].code).sort().join();
    expect(p.groups.map(members).sort()).toEqual(expected.groups.map((g) => [...g.members].sort().join()).sort());
    for (const g of p.groups) {
      const want = expected.groups.find((x) => [...x.members].sort().join() === members(g))!;
      near(g.netIncome, want.income, `${members(g)} income`);
      near(g.tax, want.tax, `${members(g)} taxes`);
      near(g.sbie, want.sbie, `${members(g)} exclusion`);
      near(g.gross, want.gross, `${members(g)} Top-up Tax`);
    }
    expect(Object.keys(expected.iir).length).toBeGreaterThan(5);
    d.entities.forEach((e, i) => {
      near(p.qdmttTax[i], expected.qdmtt[e.code], `QDMTT of ${e.code}`);
      d.entities.forEach((f, j) => near(p.iir[i][j], expected.iir[`${e.code}>${f.code}`] ?? 0, `IIR of ${e.code} for ${f.code}`));
    });
    expect(p.utpr.total).toBeGreaterThan(0);
    for (const [country, x] of Object.entries(expected.utpr)) near(p.utpr.byJurisdiction[country], x, `UTPR of ${country}`);
  });

  it("tests the transitional safe harbour on the same figures", () => {
    for (const [country, want] of Object.entries(expected.tests)) {
      const { tcsh } = p.tests.find((t) => t.jurisdiction === country && t.jv === null)!;
      for (const k of ["revenue", "profit", "tax"] as const) near(tcsh[k], want[k], `${country} ${k}`);
      expect(tcsh.applied, country).toBe(want.passes);
    }
  });

  it("consolidates to what the group earned and owns outside itself", () => {
    const c = consolidation(d);
    expect(c.issues).toEqual([]);
    near(c.totals.revenue, expected.consolidated.revenue, "revenue");
    near(c.totals.profit, expected.consolidated.profit, "profit");
    near(c.totals.ownersProfit, expected.consolidated.ownersProfit, "profit of the owners");
    near(c.totals.ownersEquity + c.totals.nci, expected.consolidated.equity, "equity");
  });

  // Last, because it adds the details of the filing. Its amounts are not compared one by one with the separate calculation.
  it("makes a return that the OECD schema accepts", async () => {
    await db.query("update entities set tin = 'T-' || code");
    await db.query("update entities set excluded_type = 'GIR1003' where is_excluded");
    await db.query("insert into p2_filings (fiscal_year, accounting_standard, test_data) values ($1, 'K-IFRS', true)", [book.year]);
    const filed = await loadWithCarry(db, book.year);
    const { xml } = informationReturn(filed, pillar2(filed), await loadFiling(db, book.year), { now: new Date("2026-12-22T00:00:00Z"), changed: false });
    expect(xml).toBeTruthy();
    expect(await schemaErrors(xml!)).toEqual([]);
  });
});

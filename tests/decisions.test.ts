/** The terms of elections, the tests of the safe harbours, and what both do to the tax of the sample group. */
import { describe, expect, it } from "vitest";
import { effect, type Pillar2, pillar2, taxDue, type YearData } from "../src/lib/pillar2/calculate.ts";
import { type ElectionKey, type ElectionRecord, inForce, refusal, revocableFrom, tooSoon } from "../src/lib/pillar2/elections.ts";
import { type Figures, groupSafeHarbour, type JurisdictionInputs, safeHarbours } from "../src/lib/pillar2/safe-harbours.ts";
import type { Structure } from "../src/lib/pillar2/structure.ts";
import { sample } from "../scripts/sample-data.ts";
import { type Book, run as engine } from "../src/node.ts";
import { add, change, set } from "./pair.ts";

const YEAR = 2025;
const record = (election: ElectionKey, electionYear: number, revocationYear: number | null = null): ElectionRecord =>
  ({ id: 1, election, jurisdiction: "KR", entityId: null, electionYear, revocationYear });

describe("terms of an election", () => {
  it("keeps a five-year election for its year and the four after it, then until revoked", () => {
    const r = record("3.2.2", 2024);
    expect([2023, 2024, 2028, 2035].map((y) => inForce(r, y))).toEqual([false, true, true, true]);
    expect(revocableFrom(r)).toBe(2029);
    expect([2028, 2029].map((y) => inForce({ ...r, revocationYear: 2029 }, y))).toEqual([true, false]);
    expect([2028, 2029].map((y) => refusal({ ...r, revocationYear: y }, 2030) !== null)).toEqual([true, false]);
  });
  it("bars a new election for the year of the revocation and the four after it", () => {
    const old = record("3.2.2", 2024, 2029), again = (y: number) => { const r = record("3.2.2", y); return tooSoon([old, r], r); };
    expect([2029, 2033, 2034].map(again)).toEqual([2034, 2034, null]);
  });
  it("makes an annual election for its own year only", () => {
    expect([2025, 2026].map((y) => inForce(record("5.3.1", 2025), y))).toEqual([true, false]);
    expect([refusal(record("5.3.1", 2025), 2025), refusal(record("5.3.1", 2024), 2025) !== null]).toEqual([null, true]);
  });
});

describe("safe harbour tests", () => {
  const structure = { jur: ["KR"], ce: [true], jvmember: [false], ie: [false], stateless: [false], jvId: [-1] } as unknown as Structure;
  const inputs: JurisdictionInputs = { jurisdiction: "KR", onceOut: false, cbcrRevenue: null, cbcrProfit: null, cbcrTax: null, revenue1: null, income1: null, revenue2: null, income2: null };
  const run = (f: Partial<Figures>, o: { year?: number; eurRate?: number | null; inputs?: Partial<JurisdictionInputs>; elected?: string[] } = {}) => safeHarbours(structure, {
    year: o.year ?? YEAR, eurRate: o.eurRate === undefined ? 1 : o.eurRate, inputs: o.inputs ? [{ ...inputs, ...o.inputs }] : [],
    figures: [{ revenue: 100e6, profit: 10e6, tax: 0, sbie: 0, globeRevenue: 100e6, globeIncome: 10e6, fanil: 10e6, ...f }], elected: (k) => (o.elected ?? ["tcsh"]).includes(k),
  })[0];

  it.each([
    ["de minimis", { revenue: 9.9e6, profit: 0.9e6 }, true],
    ["revenue at the threshold", { revenue: 10e6, profit: 0.9e6 }, false],
    ["profit at the threshold", { revenue: 9.9e6, profit: 1e6 }, false],
    ["simplified ETR of 16%", { tax: 1.6e6 }, true],
    ["simplified ETR of 15.9%", { tax: 1.59e6 }, false],
    ["routine profits", { sbie: 10e6 }, true],
    ["a loss", { profit: -1 }, true],
  ])("%s", (_, figures, applied) => expect(run(figures).tcsh.applied).toBe(applied));
  it("raises the rate with the year and ends after 2027", () => {
    expect([2024, 2025, 2026, 2027].map((year) => run({ tax: 1.65e6 }, { year }).tcsh.applied)).toEqual([true, true, false, false]);
    expect(run({ tax: 5e6 }, { year: 2028 }).tcsh.applied).toBe(false);
  });
  it("needs the election, and is lost once it was not applied", () => {
    expect(run({ tax: 5e6 }, { elected: [] }).tcsh).toMatchObject({ passes: true, applied: false });
    expect(run({ tax: 5e6 }, { inputs: { onceOut: true } }).tcsh.applied).toBe(false);
    expect(run({ tax: 5e6 }, { elected: ["tcsh", "7.3.1"] }).tcsh.applied).toBe(false);
  });
  it("takes the figures of the report before those of the books", () => {
    expect(run({ tax: 0 }, { inputs: { cbcrTax: 2e6 } }).tcsh.applied).toBe(true);
  });
  it("does not test euro thresholds without a rate", () => {
    expect(run({ revenue: 1, profit: 1 }, { eurRate: null }).tcsh).toMatchObject({ deMinimis: null, applied: false });
  });
  it("averages Article 5.5 over the years that had a company", () => {
    const now = { globeRevenue: 12e6, globeIncome: 1.4e6 }, elected = ["5.5.1"];
    expect(run(now, { elected }).deMinimis).toMatchObject({ years: 1, applied: false });
    expect(run(now, { elected, inputs: { revenue1: 6e6, income1: 0.4e6 } }).deMinimis).toMatchObject({ years: 2, revenue: 9e6, applied: true });
  });
  it("limits the harbours of the whole group to their years and countries", () => {
    expect(groupSafeHarbour("utprsh", { year: 2025, upeJurisdiction: "KR", upeTaxRate: 0.2 })).toBeNull();
    expect(groupSafeHarbour("utprsh", { year: 2025, upeJurisdiction: "KR", upeTaxRate: 0.19 })).not.toBeNull();
    expect(groupSafeHarbour("utprsh", { year: 2026, upeJurisdiction: "KR", upeTaxRate: 0.24 })).not.toBeNull();
    expect(groupSafeHarbour("sbs", { year: 2026, upeJurisdiction: "US", upeTaxRate: null })).toBeNull();
    expect(groupSafeHarbour("sbs", { year: 2026, upeJurisdiction: "KR", upeTaxRate: null })).not.toBeNull();
  });
});

describe("decisions on the sample group", () => {
  const read = (b: Book): { d: YearData; p: Pillar2; said: string } => { const r = engine(b, { now: new Date("2026-12-22T00:00:00Z") }); return { d: r.data!, p: r.result!, said: r.problems.map((x) => x.text).join("\n") }; };
  const at = (jurisdiction: string | null) => ({ jurisdiction, entityId: null });
  const elect = (b: Book, election: string, country: string | null, from = YEAR, more: Record<string, string | number> = {}) => add(b, "elections", { election, country, from, ...more });

  it("foresees what an election does to the tax", () => {
    const before = read(sample()), foreseen = effect(before.d, before.p, "5.3.1", at("VN")), after = read(elect(sample(), "5.3.1", "VN"));
    expect(foreseen).toBeGreaterThan(0);
    expect(taxDue(after.p) - taxDue(before.p)).toBeCloseTo(foreseen, 0);
    expect(after.p.groups.find((g) => g.jurisdiction === "VN")!.sbie).toBe(0);
    expect(effect(after.d, after.p, "5.3.1", at("VN"))).toBeCloseTo(-foreseen, 0);
  });
  it("sets the tax of a jurisdiction to zero under a safe harbour it passes", () => {
    const before = read(sample()), b = elect(sample(), "tcsh", "VN");
    expect(before.p.groups.find((g) => g.jurisdiction === "VN")!.gross).toBeGreaterThan(0);
    expect(read(b).p.tests.find((u) => u.jurisdiction === "VN")!.tcsh).toMatchObject({ elected: true, applied: false });
    const after = read(change(b, "countries", (c) => c.country === "VN", { cbcrProfit: 0 }));
    expect(after.p.groups.some((g) => g.jurisdiction === "VN")).toBe(false);
    expect(taxDue(after.p)).toBeLessThan(taxDue(before.p));
  });
  it("keeps the QDMTT but drops the other charges under Side-by-Side", () => {
    const { d } = read(sample()), upe = d.entities.find((e) => e.isUpe)!;
    const later = { ...d, fiscalYear: { ...d.fiscalYear, year: 2026 }, entities: d.entities.map((e) => (e === upe ? { ...e, jurisdiction: "US" } : e)) };
    const base = pillar2(later), p = pillar2({ ...later, elections: [{ id: 1, election: "sbs" as const, ...at(null), electionYear: 2026, revocationYear: null }] });
    expect(base.iir.flat().some((x) => x > 1)).toBe(true);
    expect(p.iir.flat().every((x) => x === 0)).toBe(true);
    expect(p.utpr.total).toBe(0);
    expect(p.qdmttTax).toEqual(base.qdmttTax);
  });
  it.each<[string, Book, RegExp]>([
    ["one of an earlier year where it is annual", elect(sample(), "5.3.1", "KR", 2024), /one year at a time/], ["one revoked too early", elect(sample(), "3.2.2", "KR", 2024, { until: 2025 }), /revoked from 2029/], ["one without its jurisdiction", elect(sample(), "3.2.2", null), /jurisdiction, which is missing/],
    ["one nobody knows", elect(sample(), "nothing", "KR"), /Unknown election/], ["one for a jurisdiction without a company", elect(sample(), "3.2.2", "FR"), /no company in FR/], ["Article 1.5.3 for an ordinary company", elect(sample(), "1.5.3", null, YEAR, { company: "1100" }), /Excluded Entity/],
    ["the same twice", elect(elect(sample(), "3.2.2", "KR"), "3.2.2", "KR"), /there twice/],
  ])("leaves out %s, and says so", (_, b, why) => {
    const r = read(b);
    expect(r.said).toMatch(why);
    expect(r.d.elections.length).toBeLessThan(b.elections!.length);
  });
  it("tests euro thresholds only once the rate is there", () => {
    const { p } = read(set(sample(), { eur_rate: null, upe_tax_rate: null }));
    expect(p.tests.every((u) => u.deMinimis.passes === null)).toBe(true);
    expect(p.groupHarbours.utprsh.blocked).toContain("nominal corporate tax rate");
    expect(read(sample()).p.groupHarbours.utprsh.blocked).toBeNull();
  });
});

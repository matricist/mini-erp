import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { type Database, migrate, openPglite } from "../src/db/client.ts";
import { elect, erase, revoke, saveJurisdictionInputs, saveYearInputs } from "../src/db/decisions.ts";
import { effect, loadYear, pillar2, taxDue } from "../src/db/queries.ts";
import { seed } from "../src/db/seed.ts";
import { type ElectionKey, type ElectionRecord, inForce, refusal, revocableFrom } from "../src/lib/pillar2/elections.ts";
import { type Figures, groupSafeHarbour, type JurisdictionInputs, safeHarbours } from "../src/lib/pillar2/safe-harbours.ts";
import type { Structure } from "../src/lib/pillar2/structure.ts";

const YEAR = 2025;
const record = (election: ElectionKey, electionYear: number, revocationYear: number | null = null): ElectionRecord =>
  ({ id: 1, election, jurisdiction: "KR", entityId: null, electionYear, revocationYear });

describe("terms of an election", () => {
  it("keeps a five-year election for its year and the four after it, then until revoked", () => {
    const r = record("3.2.2", 2024);
    expect([2023, 2024, 2028, 2035].map((y) => inForce(r, y))).toEqual([false, true, true, true]);
    expect(revocableFrom(r)).toBe(2029);
    expect([2028, 2029].map((y) => inForce({ ...r, revocationYear: 2029 }, y))).toEqual([true, false]);
  });
  it("bars a new election for the year of the revocation and the four after it", () => {
    const r = record("3.2.2", 2024, 2029);
    expect([2029, 2033].map((y) => refusal("3.2.2", [r], y) !== null)).toEqual([true, true]);
    expect(refusal("3.2.2", [r], 2034)).toBeNull();
  });
  it("makes an annual election for its own year only, and a loss election once", () => {
    expect([2025, 2026].map((y) => inForce(record("5.3.1", 2025), y))).toEqual([true, false]);
    expect(refusal("5.3.1", [record("5.3.1", 2025)], 2026)).toBeNull();
    expect(refusal("4.5", [record("4.5", 2024, 2026)], 2040)).toContain("한 번만");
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
  let db: Database;
  beforeAll(async () => { db = await openPglite(); await migrate(db); await seed(db); }, 60_000);
  afterAll(() => db.close());
  const read = async () => { const d = await loadYear(db, YEAR); return { d, p: pillar2(d) }; };
  const at = (jurisdiction: string | null) => ({ jurisdiction, entityId: null });
  const make = (election: string, jurisdiction: string | null, electionYear = YEAR) => elect(db, { election, ...at(jurisdiction), electionYear }, YEAR);
  const last = async () => Math.max(...(await loadYear(db, YEAR)).elections.map((r) => r.id));

  it("foresees what an election does to the tax", async () => {
    const before = await read(), foreseen = effect(before.d, before.p, "5.3.1", at("VN"));
    expect(foreseen).toBeGreaterThan(0);
    await make("5.3.1", "VN");
    const after = await read();
    expect(taxDue(after.p) - taxDue(before.p)).toBeCloseTo(foreseen, 0);
    expect(after.p.groups.find((g) => g.jurisdiction === "VN")!.sbie).toBe(0);
    expect(effect(after.d, after.p, "5.3.1", at("VN"))).toBeCloseTo(-foreseen, 0);
    await erase(db, await last(), YEAR);
  });
  it("sets the tax of a country to zero under a safe harbour it passes", async () => {
    const before = await read();
    expect(before.p.groups.find((g) => g.jurisdiction === "VN")!.gross).toBeGreaterThan(0);
    await make("tcsh", "VN");
    expect((await read()).p.tests.find((u) => u.jurisdiction === "VN")!.tcsh).toMatchObject({ elected: true, applied: false });
    await saveJurisdictionInputs(db, YEAR, { jurisdiction: "VN", onceOut: false, cbcrRevenue: null, cbcrProfit: 0, cbcrTax: null, revenue1: null, income1: null, revenue2: null, income2: null });
    const after = await read();
    expect(after.p.groups.some((g) => g.jurisdiction === "VN")).toBe(false);
    expect(taxDue(after.p)).toBeLessThan(taxDue(before.p));
    await erase(db, await last(), YEAR);
    await db.query("delete from p2_jurisdiction_inputs");
  });
  it("keeps the QDMTT but drops the other charges under Side-by-Side", async () => {
    const { d } = await read(), upe = d.entities.find((e) => e.isUpe)!;
    const later = { ...d, fiscalYear: { ...d.fiscalYear, year: 2026 }, entities: d.entities.map((e) => (e === upe ? { ...e, jurisdiction: "US" } : e)) };
    const base = pillar2(later), p = pillar2({ ...later, elections: [{ id: 1, election: "sbs" as const, ...at(null), electionYear: 2026, revocationYear: null }] });
    expect(base.iir.flat().some((x) => x > 1)).toBe(true);
    expect(p.iir.flat().every((x) => x === 0)).toBe(true);
    expect(p.utpr.total).toBe(0);
    expect(p.qdmttTax).toEqual(base.qdmttTax);
  });
  it("refuses what the rules do not allow", async () => {
    await make("3.2.2", "KR", 2024);
    await expect(make("3.2.2", "KR")).rejects.toThrow("이미 선택");
    await expect(revoke(db, await last(), YEAR)).rejects.toThrow("2029년부터");
    await expect(revoke(db, await last(), 2029)).resolves.toBeUndefined();
    await erase(db, await last(), 2029); // takes back the revocation only
    expect((await loadYear(db, YEAR)).elections).toMatchObject([{ election: "3.2.2", electionYear: 2024, revocationYear: null }]);
    await erase(db, await last(), YEAR);
    await expect(make("3.2.2", null)).rejects.toThrow("국가를");
    await expect(make("3.2.2", "FR")).rejects.toThrow("회사가 없습니다");
    await expect(make("5.3.1", "KR", 2024)).rejects.toThrow("올해");
    await expect(make("nothing", "KR")).rejects.toThrow("규정");
    await expect(elect(db, { election: "1.5.3", jurisdiction: null, entityId: 1, electionYear: YEAR }, YEAR)).rejects.toThrow("제외기업");
  });
  it("tests euro thresholds only once the rate is there", async () => {
    await saveYearInputs(db, YEAR, { eurRate: null, upeTaxRate: null });
    const { p } = await read();
    expect(p.tests.every((u) => u.deMinimis.passes === null)).toBe(true);
    expect(p.groupHarbours.utprsh.blocked).toContain("법인세율");
    await saveYearInputs(db, YEAR, { eurRate: 1_500, upeTaxRate: 0.24 });
    expect((await read()).p.groupHarbours.utprsh.blocked).toBeNull();
  });
});

it("carries over what the earlier tables held", async () => {
  const db = await openPglite(), dir = new URL("../supabase/migrations/", import.meta.url);
  const files = readdirSync(dir).sort();
  for (const f of files.filter((x) => x < "0010")) await db.exec(readFileSync(new URL(f, dir), "utf8"));
  await db.exec(`insert into fiscal_years (year, upe_safe_harbour) values (2025, true);
    insert into entities (code, name, currency, jurisdiction) values ('A', 'A', 'KRW', 'KR');
    insert into jurisdiction_rules (fiscal_year, jurisdiction, name, cbcr_safe_harbour) values (2025, 'KR', 'KR', true);
    insert into p2_elections (fiscal_year, jurisdiction, article) values (2025, 'KR', '3.2.5');
    insert into p2_portfolio_elections (fiscal_year, entity_id) values (2025, 1);`);
  await db.exec(readFileSync(new URL("0010_decisions.sql", dir), "utf8"));
  expect(await db.query("select election, jurisdiction, entity_id, election_year from p2_election_records order by election")).toEqual([
    { election: "3.2.1b", jurisdiction: null, entity_id: 1, election_year: 2025 }, { election: "3.2.5", jurisdiction: "KR", entity_id: null, election_year: 2025 },
    { election: "tcsh", jurisdiction: "KR", entity_id: null, election_year: 2025 }, { election: "utprsh", jurisdiction: null, entity_id: null, election_year: 2025 }]);
  await db.close();
}, 60_000);

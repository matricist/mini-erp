import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Database, migrate, openPglite } from "../src/db/client.ts";
import { elect, saveJurisdictionInputs, saveYearInputs } from "../src/db/decisions.ts";
import { answerEvent, recordEvent, recordManual, reverseEntry, voidEvent } from "../src/db/ledger.ts";
import { consolidation, loadWithCarry, loadYear, pillar2 } from "../src/db/queries.ts";
import { seed } from "../src/db/seed.ts";
import { startCompany } from "../src/db/start.ts";
import { closeYear, listYears, openNextYear, reopenYear } from "../src/db/years.ts";
import { separateStatements } from "../src/lib/statements.ts";

const Y = 2025;
let db: Database;
beforeEach(async () => { db = await openPglite(); await migrate(db); }, 60_000);
afterEach(() => db.close());

/** Settles what the sample leaves open on purpose. */
async function settle() {
  for (const e of await db.query<{ id: number }>("select id from business_events where status = 'needs_judgement'")) await voidEvent(db, e.id);
}
/** The closing rates of one year as all the rates of the next, so that nothing moves by itself. */
const sameRates = () => db.query("insert into fx_rates (fiscal_year, currency, average, closing) select fiscal_year + 1, currency, closing, closing from fx_rates where fiscal_year = $1", [Y]);

describe("closing a year of the sample group", () => {
  beforeEach(async () => { await seed(db); });

  it("refuses while something is unsettled", async () => {
    await expect(closeYear(db, Y)).rejects.toThrow("판단이 필요한 거래");
    await settle();
    await closeYear(db, Y);
    await expect(closeYear(db, Y)).rejects.toThrow("이미 마감");
    await expect(recordEvent(db, { type: "dividend_declared", entityId: 1, date: "2025-12-31", description: "", values: { amount: 1 } })).rejects.toThrow("마감");
  });
  it("carries the whole consolidated balance sheet over, translation and minorities included", async () => {
    await settle();
    // Other comprehensive income of a foreign company keeps the rate of its year as well.
    const usa = (await db.query<{ id: number }>("select id from entities where code = 'USA'"))[0].id;
    await recordManual(db, { entityId: usa, year: Y, date: "2025-06-30", description: "평가", lines: [{ account: "1400", amount: 1e6 }, { account: "3050", amount: -1e6 }] }, true);
    const before = consolidation(await loadYear(db, Y));
    expect(await openNextYear(db)).toBe(Y + 1);
    await closeYear(db, Y);
    await sameRates();
    const after = consolidation(await loadYear(db, Y + 1));
    expect(after.issues.filter((i) => i.level === "error")).toEqual([]);
    for (const k of ["assets", "liabilities", "ownersEquity", "nci", "cta", "oci", "retainedEarnings"] as const) expect(after.totals[k], k).toBeCloseTo(before.totals[k], -1);
    expect(after.totals.profit).toBeCloseTo(0, 0);
  });
  it("gives the same opening balances whether the next year is opened before or after closing", async () => {
    await settle();
    const opening = async () => (await loadYear(db, Y + 1)).lines.map((l) => [l.entityId, l.account, l.partnerId, l.amount, l.opening]);
    await openNextYear(db); await closeYear(db, Y);
    const first = await opening();
    expect(first.length).toBeGreaterThan(20);
    await reopenYear(db, Y);
    expect(await opening()).toEqual([]);
    await closeYear(db, Y);
    expect(await opening()).toEqual(first);
    await closeYear(db, Y + 1);
    await expect(reopenYear(db, Y)).rejects.toThrow("나중 연도부터");
    expect(await listYears(db)).toEqual([{ year: Y, closed: true }, { year: Y + 1, closed: true }]);
  });
  it("keeps a carried balance from being reversed or doubled", async () => {
    await settle();
    await openNextYear(db);
    const typed = await recordManual(db, { entityId: 1, year: Y + 1, date: "2026-01-01", description: "기초", opening: true, lines: [{ account: "1010", amount: 5 }, { account: "3010", amount: -5 }] }, true);
    await expect(closeYear(db, Y)).rejects.toThrow("직접 입력한 기초잔액");
    await reverseEntry(db, typed);
    await closeYear(db, Y);
    const [{ id }] = await db.query<{ id: number }>("select id from journal_entries where carried limit 1");
    await expect(reverseEntry(db, id)).rejects.toThrow("마감을 취소");
  });
  it("does not change an earlier year with a later purchase of shares or a new company", async () => {
    await openNextYear(db);
    const before = pillar2(await loadWithCarry(db, Y));
    await db.query("update holdings set ratio = 1 where fiscal_year = $1", [Y + 1]);
    await db.query("insert into entities (code, name, jurisdiction, currency, controller_id, first_year) values ('NEW', '새 회사', 'JP', 'KRW', 1, $1)", [Y + 1]);
    const after = pillar2(await loadWithCarry(db, Y));
    expect(after.topupTax).toEqual(before.topupTax);
    expect((await loadYear(db, Y + 1)).entities).toHaveLength(8);
  });
  it("remembers the years without the Transitional CbCR Safe Harbour", async () => {
    await saveYearInputs(db, Y, { eurRate: 1_500, upeTaxRate: 0.24 });
    await elect(db, { election: "tcsh", jurisdiction: "US", entityId: null, electionYear: Y }, Y);
    await openNextYear(db); await sameRates();
    const at = async (j: string) => pillar2(await loadWithCarry(db, Y + 1)).tests.find((u) => u.jurisdiction === j && u.jv === null)!;
    expect((await at("US")).onceOut).toBe(false);
    expect((await at("SG")).tcsh.blocked).toContain("다시 쓸 수 없습니다");
    await saveYearInputs(db, Y, { eurRate: 1_500, upeTaxRate: 0.24, inScope: false });
    expect((await at("SG")).onceOut).toBe(false);
  });
  it("averages Article 5.5 over the years of the ledger, typed figures first", async () => {
    await openNextYear(db); await sameRates();
    const at = async () => pillar2(await loadWithCarry(db, Y + 1)).tests.find((u) => u.jurisdiction === "US")!;
    const now = pillar2(await loadWithCarry(db, Y)).tests.find((u) => u.jurisdiction === "US")!.now;
    expect((await at()).prior).toEqual([now, null]);
    const blank = { onceOut: false, cbcrRevenue: null, cbcrProfit: null, cbcrTax: null, revenue2: null, income2: null };
    await saveJurisdictionInputs(db, Y, { ...blank, jurisdiction: "US", revenue1: 7, income1: 3 });
    expect((await at()).prior).toEqual([now, { revenue: 7, income: 3 }]);
    await saveJurisdictionInputs(db, Y + 1, { ...blank, jurisdiction: "US", revenue1: 9, income1: 4 });
    expect((await at()).prior).toEqual([{ revenue: 9, income: 4 }, { revenue: 7, income: 3 }]);
  });
});

describe("Pillar Two carry-forwards", () => {
  let ph: number;
  const M = 1e6;
  const record = (type: string, year: number, values: object) => recordEvent(db, { type, entityId: ph, date: `${year}-12-31`, description: "", values: values as never });
  const group = async (year: number) => { const p = pillar2(await loadWithCarry(db, year)); return { g: p.groups.find((x) => x.jurisdiction === "PH")!, loss: p.loss["PH|main|-"] }; };
  beforeEach(async () => {
    await seed(db);
    ph = (await db.query<{ id: number }>("select id from entities where code = 'PHIL'"))[0].id;
    await openNextYear(db); await sameRates();
  });

  it("carries excess negative tax expense into the taxes of the next year", async () => {
    await record("tax_refund", Y, { amount: 100 * M, booked: "tax" }); // income stays positive, taxes turn negative
    const first = (await group(Y)).g;
    expect(first.etr).toBe(0);
    expect(first.enteNext).toBeGreaterThan(0);
    await record("sale", Y + 1, { amount: 1_000 * M, settlement: "cash", control: "yes", cost: 0 });
    await record("current_tax", Y + 1, { amount: 200 * M, nature: "income" });
    const second = (await group(Y + 1)).g;
    expect(second.enteNext).toBeCloseTo(0);
    expect(second.tax).toBeCloseTo(200 * M * 24.5 - first.enteNext, 0);
  });
  it("keeps 15% of a loss under Article 4.5 and uses it against later income", async () => {
    await elect(db, { election: "4.5", jurisdiction: "PH", entityId: null, electionYear: Y }, Y);
    await record("purchase", Y, { amount: 2_350 * M, settlement: "cash", nature: "service" }); // 350 of income becomes a loss of 2,000
    const first = await group(Y);
    expect(first.loss.created).toBeCloseTo(-0.15 * first.g.netIncome, 0);
    await record("sale", Y + 1, { amount: 1_000 * M, settlement: "cash", control: "yes", cost: 0 });
    const second = await group(Y + 1);
    expect(second.loss.used).toBeCloseTo(0.15 * second.g.netIncome, 0);
    expect(second.g.etr).toBeCloseTo(0.15);
    expect(second.g.gross).toBeCloseTo(0, 0);
    expect(second.loss.closing).toBeCloseTo(first.loss.created - second.loss.used, 0);
  });
});

it("closes the books of a single company", async () => {
  await startCompany(db, { name: "작은 가게", jurisdiction: "KR", currency: "KRW", year: Y });
  const record = (type: string, date: string, values: object) => recordEvent(db, { type, entityId: 1, date, description: "", values: values as never });
  await recordManual(db, { entityId: 1, year: Y, date: "2025-01-01", description: "기초", opening: true, lines: [{ account: "1010", amount: 1_000 }, { account: "3010", amount: -1_000 }] }, true);
  await record("sale", "2025-05-01", { amount: 500, settlement: "cash", control: "yes", cost: 0 });
  await record("dividend_declared", "2025-06-01", { amount: 200 });
  const waiting = await record("asset_expenditure", "2025-07-01", { amount: 50 });
  await answerEvent(db, waiting.id, { nature: "capital" });
  await closeYear(db, Y);
  await openNextYear(db);
  const d = await loadYear(db, Y + 1), s = separateStatements(d.accounts, d.lines);
  expect(s.profit).toBe(0);
  expect(Object.fromEntries(s.equity.map((r) => [r.name, r.opening]))).toEqual({ 자본금: 1_000, 이익잉여금: 300 });
  expect(s.total(s.assets, "opening")).toBe(1_300);
});

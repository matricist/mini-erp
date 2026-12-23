import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Database, migrate, openPglite, openPostgres } from "../src/db/client.ts";
import * as ledger from "../src/db/ledger.ts";
import { listHoldingItems } from "../src/db/holdings.ts";
import { consolidation, draftPillar2Entries, holdingAt, loadYear, pillar2 } from "../src/db/queries.ts";
import { seed } from "../src/db/seed.ts";
import { eventType } from "../src/lib/events/rules.ts";
import { ADJUSTMENTS } from "../src/lib/pillar2/items.ts";

const YEAR = 2025;
let db: Database;
const id = new Map<string, number>();

// TEST_DATABASE_URL runs the same tests on a PostgreSQL server; the database must be empty.
beforeAll(async () => {
  db = process.env.TEST_DATABASE_URL ? await openPostgres(process.env.TEST_DATABASE_URL) : await openPglite();
  await migrate(db);
  await seed(db);
  for (const e of await db.query<{ id: number; code: string }>("select id, code from entities")) id.set(e.code, e.id);
}, 60_000);
afterAll(() => db.close());

const lines = (event: number) => db.query<{ account: string; amount: number; tag: string | null; p2: number | null }>(
  `select l.account_code as account, l.amount::float8 as amount, l.p2_tag as tag, l.p2_amount::float8 as p2 from journal_lines l
   join journal_entries e on e.id = l.entry_id where e.event_id = $1 order by e.id, l.line_no`, [event]);
const dividend = (values: object) => ledger.recordEvent(db, {
  type: "dividend_received", entityId: id.get("HQ")!, date: "2025-06-30", description: "시험 배당", values: { amount: 1000, ...values },
});
const security = async () => (await db.query<{ id: number }>("select id from securities order by id limit 1"))[0].id;
const results = async () => {
  const d = await loadYear(db, YEAR);
  return { c: consolidation(d), p: pillar2(d) };
};
const sampleEvent = async (description: string) => (await db.query<{ id: number }>("select id from business_events where description = $1", [description]))[0].id;

describe("sample group", () => {
  it("consolidates without error, and the statements agree", async () => {
    const { c } = await results();
    expect(c.issues.filter((i) => i.level === "error")).toEqual([]);
    expect(Math.abs(c.totals.assets - c.totals.liabilities - c.totals.ownersEquity - c.totals.nci)).toBeLessThan(1);
    expect(Math.abs(c.totals.profit - c.totals.ownersProfit - c.totals.nciProfit)).toBeLessThan(1);
    expect(c.reconciliation.filter((r) => Math.abs(r.difference) > 1e-5 * r.debit)).toHaveLength(2); // the 50 put there on purpose
  });
  it("Vietnam is taxed by its QDMTT, the Philippines through the partially-owned parent", async () => {
    const { p } = await results();
    const group = (j: string) => p.groups.find((g) => g.key === `${j}|main|-`)!;
    expect(group("VN").etr).toBeCloseTo(0.1);
    expect(group("VN").qdmtt).toBeCloseTo(group("VN").gross);
    expect(p.structure.pope[3]).toBe(true);
    expect(p.iir[3][4]).toBeCloseTo(0.9 * group("PH").topup, 0);
    expect(p.iir[0][4]).toBeCloseTo(0, 0);
  });
});

describe("events", () => {
  it("posts a dividend at once when the source is known", async () => {
    const e = await dividend({ partner: id.get("JV")!, source: "earnings" });
    expect(e.status).toBe("posted");
    expect(await lines(e.id)).toMatchObject([{ account: "1010", amount: 1000 }, { account: "4020", amount: -1000, tag: "excluded_dividend" }]);
  });
  it("waits for a judgement when the source is missing, then posts", async () => {
    const e = await dividend({ withholding: 100, security: await security() });
    expect(e.status).toBe("needs_judgement");
    expect(await lines(e.id)).toEqual([]);
    expect(await ledger.answerEvent(db, e.id, { source: "earnings" })).toBe("posted");
    const [row] = await db.query("select pillar2_open from business_events where id = $1", [e.id]);
    expect(row.pillar2_open).toBe(true); // whether it is excluded is for a person to say
    expect(await lines(e.id)).toMatchObject([
      { account: "1010", amount: 900 }, { account: "5910", amount: 100, tag: null }, { account: "4020", amount: -1000, tag: null }]);
  });
  it("treats a dividend out of capital reserves as a return of the investment", async () => {
    const e = await dividend({ partner: id.get("JV")!, source: "premium" });
    expect(await lines(e.id)).toMatchObject([{ account: "1010" }, { account: "1300", amount: -1000 }]);
  });
  it("recasts deferred tax at 15% once the rate is known", async () => {
    const e = await sampleEvent("감가상각 차이 이연법인세");
    const before = (await results()).p.base.get(id.get("ELEC")!)!.deferred;
    await ledger.answerEvent(db, e, { rate: 22 });
    expect((await results()).p.base.get(id.get("ELEC")!)!.deferred).toBeCloseTo((before * 15) / 22, 0);
  });
  it("carries an answer into the consolidation", async () => {
    const before = (await results()).c.totals.profit;
    await ledger.answerEvent(db, await sampleEvent("2공장 설비 교체"), { nature: "repair" });
    expect((await results()).c.totals.profit).toBeCloseTo(before - 3_000e6, 0);
  });
  it("drafts instead of posting where automatic posting is off", async () => {
    await db.query("insert into posting_rules (event_type, auto_post) values ('dividend_declared', false)");
    const e = await ledger.recordEvent(db, { type: "dividend_declared", entityId: id.get("HQ")!, date: "2025-07-01", description: "", values: { amount: 7 } });
    expect(e.status).toBe("awaiting_approval");
    const [entry] = await db.query<{ id: number; status: string }>("select id, status from journal_entries where event_id = $1", [e.id]);
    expect(entry.status).toBe("draft");
    await ledger.approveEntry(db, entry.id);
    expect((await db.query("select status from business_events where id = $1", [e.id]))[0].status).toBe("posted");
  });
  it("refuses impossible input", async () => {
    await expect(dividend({ amount: null })).rejects.toThrow("배당금 총액");
    await expect(dividend({ amount: -5 })).rejects.toThrow();
    await expect(dividend({ withholding: 2000 })).rejects.toThrow("원천징수세액");
    await expect(dividend({ source: "x" })).rejects.toThrow();
    await expect(dividend({ partner: id.get("HQ")! })).rejects.toThrow("자기 회사");
  });
});

describe("shares outside the group", () => {
  const record = async (type: string, company: string, date: string, values: object) =>
    ledger.recordEvent(db, { type, entityId: id.get(company)!, date, description: "주식 시험", values: { security: await security(), ...values } });
  const item = async (event: number) => (await listHoldingItems(db, await loadYear(db, YEAR))).find((h) => h.eventId === event)!;
  const holding = async (event: number) => { const h = await item(event); return holdingAt(await loadYear(db, YEAR), { ...h, securityId: h.securityId! }).judgement; };
  const entryOf = async (event: number) => (await db.query<{ id: number }>("select id from journal_entries where event_id = $1 and source = 'event'", [event]))[0].id;

  it("the sample: the books use the average, Pillar Two sells the latest shares first", async () => {
    const sale = await sampleEvent("대한부품 일부 처분"), spring = await sampleEvent("대한부품 결산배당");
    expect(await lines(sale)).toMatchObject([
      { account: "1010", amount: 1_300e6 }, { account: "1300", amount: -1_066_666_666.67 }, { account: "4050" }]);
    expect(await holding(spring)).toMatchObject({ groupShare: 0.09, major: false });
    expect(await item(spring)).toMatchObject({ advice: { treatment: "partial", excluded: 600e6 }, choice: { treatment: "partial", excluded: 600e6 }, differs: false });
    const autumn = await sampleEvent("대한부품 중간배당");
    await ledger.answerEvent(db, autumn, { security: await security(), source: "earnings" });
    expect((await holding(autumn)).lots).toEqual([{ date: "2023-05-10", shares: 60_000, long: true }, { date: "2025-03-03", shares: 20_000, long: false }]);
    const suggested = await item(autumn);
    expect(suggested).toMatchObject({ advice: { treatment: "partial", excluded: 900e6 }, choice: null });
    expect(suggested.advice.basis.join(" ")).toMatch(/그룹 지분율 8%.*2023-05-10 취득 60,000주는 1년 이상.*2025-03-03 취득 20,000주는 1년 미만.*75%/);
  });
  it("suggests, and counts only what a person chooses", async () => {
    const e = await sampleEvent("대한부품 중간배당"), hq = id.get("HQ")!, base = async () => (await results()).p.base.get(hq)!;
    const open = await base(), without = open.items.GIR2002;
    expect(open.open.map((o) => o.assumed)).toContain("제외배당인지 정하지 않아 소득에 포함");
    await ledger.answerEvent(db, e, { treatment: "partial" });
    expect((await base()).items.GIR2002).toBeCloseTo(without, 0); // the amount is still to come
    expect((await item(e)).choice).toBeNull();
    await expect(ledger.answerEvent(db, e, { treatment: "partial", excluded: 1_300e6 })).rejects.toThrow("클 수 없습니다");
    await ledger.answerEvent(db, e, { treatment: "partial", excluded: 900e6 });
    expect((await base()).items.GIR2002 - without).toBeCloseTo(-900e6, 0);
    expect((await item(e)).differs).toBe(false);
    // Another choice than the suggestion stands, and is only shown.
    await ledger.answerEvent(db, e, { treatment: "included" });
    expect((await base()).items.GIR2002).toBeCloseTo(without, 0);
    expect(await item(e)).toMatchObject({ differs: true, choice: { treatment: "included" } });
    const waiting = (of: Awaited<ReturnType<typeof base>>) => of.open.filter((o) => o.name === "배당금수익").reduce((n, o) => n + o.amount, 0);
    expect(waiting(open) - waiting(await base())).toBeCloseTo(1_200e6, 0);
  });
  it("becomes an excluded dividend and gain once the group together holds 10%", async () => {
    const e = await record("share_purchase", "ELEC", "2025-11-20", { amount: 2_600e6, shares: 20_000 });
    const before = (await results()).p.base.get(id.get("ELEC")!)!;
    const dividend = await record("dividend_received", "ELEC", "2025-12-01", { amount: 100e6, withholding: 10e6, source: "earnings" });
    let after = (await results()).p.base.get(id.get("ELEC")!)!;
    expect(await holding(dividend.id)).toMatchObject({ groupShare: 0.1, major: true, excluded: 1 });
    expect((await item(dividend.id)).advice.treatment).toBe("excluded");
    expect(after.income - before.income).toBeCloseTo(100e6, 0); // in the income until somebody chooses
    await ledger.answerEvent(db, dividend.id, { treatment: "excluded" });
    after = (await results()).p.base.get(id.get("ELEC")!)!;
    expect(after.income - before.income).toBeCloseTo(0, 0);
    expect(after.covered - before.covered).toBeCloseTo(0, 0);
    // The sale that ends the 10% holding is itself judged on what was held before it.
    const sale = await record("share_disposal", "ELEC", "2025-12-05", { amount: 1_400e6, shares: 10_000, measure: "pl" });
    expect((await item(sale.id)).advice).toMatchObject({ treatment: "excluded", excluded: 100e6 });
    expect((await results()).p.base.get(id.get("ELEC")!)!.items.GIR2003).toBeCloseTo(before.items.GIR2003, 0);
    await ledger.answerEvent(db, sale.id, { treatment: "excluded" });
    after = (await results()).p.base.get(id.get("ELEC")!)!;
    expect(after.items.GIR2003 - before.items.GIR2003).toBeCloseTo(-100e6, 0);
    await expect(ledger.reverseEntry(db, await entryOf(e.id))).rejects.toThrow("이후 거래");
    await ledger.reverseEntry(db, await entryOf(sale.id));
    await ledger.reverseEntry(db, await entryOf(dividend.id));
    await ledger.reverseEntry(db, await entryOf(e.id));
    expect((await results()).p.base.get(id.get("ELEC")!)!.items.GIR2003).toBeCloseTo(before.items.GIR2003, 0);
  });
  it("asks once how a holding is measured, and keeps the facts while it waits", async () => {
    await record("share_purchase", "USA", "2025-02-01", { amount: 100, shares: 10 });
    const v = await record("share_valuation", "USA", "2025-06-30", { amount: 130 });
    expect(v.status).toBe("needs_judgement");
    await ledger.answerEvent(db, v.id, { measure: "oci" });
    expect(await lines(v.id)).toMatchObject([{ account: "1300", amount: 30 }, { account: "3050", amount: -30 }]);
    const sale = await record("share_disposal", "USA", "2025-07-31", { amount: 70, shares: 5 });
    expect(sale.status).toBe("posted");
    expect(await lines(sale.id)).toMatchObject([{ account: "1010", amount: 70 }, { account: "1300", amount: -65 }, { account: "3050", amount: -5 }]);
  });
  it("refuses what cannot have happened, and leaves nothing behind", async () => {
    const count = async () => (await db.query<{ n: number }>("select count(*)::int as n from share_movements"))[0].n;
    const before = await count();
    await expect(record("share_disposal", "USA", "2025-08-31", { amount: 70, shares: 6 })).rejects.toThrow("많이 처분");
    await expect(record("share_purchase", "USA", "2025-07-01", { amount: 70, shares: 6 })).rejects.toThrow("날짜 순서");
    await expect(record("dividend_received", "VINA", "2025-07-01", { amount: 70, source: "earnings" })).rejects.toThrow("보유한 기록이 없습니다");
    await expect(ledger.addOpeningLot(db, { entityId: id.get("USA")!, securityId: await security(), date: "2024-01-01", shares: 1, cost: 1 })).rejects.toThrow("이미 거래");
    await expect(ledger.addOpeningLot(db, { entityId: id.get("VINA")!, securityId: await security(), date: "2025-01-01", shares: 1, cost: 1 })).rejects.toThrow("취득 거래로");
    await expect(ledger.setCostMethod(db, "fifo")).rejects.toThrow("바꿀 수 없습니다");
    expect(await count()).toBe(before);
  });
  it("takes capital returned by a dividend off the carrying amount", async () => {
    await record("dividend_received", "USA", "2025-09-30", { amount: 25, source: "premium" });
    const sale = await record("share_disposal", "USA", "2025-10-31", { amount: 40, shares: 5 });
    expect(await lines(sale.id)).toMatchObject([{ amount: 40 }, { account: "1300", amount: -40 }]);
  });
});

describe("Pillar Two adjustments", () => {
  /** What one event changes in the calculation of its company. */
  const effect = async (type: string, values: object, company = "ELEC") => {
    const read = async () => (await results()).p.base.get(id.get(company)!)!;
    const before = await read();
    const e = await ledger.recordEvent(db, { type, entityId: id.get(company)!, date: "2025-06-30", description: "시험", values: { amount: 100e6, ...values } });
    const after = await read();
    const items = Object.fromEntries(Object.entries(after.items).map(([k, x]) => [k, Math.round((x - before.items[k as keyof typeof before.items]) / 1e6)]).filter(([, x]) => x !== 0));
    return { id: e.id, status: e.status, items, income: Math.round((after.income - before.income) / 1e6), covered: Math.round((after.covered - before.covered) / 1e6) };
  };
  const elect = (...articles: string[]) => Promise.all(articles.map((a) => db.query("insert into p2_election_records (election_year, jurisdiction, election) values ($1, 'KR', $2)", [YEAR, a])));

  // type, values, income, covered taxes
  it.each([
    ["interest", { direction: "paid" }, -100, 0],
    ["hybrid_distribution", { capital: "yes" }, -100, 0],
    ["revaluation", {}, 100, 0],
    ["revaluation", { amount: -100e6, profit: -30e6 }, -100, 0],
    ["asset_gain", { kind: "value" }, 100, 0],
    ["pension", { contribution: 60e6, fund: "fund", location: "local" }, -60, 0],
    ["pension", { contribution: 60e6, fund: "direct", location: "local" }, -100, 0],
    ["stock_compensation", { deduction: 140e6, location: "local" }, -100, 0],
    ["current_tax", { nature: "income" }, 0, 100],
    ["current_tax", { nature: "income", timing: "uncertain" }, 0, 0],
    ["current_tax", { nature: "income", timing: "late" }, 0, 0],
    ["current_tax", { nature: "expensed" }, 0, 100],
    ["current_tax", { nature: "penalty", large: "yes" }, 0, 0],
    ["current_tax", { nature: "penalty", large: "no" }, -100, 0],
    ["current_tax", { nature: "illegal" }, 0, 0],
    ["tax_payment", { uncertain: 40e6 }, 0, 40],
    ["tax_refund", { booked: "tax" }, 0, -100],
    ["tax_refund", { booked: "income" }, 0, -100],
    ["tax_credit", { booked: "tax", refundable: "qualified" }, 100, 0],
    ["tax_credit", { booked: "income", refundable: "qualified" }, 100, 0],
    ["tax_credit", { booked: "tax", refundable: "no" }, 0, -100],
    ["tax_credit", { booked: "income", refundable: "no" }, 0, -100],
    ["deferred_tax", { rate: 25 }, 0, 60],
    ["deferred_tax", { rate: 10 }, 0, 100],
    ["deferred_tax", { rate: 10, origin: "loss" }, 0, 150],
    ["deferred_tax", { rate: 25, origin: "oci" }, 0, 60],
    ["deferred_tax", { origin: "oci_excluded" }, 0, 0],
    ["deferred_tax", { origin: "valuation" }, 0, 0],
    ["foreign_exchange", { counter: "receivable", functional: "same" }, 100, 0],
    ["foreign_exchange", { counter: "receivable", functional: "different", taxGain: -20e6 }, -20, 0],
    ["correction", { counter: "receivable", nature: "error", period: "in" }, 100, 0],
    ["correction", { counter: "receivable", nature: "policy", period: "before" }, 0, 0],
    ["correction", { counter: "receivable", nature: "reopen" }, 0, 0],
    ["debt_release", { distress: "court" }, 0, 0],
    ["debt_release", { distress: "no" }, 100, 0],
    ["pillar2_adjustment", { item: "GIR2025", amount: -50e6 }, -50, 0],
    ["pillar2_adjustment", { item: "GIR2410", amount: -50e6 }, 0, -50],
    ["pillar2_adjustment", { item: "GIR2509", amount: 30e6 }, 0, 30],
  ])("%s %o", async (type, values, income, covered) => {
    const e = await effect(type, values);
    expect({ income: e.income, covered: e.covered }).toEqual({ income, covered });
    expect((await db.query("select pillar2_open from business_events where id = $1", [e.id]))[0].pillar2_open).toBe(false);
  });
  it("keeps the books of the group in balance", async () => {
    const { c } = await results();
    expect(c.issues.filter((i) => i.level === "error")).toEqual([]);
    expect(Math.abs(c.totals.assets - c.totals.liabilities - c.totals.ownersEquity - c.totals.nci)).toBeLessThan(1);
  });
  it("adds back the expense of a low-tax intragroup financing arrangement", async () => {
    expect(await effect("interest", { direction: "paid", partner: id.get("HQ")!, arrangement: "low_tax" }, "VINA")).toMatchObject({ income: 0 });
  });
  it("moves income between two companies at the arm's length price, across currencies, without an entry", async () => {
    const usa = async () => (await results()).p.base.get(id.get("USA")!)!.income;
    const before = await usa();
    const e = await effect("transfer_pricing", { partner: id.get("USA")! });
    expect(e).toMatchObject({ status: "no_entry", income: 100, items: { GIR2013: 100 } });
    expect(await usa()).toBeCloseTo(before - 100e6, -1);
    expect(await lines(e.id)).toEqual([]);
    await ledger.answerEvent(db, e.id, { mirror: "no" });
    expect(await usa()).toBeCloseTo(before, -1);
    await expect(ledger.answerEvent(db, e.id, { mirror: "yes" })).rejects.toThrow("이미 끝난");
  });
  it("counts an adjustment only while its entry stands", async () => {
    const e = await effect("pension", { contribution: 0, fund: "fund", location: "local" });
    expect(e.items).toEqual({ GIR2010: 100 });
    const read = async () => (await results()).p.base.get(id.get("ELEC")!)!.items.GIR2010;
    const before = await read();
    const [entry] = await db.query<{ id: number }>("select id from journal_entries where event_id = $1", [e.id]);
    await ledger.reverseEntry(db, entry.id);
    expect(await read()).toBeCloseTo(before - 100e6, 0);
  });
  it("applies elections of the jurisdiction to what is already recorded", async () => {
    const e = (await results()).p.base.get(id.get("ELEC")!)!;
    expect([e.items.GIR2012, e.items.GIR2015, e.items.GIR2018]).toEqual([0, 0, 0]);
    await elect("3.2.2", "3.2.5", "3.2.8");
    expect((await effect("stock_compensation", { deduction: 140e6, location: "local" })).income).toBe(-140);
    expect((await effect("asset_gain", { kind: "value" })).income).toBe(0);
    expect((await effect("asset_gain", { kind: "disposal", proceeds: 300e6, excluded: 50e6 })).income).toBe(150);
    expect((await results()).p.base.get(id.get("ELEC")!)!.items.GIR2018).toBe(0); // its buyers are in other countries
    await db.query("insert into inventory_profits (fiscal_year, seller_id, buyer_id, opening, closing) values ($1, $2, $3, 10, 35)", [YEAR, id.get("ELEC")!, id.get("HQ")!]);
    expect((await results()).p.base.get(id.get("ELEC")!)!.items.GIR2018).toBe(-25);
    await db.query("delete from p2_election_records");
    await db.query("delete from inventory_profits where buyer_id = $1", [id.get("HQ")!]);
  });
  it("adds up to the totals of the return", async () => {
    for (const g of (await results()).p.base.values()) {
      const sum = (prefix: string) => Object.entries(g.items).reduce((s, [k, x]) => (k.startsWith(prefix) ? s + x : s), 0);
      expect(g.income).toBeCloseTo(g.fanil + sum("GIR20"), 0);
      expect(g.covered).toBeCloseTo(g.currentTax + g.allocated + sum("GIR24"), 0);
      expect(g.items.GIR2416).toBeCloseTo(g.deferredExpense + sum("GIR25") + g.recast, 0);
    }
  });
  it("covers every adjustment item of the return", () => {
    expect(ADJUSTMENTS).toHaveLength(26 + 17 + 16);
    const options = eventType("pillar2_adjustment").fields[0].options!.map(([k]) => k);
    expect(ADJUSTMENTS.filter((a) => !options.includes(a.code)).map((a) => a.code)).toEqual(["GIR2416"]);
  });
});

describe("books", () => {
  const entry = (amounts: number[]) => ({
    entityId: id.get("HQ")!, year: YEAR, date: "2025-08-01", description: "시험", lines: amounts.map((amount) => ({ account: "1010", amount })),
  });
  it("refuse an entry that does not balance, and leave nothing behind", async () => {
    const count = async () => (await db.query<{ n: number }>("select count(*)::int as n from journal_entries"))[0].n;
    const before = await count();
    await expect(ledger.recordManual(db, entry([100, -99]), true)).rejects.toThrow("맞지 않습니다");
    expect(await count()).toBe(before);
  });
  it("never change a posted entry, but reverse it once", async () => {
    const n = await ledger.recordManual(db, entry([100, -100]), true);
    await expect(db.query("update journal_lines set amount = 5 where entry_id = $1", [n])).rejects.toThrow("확정된 전표");
    await expect(db.query("insert into journal_lines (entry_id, line_no, account_code, amount) values ($1, 9, '1010', 1)", [n])).rejects.toThrow("확정된 전표");
    await expect(db.query("delete from journal_entries where id = $1", [n])).rejects.toThrow("확정된 전표");
    await ledger.reverseEntry(db, n);
    await expect(ledger.reverseEntry(db, n)).rejects.toThrow("이미 역분개");
  });
  it("are locked for a closed year", async () => {
    await db.query("update fiscal_years set closed = true where year = $1", [YEAR]);
    await expect(ledger.recordManual(db, entry([1, -1]), true)).rejects.toThrow("마감");
    await db.query("update fiscal_years set closed = false where year = $1", [YEAR]);
  });
  it("take the Pillar Two tax without changing the Pillar Two result", async () => {
    const before = (await results()).p;
    expect(await draftPillar2Entries(db, YEAR)).toBe(2);
    expect(await draftPillar2Entries(db, YEAR)).toBe(2); // drafts are replaced
    const drafts = await db.query<{ id: number }>("select id from journal_entries where source = 'pillar2'");
    expect(drafts).toHaveLength(2);
    for (const x of drafts) await ledger.approveEntry(db, x.id);
    const after = await results();
    after.p.groups.forEach((g, i) => expect(g.gross).toBeCloseTo(before.groups[i].gross, 0));
    expect(after.c.rows.find((r) => r.account.role === "p2_tax")!.consolidated).toBeCloseTo(before.payable.reduce((s, x) => s + x.qdmtt + x.iir, 0), -3);
    await expect(draftPillar2Entries(db, YEAR)).rejects.toThrow("이미 확정");
  });
});

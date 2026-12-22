import { closeYear, openNextYear } from "../src/db/years.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Database, migrate, openPglite } from "../src/db/client.ts";
import * as ledger from "../src/db/ledger.ts";
import { loadYear } from "../src/db/queries.ts";
import { seedSole } from "../src/db/seed-sole.ts";
import { setLegalForm, startCompany } from "../src/db/start.ts";
import { addPayee, closingLines, incomeYear, listPayees, saveProfile, validBusinessNo, vatYear, withholdingYear } from "../src/db/tax.ts";
import { childCredit, entertainmentLimit, incomeReturn, incomeTax, umbrellaLimit } from "../src/lib/tax/income.ts";
import type { Profile } from "../src/lib/tax/profile.ts";
import { type Document, dueDay, NO_EXTRAS, vatReturn } from "../src/lib/tax/vat.ts";
import { dailyTax, healthPremium, localTax, occasionalTax, pensionPremium, salaryTax, serviceRate, withholdingReturn } from "../src/lib/tax/withholding.ts";
import { WAGE_TABLE } from "../src/lib/tax/wage-table.ts";

const M = 1e6;
const PROFILE: Profile = { regime: "general", industry: "restaurant", consumer: true, priorSales: 0, efile: true, licensed: false, halfYearly: false };
const doc = (kind: Document["kind"], amount: number, values: object, regime = "general"): Document => ({ kind, date: "2026-03-01", values: { amount, regime, ...values } });
const file = (documents: Document[], profile: Partial<Profile> = {}, more: object = {}) =>
  vatReturn({ profile: { ...PROFILE, ...profile }, year: 2026, documents, extras: NO_EXTRAS, notice: 0, cardCreditUsed: 0, ...more });
const balanced = (r: ReturnType<typeof file>, regime: Profile["regime"] = "general") => closingLines(r, regime).reduce((s, [, x]) => s + x, 0);

describe("value added tax", () => {
  it("files a general taxpayer: worked by hand", () => {
    const r = file([
      doc("sale", 30 * M, { evidence: "tax_invoice" }), doc("sale", 20 * M, { evidence: "card" }), doc("sale", 5 * M, { evidence: "zero_other" }),
      doc("purchase", 10 * M, { evidence: "tax_invoice", item: "inventory", deduct: "yes" }), doc("purchase", 4 * M, { evidence: "tax_invoice", item: "asset", deduct: "yes" }),
      doc("purchase", 1 * M, { evidence: "card", item: "supplies", deduct: "yes" }), doc("purchase", 2 * M, { evidence: "tax_invoice", item: "vehicle", deduct: "car" }), doc("purchase", 1 * M, { evidence: "card", item: "entertainment" }),
      doc("purchase", 10.9 * M, { evidence: "exempt_invoice", item: "agri" }),
    ]);
    // output 5,000,000; input 1,000,000 + 400,000 + 100,000; deemed 10.9m × 9/109; card slips 22m × 1.3%; filing online 5,000
    expect(r).toMatchObject({ output: 5 * M, inputBooked: 1.5 * M, deemed: 900_000, cardCredit: 286_000, credits: 291_000, due: 5 * M - 1.5 * M - 900_000 - 291_000 });
    expect(r.lines.find((l) => l.no === "16")!.tax).toBe(200_000); // the car invoice is listed, then denied; the card slip is not listed
    expect(r.lines.find((l) => l.no === "9")!.base).toBe(55 * M);
    expect(balanced(r)).toBeCloseTo(0);
  });
  it("limits the deemed input tax and lowers its rate above 200 million", () => {
    const agri = doc("purchase", 100 * M, { evidence: "exempt_invoice", item: "agri" });
    expect(file([doc("sale", 80 * M, { evidence: "other" }), agri]).deemed).toBe(Math.round(60 * M * 9 / 109));
    expect(file([doc("sale", 250 * M, { evidence: "other" }), agri]).deemed).toBe(Math.round(100 * M * 8 / 108));
    expect(file([doc("sale", 80 * M, { evidence: "other" }), agri], { industry: "manufacturing" }).deemed).toBe(Math.round(52 * M * 4 / 104));
  });
  it("splits common input tax by exempt sales, except where it is small", () => {
    const common = (tax: number, exempt: number) => file([doc("sale", 100 * M - exempt, { evidence: "other" }), doc("sale", exempt, { evidence: "exempt" }), doc("purchase", tax * 10, { evidence: "tax_invoice", item: "rent", deduct: "common" })]);
    expect(common(1 * M, 30 * M).commonDenied).toBe(300_000);
    expect(balanced(common(1 * M, 30 * M))).toBeCloseTo(0);
    expect(common(1 * M, 4 * M).commonDenied).toBe(0);
    expect(common(40_000, 50 * M).commonDenied).toBe(0);
  });
  it("gives the card credit up to the year's cap, never as a refund, and not to large sellers", () => {
    const card = [doc("sale", 1_000 * M, { evidence: "card" })];
    expect(file(card).cardCredit).toBe(10 * M);
    expect(file(card, {}, { cardCreditUsed: 8 * M }).cardCredit).toBe(2 * M);
    expect(file(card, { priorSales: 1_000 * M + 1 }).cardCredit).toBe(0);
    expect(file(card, { consumer: false }).cardCredit).toBe(0);
    const refund = file([doc("sale", 10 * M, { evidence: "card" }), doc("purchase", 20 * M, { evidence: "tax_invoice", item: "asset", deduct: "yes" })]);
    expect(refund).toMatchObject({ cardCredit: 0, due: -1 * M - 5_000 });
    expect(balanced(refund)).toBeCloseTo(0);
  });
  it("carries bad debts, the advance payment and penalties to the amount due", () => {
    const r = file([doc("sale", 100 * M, { evidence: "tax_invoice" })], {}, { notice: 2 * M, extras: { badDebt: 1 * M, otherCredit: 100_000, penalty: 50_000 } });
    expect(r.due).toBe(10 * M - 1 * M - 5_000 - 100_000 - 2 * M + 50_000);
    expect(balanced(r)).toBeCloseTo(0);
    expect(file([]).due).toBe(0); // no credit for filing an empty return
  });
  it("files a simplified taxpayer on gross receipts, and frees one below 48 million", () => {
    const buy = doc("purchase", 10 * M, { evidence: "tax_invoice", item: "inventory", deduct: "yes" }, "simplified");
    const r = file([doc("sale", 80 * M, { evidence: "card" }, "simplified"), buy], { regime: "simplified" });
    // 80m × 15% × 10% = 1.2m; 11m × 0.5% = 55,000; 5,000; card credit 80m × 1.3% = 1.04m
    expect(r).toMatchObject({ output: 1.2 * M, cardCredit: 1.04 * M, due: 100_000 });
    expect(balanced(r, "simplified")).toBeCloseTo(0);
    const small = file([doc("sale", 47 * M, { evidence: "other" }, "simplified"), buy], { regime: "simplified" });
    expect(small.due).toBe(0);
    expect(balanced(small, "simplified")).toBeCloseTo(0);
  });
});

it("moves a deadline off the weekend", () => {
  expect([dueDay(2026, 1), dueDay(2026, 2)]).toEqual(["2026년 7월 27일", "2027년 1월 25일"]);
});

describe("withholding", () => {
  const one = { family: 1, children: 0, ratio: 100 };
  it("reads the wage table as published", () => {
    expect(WAGE_TABLE.every((r) => r.length === 12 && r.every(Number.isInteger))).toBe(true);
    const rows: [number, number[]][] = [[2_000_000, [19_520, 14_750, 6_600, 3_220]], [2_520_000, [36_280, 29_280, 16_950, 13_580]], [3_019_999, [74_350, 56_850, 31_940, 26_690]], [5_000_000, [335_470, 306_710, 237_850, 219_100]], [8_000_000, [959_500, 909_890, 768_550, 738_550]]];
    for (const [pay, taxes] of rows) taxes.forEach((tax, i) => expect(salaryTax(pay, { ...one, family: i + 1 }, "2026-05-25")).toBe(tax));
    expect(salaryTax(1_000_000, one, "2026-05-25")).toBe(0);
  });
  it("adds the published amounts above 10 million won", () => {
    expect(salaryTax(10 * M, one, "2026-05-25")).toBe(1_507_400);
    expect(salaryTax(12 * M, one, "2026-05-25")).toBe(1_507_400 + 25_000 + 686_000);
    expect(salaryTax(50 * M, one, "2026-05-25")).toBe(1_507_400 + 13_394_600 + 2_100_000);
  });
  it("takes off the child credit of the month paid, then the chosen ratio", () => {
    const e = { family: 4, children: 2, ratio: 80 };
    expect(salaryTax(5 * M, { ...e, ratio: 100 }, "2026-03-25")).toBe(219_100 - 45_830);
    expect(salaryTax(5 * M, { ...e, ratio: 100 }, "2026-02-25")).toBe(219_100 - 29_160);
    expect(salaryTax(5 * M, e, "2026-03-25")).toBe(138_610);
    expect(salaryTax(1_060_000 + 40_000, one, "2026-03-25")).toBe(1_600);
    expect(salaryTax(2_000_000, { family: 4, children: 1, ratio: 100 }, "2026-03-25")).toBe(0);
  });
  it("taxes daily wages as in the example of the National Tax Service", () => {
    expect([dailyTax(200_000, 5), localTax(dailyTax(200_000, 5))]).toEqual([6_750, 670]);
    expect(dailyTax(187_000, 1)).toBe(0);
    expect(dailyTax(150_000, 20)).toBe(0);
  });
  it("taxes services by the date paid and the kind of income", () => {
    expect([serviceRate("2026-12-31", false), serviceRate("2027-01-01", false), serviceRate("2027-01-01", true)]).toEqual([0.03, 0.02, 0.03]);
    expect([occasionalTax(125_000), occasionalTax(300_000)]).toEqual([0, 24_000]);
  });
  it("works out the premiums of the month", () => {
    expect([pensionPremium(3 * M, "2026-05-25"), pensionPremium(9 * M, "2026-06-25"), pensionPremium(9 * M, "2026-07-25")]).toEqual([142_500, 302_570, 313_020]);
    expect(healthPremium(3 * M, "2026-05-25")).toBe(107_850 + 14_170);
    expect(healthPremium(3 * M, "2027-01-25")).toBe(107_850 + 14_990);
  });
  it("adds up the return and counts each person once", () => {
    const p = { month: 5, local: 0, occasional: false };
    const r = withholdingReturn([{ ...p, type: "salary_payment", payee: 1, paid: 100, tax: 10 }, { ...p, type: "salary_payment", payee: 1, paid: 50, tax: 5 }, { ...p, type: "fee_payment", payee: 2, paid: 30, tax: 1 }, { ...p, type: "fee_payment", payee: 3, paid: 20, tax: 2, occasional: true }]);
    expect(Object.fromEntries(r.lines.map((l) => [l.code, [l.people, l.paid, l.tax]]))).toEqual({ A01: [1, 150, 15], A03: [0, 0, 0], A10: [1, 150, 15], A25: [1, 30, 1], A42: [1, 20, 2], A99: [3, 200, 18] });
  });
});

describe("individual income tax", () => {
  it("is continuous across its brackets", () => {
    for (const edge of [14, 50, 88, 150, 300, 500, 1000]) expect(incomeTax(edge * M + 100).tax - incomeTax(edge * M).tax).toBeLessThanOrEqual(45);
    expect([incomeTax(14 * M).tax, incomeTax(50 * M).tax, incomeTax(100 * M).tax]).toEqual([840_000, 6_240_000, 19_560_000]);
  });
  it("works out a return: checked by hand", () => {
    const r = incomeReturn({
      profile: PROFILE, year: 2026, revenue: 120 * M, expenses: 70 * M, adjustments: [{ label: "", amount: 5 * M }],
      answers: { family: 3, children: 1, pension: 3 * M, umbrella: 6 * M, lossCarried: 5 * M, pensionSavings: 7 * M, interim: 1 * M },
    });
    // 55m − 5m = 50m; 4.5 + 3 + 5 (umbrella cap at 50m) = 12.5m; base 37.5m; tax 4,365,000
    expect(r).toMatchObject({ business: 55 * M, total: 50 * M, deducted: 12.5 * M, base: 37.5 * M, tax: 4_365_000 });
    // 250,000 + 6m × 12% + 70,000 + 20% of the tax + 10,000
    expect(r.credited).toBe(250_000 + 720_000 + 70_000 + 873_000 + 10_000);
    expect(r.due).toBe(4_365_000 - r.credited - 1 * M);
  });
  it("keeps credits within the tax, and a loss for later years", () => {
    const r = incomeReturn({ profile: PROFILE, year: 2026, revenue: 10 * M, expenses: 8 * M, adjustments: [], answers: { withheld: 30_000 } });
    expect(r).toMatchObject({ decided: 0, due: -30_000 });
    expect(incomeReturn({ profile: PROFILE, year: 2026, revenue: 0, expenses: 8 * M, adjustments: [], answers: { otherIncome: 3 * M } })).toMatchObject({ total: 0, loss: 5 * M, due: 0 });
  });
  it("refuses the bookkeeping credit to those who must keep double-entry books", () => {
    const credit = (p: Partial<Profile>) => incomeReturn({ profile: { ...PROFILE, ...p }, year: 2026, revenue: 200 * M, expenses: 100 * M, adjustments: [], answers: {} }).credits.find((c) => c.label === "기장세액공제")?.amount;
    expect([credit({}), credit({ priorSales: 150 * M }), credit({ licensed: true }), credit({ industry: "retail", priorSales: 150 * M })]).toEqual([1 * M, undefined, undefined, 1 * M]);
  });
  it("knows its limits", () => {
    expect([40, 60, 100, 101].map((x) => umbrellaLimit(x * M) / M)).toEqual([6, 5, 4, 2]);
    expect([0, 1, 2, 4].map(childCredit)).toEqual([0, 250_000, 550_000, 1_350_000]);
    expect(entertainmentLimit(500 * M)).toBe(37.5 * M);
  });
});

describe("a sole proprietor's books", () => {
  let db: Database, id = 0;
  const record = (type: string, date: string, values: object) => ledger.recordEvent(db, { type, entityId: id, date, description: "", values: { ...values } });
  const lines = async (event: number) => Object.fromEntries((await db.query<{ role: string; amount: number }>(
    `select a.role, sum(l.amount)::float8 as amount from journal_lines l join journal_entries j on j.id = l.entry_id join accounts a on a.code = l.account_code where j.event_id = $1 group by a.role`, [event])).map((r) => [r.role, r.amount]));
  const balance = async (role: string) => { const d = await loadYear(db, 2026), code = d.accounts.find((a) => a.role === role)!.code; return d.lines.filter((l) => l.account === code).reduce((s, l) => s + l.amount, 0); };
  beforeAll(async () => {
    db = await openPglite();
    await migrate(db);
    await seedSole(db);
    id = (await db.query<{ id: number }>("select id from entities"))[0].id;
  }, 60_000);
  afterAll(() => db.close());

  it("agrees with its own returns", async () => {
    const y = (await vatYear(db, id, 2026))!;
    expect(y.periods.map((p) => [p.period, Boolean(p.filed), p.waiting])).toEqual([[1, true, 0], [2, false, 1]]);
    // What is left on the tax accounts is the open period; the filed one became one amount due.
    expect(await balance("vat_out")).toBeCloseTo(-y.periods[1].result.output);
    expect(await balance("vat_in")).toBeCloseTo(y.periods[1].result.inputBooked);
    expect(await balance("vat_payable")).toBeCloseTo(-y.periods[0].result.due);
    const w = await withholdingYear(db, id, 2026);
    expect(await balance("withheld_tax")).toBeCloseTo(-w.periods.reduce((s, p) => s + p.tax + p.local, 0));
    expect(w.people.reduce((s, p) => s + p.tax, 0)).toBe(w.periods.reduce((s, p) => s + p.tax, 0));
    const t = (await incomeYear(db, id, 2026))!;
    expect(t.todo).toEqual({ open: 2, vat: [2], inventory: false });
    expect(t.result.business).toBe(Math.round(t.revenue - t.expenses));
  });
  it("asks accounting what it cannot tell, then posts", async () => {
    const e = await record("vat_purchase", "2026-08-01", { amount: 100_000, evidence: "tax_invoice", settlement: "credit", item: "supplies" });
    expect(e.status).toBe("needs_judgement");
    expect(await ledger.answerEvent(db, e.id, { deduct: "unrelated" })).toBe("posted");
    expect(await lines(e.id)).toEqual({ supplies: 110_000, payable: -110_000 });
    expect((await incomeYear(db, id, 2026))!.automatic.find((a) => a.label === "업무와 관련 없는 지출")!.amount).toBe(110_000);
    const meal = await record("vat_purchase", "2026-08-02", { amount: 50_000, evidence: "card", settlement: "cash", item: "entertainment" });
    expect([meal.status, await lines(meal.id)]).toEqual(["posted", { entertainment: 55_000, cash: -55_000 }]);
    const fee = await record("fee_payment", "2026-08-03", { payee: (await listPayees(db, id)).find((p) => p.kind === "service")!.id, amount: 1 * M });
    expect(fee.status).toBe("needs_judgement");
    await ledger.answerEvent(db, fee.id, { nature: "business" });
    expect(await lines(fee.id)).toEqual({ fees: 1 * M, withheld_tax: -33_000, cash: -967_000 });
  });
  it("keeps what was typed for a premium and works out the rest", async () => {
    await addPayee(db, id, { name: "정직원", kind: "employee", family: 1, children: 0, ratio: 100, pension: true, health: true, employment: true, keepsRate: false });
    const payee = (await listPayees(db, id)).find((p) => p.name === "정직원")!.id;
    const e = await record("salary_payment", "2026-09-25", { payee, amount: 3 * M, nontaxable: 200_000, pension: 150_000 });
    const own = 150_000 + 122_020 + 27_000, held = 74_350 + 7_430;
    expect(await lines(e.id)).toEqual({ payroll: 3.2 * M, employer_insurance: own + 7_500, withheld_tax: -held, insurance_payable: -2 * own - 7_500, cash: -(3.2 * M - held - own) });
    await expect(record("daily_wage", "2026-09-25", { payee, amount: 1, days: 1 })).rejects.toThrow("구분");
  });
  it("locks a filed period until the return is taken back", async () => {
    const sale = { amount: 1 * M, evidence: "card", settlement: "cash", supplied: "yes" };
    await expect(record("vat_sale", "2026-06-30", sale)).rejects.toThrow("확정한 기간");
    const [june] = await db.query<{ id: number }>("select j.id from journal_entries j join business_events b on b.id = j.event_id where b.type = 'vat_sale' and b.event_date = '2026-06-30' limit 1");
    await expect(ledger.reverseEntry(db, june.id)).rejects.toThrow("확정한 기간");
    await expect(ledger.fileVatReturn(db, id, 2026, 2, NO_EXTRAS)).rejects.toThrow("확정되지 않은 증빙이 1건");
    const before = (await vatYear(db, id, 2026))!.periods[0];
    await ledger.reverseEntry(db, before.filed!.entryId!);
    await record("vat_sale", "2026-06-30", sale);
    const entry = await ledger.fileVatReturn(db, id, 2026, 1, NO_EXTRAS), after = (await vatYear(db, id, 2026))!.periods[0];
    expect(after.filed!.entryId).toBe(entry);
    expect(after.result.due).toBeCloseTo(before.result.due + 100_000 - 14_300);
  });
  it("moves what was used of the stock to its cost, and refuses more than the books hold", async () => {
    await expect(record("inventory_count", "2026-12-31", { counted: 900 * M })).rejects.toThrow("장부의 재고");
    expect(await balance("inventory")).toBeCloseTo(900_000);
  });
  it("keeps the regime and the legal form once transactions rest on them", async () => {
    await expect(saveProfile(db, id, 2026, { ...PROFILE, regime: "simplified" })).rejects.toThrow("과세 유형");
    await expect(setLegalForm(db, id, "corporation")).rejects.toThrow("사업 형태");
    await expect(record("current_tax", "2026-12-31", { amount: 1 })).rejects.toThrow("법인만");
  });
  it("leaves a corporation as it was, and needs a tax profile first", async () => {
    const other = await openPglite();
    await migrate(other);
    await startCompany(other, { name: "법인", jurisdiction: "KR", currency: "KRW", year: 2026, modules: ["closing"] });
    const sale = () => ledger.recordEvent(other, { type: "vat_sale", entityId: 1, date: "2026-01-31", description: "", values: { amount: 1000, evidence: "card", settlement: "cash", supplied: "yes" } });
    await expect(sale()).rejects.toThrow("개인사업자만");
    await setLegalForm(other, 1, "individual");
    await expect(sale()).rejects.toThrow("세무 기준");
    await saveProfile(other, 1, 2026, { ...PROFILE, regime: "simplified" });
    expect((await sale()).status).toBe("posted");
    const d = await loadYear(other, 2026);
    expect(d.lines.map((l) => l.amount).sort()).toEqual([-1000, 1000]); // gross receipts, no output tax
    await other.close();
  });
  it("hands the balances, the tax profile and the year's sales to the next year", async () => {
    const other = await openPglite();
    await migrate(other);
    await seedSole(other);
    for (const e of await other.query<{ id: number }>("select id from business_events where status = 'needs_judgement'")) await ledger.voidEvent(other, e.id);
    await openNextYear(other);
    await expect(closeYear(other, 2026)).rejects.toThrow("2기 부가가치세");
    const [{ id: own }] = await other.query<{ id: number }>("select id from entities");
    await ledger.fileVatReturn(other, own, 2026, 2, NO_EXTRAS);
    const due = (await vatYear(other, own, 2026))!.periods[1].result.due, before = (await incomeYear(other, own, 2026))!.result;
    await closeYear(other, 2026);
    const next = (await vatYear(other, own, 2027))!, d = await loadYear(other, 2027), of = (role: string) => { const code = d.accounts.find((a) => a.role === role)!.code; return d.lines.filter((l) => l.account === code).reduce((s, l) => s + l.amount, 0); };
    expect(next.profile.priorSales).toBeCloseTo((await other.query<{ s: number }>("select -sum(l.amount)::float8 as s from journal_lines l join journal_entries j on j.id = l.entry_id join accounts a on a.code = l.account_code where a.role = 'sales' and j.status = 'posted'"))[0].s);
    expect(next.periods.every((p) => !p.filed && !p.result.due)).toBe(true);
    expect(of("vat_payable")).toBeLessThanOrEqual(-due);
    // Paying in January last year's tax; the old return stays as it was.
    const paid = await ledger.recordEvent(other, { type: "vat_payment", entityId: own, date: "2027-01-25", description: "", values: { kind: "final", amount: due } });
    expect(paid.status).toBe("posted");
    expect((await incomeYear(other, own, 2027))!.revenue).toBe(0);
    expect((await incomeYear(other, own, 2026))!.result).toEqual(before);
    await other.close();
  });
  it("checks business registration numbers", () => {
    expect([validBusinessNo("1248100998"), validBusinessNo("1248100999"), validBusinessNo("123")]).toEqual([true, false, false]);
  });
});

import { describe, expect, it } from "vitest";
import { type Account, type Company, type ConsolidationInput, consolidate, type Holding } from "../src/lib/consolidation/engine.ts";
import { ACCOUNTS } from "../src/db/accounts.ts";

const accounts: Account[] = ACCOUNTS;
const code = (role: string) => accounts.find((a) => a.role === role)!.code;
const company = (id: number, more: Partial<Company> = {}): Company => ({
  id, code: `C${id}`, name: `C${id}`, currency: "KRW", isUpe: id === 1, equityMethod: false, controllerId: id === 1 ? null : 1, ...more,
});
const holding = (holderId: number, investeeId: number, ratio: number, netAssetsAcquired: number, investeeRate = 1, holderRate = 1): Holding =>
  ({ holderId, investeeId, ratio, netAssetsAcquired, investeeRate, holderRate });
type B = [entity: number, role: string, amount: number, partner?: number];
const run = (companies: Company[], holdings: Holding[], balances: B[], more: Partial<ConsolidationInput> = {}) =>
  consolidate({
    groupCurrency: "KRW", companies, holdings, accounts, rates: {}, historical: {}, inventory: [],
    balances: balances.map(([entityId, role, amount, partner]) => ({ entityId, account: code(role), amount, partnerId: partner ?? null })), ...more,
  });
const row = (r: ReturnType<typeof run>, role: string) => r.rows.find((x) => x.account.role === role)?.consolidated ?? 0;
const balanced = (r: ReturnType<typeof run>) => {
  expect(r.issues.filter((i) => i.level === "error")).toEqual([]);
  expect(r.totals.assets - r.totals.liabilities).toBeCloseTo(r.totals.ownersEquity + r.totals.nci, 3);
  expect(r.totals.profit).toBeCloseTo(r.totals.ownersProfit + r.totals.nciProfit, 3);
  expect(r.rows.reduce((s, x) => s + x.consolidated, 0)).toBeCloseTo(0, 3);
};

describe("consolidation", () => {
  it("80% subsidiary: goodwill, NCI, intragroup sale, unrealised profit and dividend, by hand", () => {
    const r = run(
      [company(1), company(2)], [holding(1, 2, 0.8, 1000)],
      [
        [1, "cash", 540], [1, "investment", 900, 2], [1, "capital", -1000], [1, "retained_earnings", -300],
        [1, "sales", -500, 2], [1, "cogs", 400], [1, "dividend_income", -40, 2],
        [2, "cash", 1250], [2, "inventory", 100], [2, "capital", -800], [2, "retained_earnings", -400], [2, "dividends_declared", 50],
        [2, "sales", -700], [2, "cogs", 500],
      ],
      { inventory: [{ sellerId: 1, buyerId: 2, opening: 0, closing: 20, taxRate: 0.25 }] },
    );
    balanced(r);
    expect(r.totals.capital).toBeCloseTo(1000);
    expect(row(r, "goodwill")).toBeCloseTo(100); // 900 - 80% x 1,000
    expect(row(r, "sales")).toBeCloseTo(-700);
    expect(row(r, "cogs")).toBeCloseTo(420); // 900 - 500 + 20
    expect(row(r, "inventory")).toBeCloseTo(80);
    expect(row(r, "investment")).toBeCloseTo(0);
    expect(row(r, "dividend_income")).toBeCloseTo(0);
    expect(r.totals.nciProfit).toBeCloseTo(40); // 20% x 200
    expect(r.totals.nci).toBeCloseTo(270); // 20% x 1,350
    expect(r.totals.ownersProfit).toBeCloseTo(245); // 100 - 15 + 160
    expect(r.totals.retainedEarnings).toBeCloseTo(300 + 0.8 * 200 + 245); // post-acquisition 1,200 - 1,000
  });

  it("chain with NCI at two levels", () => {
    const r = run(
      [company(1), company(2), company(3, { controllerId: 2 })], [holding(1, 2, 0.8, 500), holding(2, 3, 0.75, 200)],
      [
        [1, "cash", 600], [1, "investment", 400, 2], [1, "capital", -1000],
        [2, "cash", 350], [2, "investment", 150, 3], [2, "capital", -500],
        [3, "cash", 300], [3, "capital", -200], [3, "sales", -100],
      ],
    );
    balanced(r);
    expect(r.totals.ownersProfit).toBeCloseTo(60);
    expect(r.companies.map((c) => c.nciProfit)).toEqual([0, expect.closeTo(15), expect.closeTo(25)]);
    expect(r.companies[2].effective).toBeCloseTo(0.6);
  });

  it("joint venture by the equity method, dividend out of the carrying amount", () => {
    const r = run(
      [company(1), company(2, { equityMethod: true, controllerId: null })], [holding(1, 2, 0.5, 200)],
      [
        [1, "cash", 910], [1, "investment", 110, 2], [1, "capital", -1000], [1, "dividend_income", -20, 2],
        [2, "cash", 260], [2, "capital", -200], [2, "dividends_declared", 40], [2, "sales", -100],
      ],
    );
    balanced(r);
    expect(row(r, "investment")).toBeCloseTo(140); // 110 + 50 - 20
    expect(row(r, "equity_income")).toBeCloseTo(-50);
    expect(r.totals.nci).toBe(0);
  });

  it("foreign subsidiary: translation difference shared with the NCI, goodwill at the closing rate", () => {
    const r = run(
      [company(1), company(2, { currency: "USD" })], [holding(1, 2, 0.6, 100, 1000)],
      [
        [1, "cash", 30000], [1, "investment", 70000, 2], [1, "capital", -100000],
        [2, "cash", 110], [2, "capital", -100], [2, "sales", -10],
      ],
      { rates: { USD: { average: 1100, closing: 1200 } }, historical: { [`2|${code("capital")}`]: -100000 } },
    );
    balanced(r);
    expect(row(r, "goodwill")).toBeCloseTo(12000); // USD 10 x 1,200
    expect(r.totals.nci).toBeCloseTo(0.4 * 132000);
    expect(r.totals.cta).toBeCloseTo(0.6 * 21000 + 2000);
    expect(r.totals.retainedEarnings).toBeCloseTo(6600);
  });

  it("reports balances that do not agree and still balances", () => {
    const r = run(
      [company(1), company(2)], [holding(1, 2, 1, 100)],
      [
        [1, "cash", 0], [1, "receivable", 50, 2], [1, "investment", 100, 2], [1, "capital", -150],
        [2, "cash", 140], [2, "payable", -40, 1], [2, "capital", -100],
      ],
    );
    balanced(r);
    expect(r.reconciliation[0].difference).toBeCloseTo(10);
    expect(r.issues).toHaveLength(1);
    expect(row(r, "receivable")).toBeCloseTo(10);
  });

  it("random groups: every entry balances and equity and profit add up", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let k = 0; k < 300; k++) {
      const n = 3 + Math.floor(rnd() * 6);
      const companies: Company[] = [company(1)];
      const holdings: Holding[] = [], balances: B[] = [], historical: Record<string, number> = {};
      const rates = { USD: { average: 1300, closing: 1400 } };
      for (let id = 2; id <= n; id++) {
        const up = 1 + Math.floor(rnd() * (id - 1));
        const equityMethod = rnd() < 0.2;
        const currency = rnd() < 0.4 ? "USD" : "KRW";
        companies.push(company(id, { controllerId: equityMethod ? null : up, equityMethod, currency }));
        holdings.push(holding(up, id, equityMethod ? 0.5 : 0.55 + 0.4 * rnd(), 1000 * rnd(), 1200, 1250));
        const other = 2 + Math.floor(rnd() * (n - 1));
        if (other !== id && other !== up) holdings.push(holding(other, id, 0.05, 500, 1200, 1250)); // cycles included
      }
      for (const c of companies) {
        const v: B[] = [
          [c.id, "sales", -1000 * rnd()], [c.id, "cogs", 700 * rnd()], [c.id, "retained_earnings", -500 * rnd()], [c.id, "dividends_declared", 100 * rnd()],
          [c.id, "capital", -1000 * rnd()],
          ...holdings.filter((h) => h.holderId === c.id).flatMap((h): B[] => [
            [c.id, "investment", 900 * rnd(), h.investeeId], [c.id, "dividend_income", -20 * rnd(), h.investeeId]]),
        ];
        balances.push(...v, [c.id, "cash", -v.reduce((s, x) => s + x[2], 0)]);
        if (c.currency === "USD") for (const role of ["capital", "retained_earnings"]) {
          historical[`${c.id}|${code(role)}`] = 1150 * v.filter((x) => x[1] === role).reduce((s, x) => s + x[2], 0);
        }
      }
      balanced(run(companies, holdings, balances, {
        rates, historical, inventory: [{ sellerId: 1 + Math.floor(rnd() * n), buyerId: 1, opening: 5, closing: 9, taxRate: 0.2 }],
      }));
    }
  });
});

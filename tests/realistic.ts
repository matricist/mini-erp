/** The made-up multinational of tests/fixtures/realistic.py in the form of the ERP interface. Only this file knows the columns and codes. */
import { readFileSync } from "node:fs";
import type { Database } from "../src/db/client.ts";
import { elect, saveYearInputs } from "../src/db/decisions.ts";
import { startFromErp } from "../src/db/erp.ts";
import { sheetOf, type SheetKind } from "../src/lib/erp/spec.ts";
import { type Page, workbook } from "../src/lib/workbook.ts";

type Name = string | null;
export type Line = [account: string, amount: number, tag: Name, base: number | null, rate: number | null, partner: Name];
export type Doc = [date: string, text: string, lines: Line[]];
export interface Company { code: string; name: string; country: string; currency: string; chart: string; controller: Name; holder: Name; share: number; kind: string; employees: number; capital: number; opening: [string, number, Name][]; docs: Doc[] }
export interface Figures { fanil: number; income: number; covered: number; deferred: number; moved: number; payroll: number; tangible: number; sbie: number; items: Record<string, number> }
export interface Book {
  year: number; currency: string; rates: Record<string, [number, number]>; law: Record<string, string>; elections: [string, string][]; accounts: Record<string, [string, string]>; companies: Company[];
  expected: {
    companies: Record<string, Figures>; groups: { country: string; members: string[]; income: number; tax: number; sbie: number; gross: number }[];
    tests: Record<string, { revenue: number; profit: number; tax: number; passes: boolean }>; qdmtt: Record<string, number>; iir: Record<string, number>; utpr: Record<string, number>;
    consolidated: { revenue: number; profit: number; ownersProfit: number; equity: number };
  };
}
export const readBook = (): Book => JSON.parse(readFileSync(new URL("./fixtures/realistic.json", import.meta.url), "utf8"));

/** What a tag of the fixture is called in the interface. */
export const TAGS: Record<string, string> = {
  no_adjustment: "N00", dividend_included: "N00", dividend_excluded: "I02", equity_gain: "I03", revaluation: "I04", asymmetric_fx: "I06", policy_disallowed: "I07", prior_error: "I08", policy_change: "I09",
  pension: "I10", debt_release: "I11", stock_compensation: "I12", fair_value: "I15", intragroup_financing: "I17", capital_distribution: "I20", covered_tax: "N00", tax_on_excluded_income: "T02", tax_of_payer: "T03",
  tax_in_expenses: "T04", tax_uncertain: "T05", tax_late: "T06", tax_uncertain_paid: "T07", tax_refund_in_income: "T08", credit_qualified_in_tax: "T09", credit_other_in_income: "T10", tax_in_equity: "T17",
  deferred: "D00", deferred_loss: "D10", deferred_excluded_income: "D01", deferred_disallowed: "D02", deferred_unclaimed: "D03", deferred_valuation: "D04", deferred_rate_change: "D05", deferred_credit: "D06",
  deferred_disallowed_paid: "D08", deferred_recapture_paid: "D09", reorganisation: "I05", arms_length: "I13", policyholder_tax: "I19", of_establishment: "P01", tax_flow_through_benefit: "T11", tax_prior_year: "T12",
  tax_of_establishment: "T21", tax_transparent: "T22", tax_cfc: "T23", tax_hybrid: "T24", tax_to_main_entity: "T28",
  payroll_local: "W01", payroll_abroad: "N00",
};
/** Each chart numbers the same accounts in its own way, so the same number means something else in another company. */
export function accountNumber(b: Book, chart: string, account: string): string {
  const names = Object.keys(b.accounts), n = names.length, i = names.indexOf(account);
  if (i < 0) throw new Error(account);
  return chart === "K" ? String(10_000_000 + i * 1000) : chart === "G" ? String(100_000 + ((i * 7) % n) * 10) : String(4000 + ((i * 11 + 5) % n));
}

export type Cells = (string | number)[];
/** The rows of every sheet, in the order of the columns of src/lib/erp/spec.ts. */
export function rows(b: Book): Record<SheetKind, Cells[]> {
  const of = new Map(b.companies.map((c) => [c.code, c])), cells = (kind: SheetKind, o: Record<string, string | number | null | undefined>) => {
    const known = sheetOf(kind).columns.map((c) => c.key), odd = Object.keys(o).filter((k) => !known.includes(k));
    if (odd.length) throw new Error(`${kind}: ${odd}`);
    return known.map((k) => o[k] ?? "");
  };
  const rate = (currency: string) => b.rates[currency]?.[0] ?? 1, out: Record<SheetKind, Cells[]> = { companies: [], rates: [], accounts: [], balances: [], check: [] };
  for (const c of b.companies) {
    out.companies.push(cells("companies", {
      company: c.code, partner: c.code, name: c.name, country: c.country, currency: c.currency, chart: c.chart, controller: c.controller, holder: c.holder, ratio: c.holder && c.share * 100,
      netAssets: c.holder && c.capital, investeeRate: rate(c.currency), holderRate: c.holder && rate(of.get(c.holder)!.currency), kind: c.kind, employees: c.employees,
    }));
    // One row for each account, trading partner, tag and rate; amounts with a tag amount stand apart from those without.
    const sums = new Map<string, { opening: number; closing: number; base: number | null }>(), whole = new Map<string, number>();
    const add = (account: string, partner: Name, tag: Name, rate: number | null, amount: number, base: number | null, opening: boolean) => {
      const key = [account, partner ?? "", tag ?? "", rate ?? "", base === null ? "" : "sized"].join("|"), s = sums.get(key) ?? { opening: 0, closing: 0, base: null };
      sums.set(key, { opening: s.opening + (opening ? amount : 0), closing: s.closing + amount, base: base === null ? s.base : (s.base ?? 0) + base });
      whole.set(account, (whole.get(account) ?? 0) + amount);
    };
    for (const [account, amount, partner] of c.opening) add(account, partner, null, null, amount, null, true);
    for (const [, , lines] of c.docs) for (const [account, amount, tag, base, rate, partner] of lines) add(account, partner, tag, rate, amount, base, false);
    for (const [key, { opening, closing, base }] of sums) {
      const [account, partner, tag, rate] = key.split("|");
      out.balances.push(cells("balances", { company: c.code, year: b.year, account: accountNumber(b, c.chart, account), partner, code: tag && tag.split("+").map((t) => TAGS[t]).join(" "), opening, closing, base, rate: rate && Number(rate), name: b.accounts[account][0] }));
    }
    for (const [account, closing] of whole) out.check.push(cells("check", { company: c.code, year: b.year, account: accountNumber(b, c.chart, account), closing, name: b.accounts[account][0] }));
  }
  for (const [currency, [average, closing]] of Object.entries(b.rates)) out.rates.push(cells("rates", { year: b.year, currency, average, closing }));
  for (const chart of new Set(b.companies.map((c) => c.chart))) for (const [account, [name, target]] of Object.entries(b.accounts)) {
    out.accounts.push(cells("accounts", { chart, account: accountNumber(b, chart, account), name, target, code: account === "ppe_reval" ? "A01" : null }));
  }
  return out;
}

export const file = (r: Partial<Record<SheetKind, Cells[]>>): Promise<Buffer> => workbook((Object.keys(r) as SheetKind[]).map((kind): Page => {
  const s = sheetOf(kind);
  return { name: s.name, raw: true, widths: s.columns.map((c) => Math.max(12, c.label.length * 2 + 2)), sticky: 2, lines: [{ cells: s.columns.map((c) => c.field), style: "head" }, { cells: s.columns.map((c) => c.label), style: "note" }, ...r[kind]!.map((cells) => ({ cells }))] };
}));

/** What the ledger does not say: the law, equity at historical rates, the elections. */
export async function beside(db: Database, b: Book): Promise<void> {
  for (const [country, text] of Object.entries(b.law)) {
    const on = text.split(" ");
    await db.query("update jurisdiction_rules set iir = $3, qiir = $4, qutpr = $5, qdmtt = $6 where fiscal_year = $1 and jurisdiction = $2", [b.year, country, on.includes("iir"), on.includes("qiir"), on.includes("qutpr"), on.includes("qdmtt")]);
  }
  for (const c of b.companies) for (const [account, code] of [["capital", "3010"], ["re", "3020"]]) {
    if (c.currency !== b.currency) await db.query(`insert into historical_equity (fiscal_year, entity_id, account_code, amount) select $1, id, $3, $4 from entities where code = $2`,
      [b.year, c.code, code, c.opening.filter((l) => l[0] === account).reduce((s, l) => s + l[1], 0) * b.rates[c.currency][0]]);
  }
  await saveYearInputs(db, b.year, { eurRate: 1500, upeTaxRate: .24 });
  for (const [election, jurisdiction] of b.elections) await elect(db, { election, jurisdiction, entityId: null, electionYear: b.year }, b.year);
}
export async function load(db: Database, b: Book, r: Partial<Record<SheetKind, Cells[]>> = rows(b)) {
  const done = await startFromErp(db, "realistic.xlsx", await file(r), { name: "모의그룹", currency: b.currency, year: b.year });
  await beside(db, b);
  return done;
}

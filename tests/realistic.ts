/** The made-up multinational of tests/fixtures/realistic.py in the form of the input sheets. Only this file knows the columns and codes. */
import { readFileSync } from "node:fs";
import type { Book, Cell } from "../src/lib/erp/read.ts";
import { sheetOf, type SheetKind } from "../src/lib/erp/spec.ts";

type Name = string | null;
export type Line = [account: string, amount: number, tag: Name, base: number | null, rate: number | null, partner: Name];
export type Doc = [date: string, text: string, lines: Line[]];
export interface Company { code: string; name: string; country: string; currency: string; chart: string; controller: Name; holder: Name; share: number; kind: string; employees: number; capital: number; opening: [string, number, Name][]; docs: Doc[] }
export interface Figures { fanil: number; income: number; covered: number; deferred: number; moved: number; payroll: number; tangible: number; sbie: number; items: Record<string, number> }
export interface Fixture {
  year: number; currency: string; rates: Record<string, [number, number]>; law: Record<string, string>; elections: [string, string][]; accounts: Record<string, [string, string]>; companies: Company[];
  expected: {
    companies: Record<string, Figures>; groups: { country: string; members: string[]; income: number; tax: number; sbie: number; gross: number }[];
    tests: Record<string, { revenue: number; profit: number; tax: number; passes: boolean }>; qdmtt: Record<string, number>; iir: Record<string, number>; utpr: Record<string, number>;
    consolidated: { revenue: number; profit: number; ownersProfit: number; equity: number };
  };
}
export const readFixture = (): Fixture => JSON.parse(readFileSync(new URL("./fixtures/realistic.json", import.meta.url), "utf8"));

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
export function accountNumber(b: Fixture, chart: string, account: string): string {
  const names = Object.keys(b.accounts), n = names.length, i = names.indexOf(account);
  if (i < 0) throw new Error(account);
  return chart === "K" ? String(10_000_000 + i * 1000) : chart === "G" ? String(100_000 + ((i * 7) % n) * 10) : String(4000 + ((i * 11 + 5) % n));
}

/** Rows by the names of their columns, as the engine takes them. */
export function sheet(kind: SheetKind, list: Record<string, Cell | undefined>[]) {
  const known = sheetOf(kind).columns.map((c) => c.key);
  return list.map((o, i) => {
    const odd = Object.keys(o).filter((k) => !known.includes(k));
    if (odd.length) throw new Error(`${kind}: ${odd}`);
    return { row: i + 3, cells: Object.fromEntries(known.map((k) => [k, o[k] ?? null])) };
  });
}
export function toBook(b: Fixture): Book {
  const companies: Record<string, Cell>[] = [], holdings: Record<string, Cell>[] = [], balances: Record<string, Cell>[] = [], check: Record<string, Cell>[] = [], accounts: Record<string, Cell>[] = [];
  for (const c of b.companies) {
    const equity = c.kind.includes("EQUITY"), kind = [c.kind.replace("EQUITY", "").trim(), c.code === "B" && "PE"].filter(Boolean).join(" ");
    companies.push({ company: c.code, partner: c.code, name: c.name, country: c.country, currency: c.currency, chart: c.chart, controller: c.controller, method: equity ? "EQUITY" : null, kind, employees: c.employees, tin: `T-${c.code}`, excludedType: kind.includes("EXCLUDED") ? "GIR1003" : null });
    if (c.holder) holdings.push({ holder: c.holder, company: c.code, ratio: c.share * 100 });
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
      balances.push({ company: c.code, year: b.year, account: accountNumber(b, c.chart, account), partner, code: tag && tag.split("+").map((t) => TAGS[t]).join(" "), opening, closing, base, rate: rate ? Number(rate) : null, name: b.accounts[account][0] });
    }
    for (const [account, closing] of whole) check.push({ company: c.code, year: b.year, account: accountNumber(b, c.chart, account), closing, name: b.accounts[account][0] });
  }
  for (const chart of new Set(b.companies.map((c) => c.chart))) for (const [account, [name, target]] of Object.entries(b.accounts)) {
    accounts.push({ chart, account: accountNumber(b, chart, account), name, target, code: account === "ppe_reval" ? "A01" : null });
  }
  return {
    settings: sheet("settings", Object.entries({ group_name: "Mock Group", year: b.year, currency: b.currency, eur_rate: 1500, upe_tax_rate: 24, accounting_standard: "K-IFRS", doc_type_indic: "OECD11" }).map(([field, value]) => ({ field, value }))),
    companies: sheet("companies", companies), holdings: sheet("holdings", holdings), balances: sheet("balances", balances), check: sheet("check", check), accounts: sheet("accounts", accounts),
    rates: sheet("rates", Object.entries(b.rates).map(([currency, [average, closing]]) => ({ year: b.year, currency, average, closing }))),
    countries: sheet("countries", [...new Set(b.companies.map((c) => c.country))].map((country) => {
      const on = (b.law[country] ?? "").split(" ");
      return { country, iir: on.includes("iir") ? "yes" : "no", qiir: on.includes("qiir") ? "yes" : "no", qutpr: on.includes("qutpr") ? "yes" : "no", qdmtt: on.includes("qdmtt") ? "yes" : "no" };
    })),
    elections: sheet("elections", b.elections.map(([election, country]) => ({ election, country, from: b.year }))),
  };
}

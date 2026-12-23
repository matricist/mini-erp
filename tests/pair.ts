/** A parent in Korea and a branch-like subsidiary in Viet Nam with eight accounts, for tests that look at one thing at a time. */
import type { Book, Cell } from "../src/lib/erp/read.ts";
import type { SheetKind } from "../src/lib/erp/spec.ts";
import { sheet } from "./realistic.ts";

export { sheet };
export type Rows = Record<string, Cell>[];
type Amount = [account: string, amount: number, tags?: string, base?: number, partner?: string, rate?: number];
/** Rows of a company for the year, balanced by cash. */
export const year = (rows: Amount[], company = "1000"): Rows => [...rows.map(([account, amount, tags, base, partner, rate]) => ({ company, year: 2025, account, partner: partner ?? null, code: tags || null, closing: amount, base: base ?? null, rate: rate ?? null })),
  { company, year: 2025, account: "11", closing: -rows.reduce((s, x) => s + x[1], 0) }];
export const settings = (o: Record<string, Cell>) => sheet("settings", Object.entries(o).map(([field, value]) => ({ field, value })));
export const pair = (balances: Rows): Book => ({
  settings: settings({ group_name: "Pair", year: 2025, currency: "KRW", accounting_standard: "K-IFRS", eur_rate: 1500 }),
  companies: sheet("companies", [{ company: "1000", name: "Parent", country: "KR", currency: "KRW", kind: "UPE" }, { company: "3000", name: "Branch", country: "VN", currency: "KRW", controller: "1000" }]),
  holdings: sheet("holdings", [{ holder: "1000", company: "3000", ratio: 100 }]),
  countries: sheet("countries", [{ country: "KR", iir: "yes" }, { country: "VN" }]),
  accounts: sheet("accounts", [["11", "1010"], ["30", "3010"], ["41", "4010"], ["42", "4050"], ["61", "5110"], ["65", "5130"], ["91", "5910"], ["92", "5920"]].map(([account, target]) => ({ account, target }))),
  balances: sheet("balances", balances),
});
/** A copy with cells of some rows changed. */
export const change = (b: Book, kind: SheetKind, which: (c: Record<string, Cell>) => boolean, cells: Record<string, Cell>): Book => ({ ...b, [kind]: b[kind]!.map((r) => (which(r.cells) ? { ...r, cells: { ...r.cells, ...cells } } : r)) });
export const add = (b: Book, kind: SheetKind, ...rows: Rows): Book => ({ ...b, [kind]: [...(b[kind] ?? []), ...sheet(kind, rows)] });
export const without = (b: Book, kind: SheetKind, which: (c: Record<string, Cell>) => boolean): Book => ({ ...b, [kind]: b[kind]!.filter((r) => !which(r.cells)) });
export const set = (b: Book, o: Record<string, Cell>): Book => ({ ...b, settings: [...b.settings!.filter((r) => !(String(r.cells.field) in o)), ...settings(o)] });

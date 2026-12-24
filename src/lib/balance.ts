/** The separate trial balance of one company, account by account, from the rows of the tagged one. For reading only: the calculation takes the rows themselves. */
import { type Account, accountOf, type Category } from "./accounts.ts";
import { codesOf } from "./erp/codes.ts";
import { connectionOf, tagOf } from "./erp/connection.ts";
import { type Book, type Cell, toKey, toNumber } from "./erp/read.ts";

export interface Figures { opening: number; movement: number; closing: number }
/** One row of the input. */
export interface Part extends Figures { row: number; tags: string[]; partner: string | null }
export interface BalanceAccount extends Figures { account: string; name: string; target: Account | null; parts: Part[] }
export interface Balance {
  /** In the order of the statements. null: accounts nobody has mapped. */
  sections: { category: Category | null; accounts: BalanceAccount[]; sum: Figures }[];
  debit: Figures;
  /** Negative. */
  credit: Figures;
}

const ORDER: (Category | null)[] = ["asset", "liability", "equity", "revenue", "expense", null];
const text = (x: Cell | undefined) => String(x ?? "").trim();
const cents = (x: number) => Math.round(x * 100) / 100 || 0;
const total = (xs: Figures[]): Figures => { const of = (k: keyof Figures) => cents(xs.reduce((s, x) => s + x[k], 0)); return { opening: of("opening"), movement: of("movement"), closing: of("closing") }; };

/** null: the input has no trial balance of the company. */
export function trialBalance(book: Book, company: string): Balance | null {
  const key = toKey(company), rows = (book.balances ?? []).filter((r) => toKey(r.cells.company) === key);
  if (!rows.length) return null;
  const preset = text(book.settings?.find((r) => text(r.cells.field) === "names_preset")?.cells.value) || null, { connection } = connectionOf(book.names, preset);
  const companies = book.companies ?? [], chart = text(companies.find((r) => toKey(r.cells.company) === key)?.cells.chart).toUpperCase();
  const mapped = new Map((book.accounts ?? []).filter((r) => text(r.cells.chart).toUpperCase() === chart).map((r) => [toKey(r.cells.account), r.cells]));
  const nameOf = (partner: string) => text(companies.find((r) => toKey(r.cells.partner) === partner || toKey(r.cells.company) === partner)?.cells.name) || partner;

  const accounts = new Map<string, BalanceAccount>();
  for (const { row, cells } of rows) {
    const k = toKey(cells.account), map = mapped.get(k), opening = cents(toNumber(cells.opening ?? null) ?? 0), closing = cents(toNumber(cells.closing ?? null) ?? 0), partner = toKey(cells.partner);
    const a = accounts.get(k) ?? { account: text(cells.account), name: "", target: accountOf(toKey(map?.target)) ?? null, parts: [], opening: 0, movement: 0, closing: 0 };
    a.name ||= text(cells.name) || text(map?.name) || a.target?.name || "";
    // The tag of the account counts where the row has none of its own.
    a.parts.push({ row, tags: codesOf(tagOf(text(cells.code) || text(map?.code) || null, connection)), partner: partner ? nameOf(partner) : null, opening, closing, movement: cents(closing - opening) });
    accounts.set(k, Object.assign(a, total(a.parts)));
  }
  const all = [...accounts.values()].sort((a, b) => a.account.localeCompare(b.account, "en", { numeric: true })), parts = all.flatMap((a) => a.parts);
  const side = (sign: number) => { const of = (k: keyof Figures) => cents(parts.reduce((s, p) => s + (p[k] * sign > 0 ? p[k] : 0), 0)); return { opening: of("opening"), movement: of("movement"), closing: of("closing") }; };
  return {
    sections: ORDER.map((category) => ({ category, accounts: all.filter((a) => (a.target?.category ?? null) === category) })).filter((s) => s.accounts.length).map((s) => ({ ...s, sum: total(s.accounts) })),
    debit: side(1), credit: side(-1),
  };
}

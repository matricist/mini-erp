/** The separate financial statements of one company, in its own currency: investments stay at cost. */
import type { Account } from "./consolidation/engine.ts";

export interface StatementRow { code: string; name: string; opening: number; closing: number }

export function separateStatements(accounts: Account[], lines: { account: string; amount: number; opening: boolean }[]) {
  const rows = (test: (a: Account) => boolean, sign: number): StatementRow[] => accounts.filter(test).map((a) => {
    const of = (l: { account: string }) => l.account === a.code;
    const sum = (all: typeof lines) => sign * all.reduce((s, l) => s + l.amount, 0);
    return { code: a.code, name: a.name, opening: sum(lines.filter((l) => of(l) && l.opening)), closing: sum(lines.filter(of)) };
  }).filter((r) => Math.abs(r.opening) >= 0.005 || Math.abs(r.closing) >= 0.005);
  const total = (all: StatementRow[], k: "opening" | "closing" = "closing") => all.reduce((s, r) => s + r[k], 0);

  const assets = rows((a) => a.category === "asset", 1), liabilities = rows((a) => a.category === "liability", -1);
  const revenue = rows((a) => a.category === "revenue", -1), expenses = rows((a) => a.category === "expense", 1);
  const profit = total(revenue) - total(expenses);
  // Profit and dividends of the year close into retained earnings.
  const isRetained = (a: Account) => a.role === "retained_earnings" || a.role === "dividends_declared";
  const retained = rows(isRetained, -1), dividends = rows((a) => a.role === "dividends_declared", 1);
  const code = accounts.find((a) => a.role === "retained_earnings")!;
  const equity: StatementRow[] = [
    ...rows((a) => a.category === "equity" && !isRetained(a), -1),
    { code: code.code, name: code.name, opening: total(retained, "opening"), closing: total(retained) + profit },
  ];
  const oci = rows((a) => a.role === "oci", -1).reduce((s, r) => s + r.closing - r.opening, 0);
  return { assets, liabilities, equity, revenue, expenses, profit, oci, dividends: total(dividends), total };
}

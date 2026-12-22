import { expect, it } from "vitest";
import { ACCOUNTS } from "../src/db/accounts.ts";
import { separateStatements } from "../src/lib/statements.ts";

it("closes profit, dividends and other comprehensive income into equity", () => {
  const of = (role: string, amount: number, opening = false) => ({ account: ACCOUNTS.find((a) => a.role === role)!.code, amount, opening });
  const s = separateStatements(ACCOUNTS, [
    of("cash", 1000, true), of("capital", -700, true), of("retained_earnings", -300, true),
    of("cash", 500), of("sales", -500), of("payroll", 200), of("cash", -200), of("dividends_declared", 50), of("cash", -50), of("tangible", 40), of("oci", -40),
  ]);
  expect([s.profit, s.oci, s.dividends]).toEqual([300, 40, 50]);
  expect(s.equity.find((r) => r.code === "3020")).toMatchObject({ opening: 300, closing: 550 });
  expect(s.total(s.assets)).toBe(s.total(s.liabilities) + s.total(s.equity));
  expect(s.total(s.assets, "opening")).toBe(s.total(s.equity, "opening"));
});

/** The accounts of the engine. A company maps its own accounts to these, because the role decides how an amount is read. */
export type Role =
  | "cash" | "receivable" | "inventory" | "tangible" | "investment" | "goodwill" | "dta" | "payable" | "tax_payable" | "p2_payable" | "borrowings"
  | "capital" | "retained_earnings" | "dividends_declared" | "oci" | "other_equity"
  | "sales" | "dividend_income" | "equity_income" | "cogs" | "payroll" | "depreciation" | "expense" | "other_income" | "interest" | "investment_gain" | "asset_gain" | "fx_gain"
  | "current_tax" | "deferred_tax" | "p2_tax";
export type Category = "asset" | "liability" | "equity" | "revenue" | "expense";
export interface Account { code: string; name: string; category: Category; role: Role }
export const CATEGORIES: Record<Category, string> = { asset: "Asset", liability: "Liability", equity: "Equity", revenue: "Income", expense: "Expense" };

const rows: [string, string, Category, Role][] = [
  ["1010", "Cash and cash equivalents", "asset", "cash"],
  ["1100", "Trade and other receivables", "asset", "receivable"],
  ["1200", "Inventories", "asset", "inventory"],
  ["1300", "Investments in shares", "asset", "investment"],
  ["1400", "Tangible assets", "asset", "tangible"],
  ["1500", "Goodwill", "asset", "goodwill"],
  ["1600", "Deferred tax assets (net)", "asset", "dta"],
  ["2010", "Trade and other payables", "liability", "payable"],
  ["2100", "Borrowings", "liability", "borrowings"],
  ["2200", "Current tax payable", "liability", "tax_payable"],
  ["2210", "Pillar Two tax payable", "liability", "p2_payable"],
  ["3010", "Share capital", "equity", "capital"],
  ["3020", "Retained earnings", "equity", "retained_earnings"],
  ["3030", "Dividends declared", "equity", "dividends_declared"],
  ["3050", "Accumulated other comprehensive income", "equity", "oci"],
  ["3060", "Share-based payment reserve", "equity", "other_equity"],
  ["4010", "Sales", "revenue", "sales"],
  ["4020", "Dividend income", "revenue", "dividend_income"],
  ["4030", "Share of profit under the equity method", "revenue", "equity_income"],
  ["4040", "Other income", "revenue", "other_income"],
  ["4050", "Gains and losses on financial assets", "revenue", "investment_gain"],
  ["4060", "Gains and losses on other assets", "revenue", "asset_gain"],
  ["4070", "Foreign exchange gains and losses", "revenue", "fx_gain"],
  ["5010", "Cost of sales", "expense", "cogs"],
  ["5110", "Payroll", "expense", "payroll"],
  ["5120", "Depreciation", "expense", "depreciation"],
  ["5130", "Other expenses", "expense", "expense"],
  ["5210", "Interest expense", "expense", "interest"],
  ["5910", "Current tax expense", "expense", "current_tax"],
  ["5920", "Deferred tax expense", "expense", "deferred_tax"],
  ["5930", "Pillar Two tax expense", "expense", "p2_tax"],
];
export const ACCOUNTS: Account[] = rows.map(([code, name, category, role]) => ({ code, name, category, role }));
export const accountOf = (code: string | null | undefined) => ACCOUNTS.find((a) => a.code === code);

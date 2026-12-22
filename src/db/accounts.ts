import type { Account } from "../lib/consolidation/engine.ts";

type Row = [string, string, Account["category"], Account["role"], Account["translation"]?];
const rows: Row[] = [
  ["1010", "현금및현금성자산", "asset", "cash"],
  ["1100", "매출채권및기타채권", "asset", "receivable"],
  ["1200", "재고자산", "asset", "inventory"],
  ["1300", "종속·관계기업투자", "asset", "investment"],
  ["1400", "유형자산", "asset", "tangible"],
  ["1500", "영업권", "asset", "goodwill"],
  ["1600", "이연법인세자산", "asset", "dta"],
  ["2010", "매입채무및기타채무", "liability", "payable"],
  ["2100", "차입금", "liability", "borrowings"],
  ["2200", "당기법인세부채", "liability", "tax_payable"],
  ["2210", "필라2 법인세부채", "liability", "p2_payable"],
  ["3010", "자본금", "equity", "capital", "historical"],
  ["3020", "이익잉여금", "equity", "retained_earnings", "historical"],
  ["3030", "배당금 지급", "equity", "dividends_declared", "average"],
  ["3040", "해외사업환산차이", "equity", "cta", "historical"],
  ["3050", "기타포괄손익누계액", "equity", "oci", "average"],
  ["3060", "주식기준보상 자본", "equity", "other_equity", "average"],
  ["3090", "비지배지분", "equity", "nci", "historical"],
  ["4010", "매출", "revenue", "sales"],
  ["4020", "배당금수익", "revenue", "dividend_income"],
  ["4030", "지분법이익", "revenue", "equity_income"],
  ["4040", "기타수익", "revenue", "other_income"],
  ["4050", "금융자산손익", "revenue", "investment_gain"],
  ["4060", "자산평가·처분손익", "revenue", "asset_gain"],
  ["4070", "외환손익", "revenue", "fx_gain"],
  ["5010", "매출원가", "expense", "cogs"],
  ["5110", "급여", "expense", "payroll"],
  ["5120", "감가상각비", "expense", "depreciation"],
  ["5130", "기타판매비와관리비", "expense", "expense"],
  ["5210", "이자비용", "expense", "interest"],
  ["5910", "당기법인세비용", "expense", "current_tax"],
  ["5920", "이연법인세비용", "expense", "deferred_tax"],
  ["5930", "필라2 법인세비용", "expense", "p2_tax"],
];

export const ACCOUNTS: Account[] = rows.map(([code, name, category, role, translation]) => ({
  code, name, category, role,
  translation: translation ?? (category === "revenue" || category === "expense" ? "average" : "closing"),
}));

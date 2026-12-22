/**
 * Business events: what a module records, and the rules that turn it into a journal entry.
 *
 * A rule asks for two kinds of information.
 *   posting:  without it the entry itself is undecided, so the event waits in accounting as "판단 필요".
 *   pillar2:  the entry can be posted, but how it enters the Pillar Two calculation is open.
 */
import type { Role } from "../consolidation/engine.ts";

export type P2Tag =
  | "excluded_dividend" | "included_dividend" | "covered_tax" | "not_covered_tax" | "tax_to_payer"
  | "eligible_payroll" | "not_eligible_payroll" | "disallowed";

export const P2_TAGS: Record<P2Tag, string> = {
  excluded_dividend: "제외배당 (글로벌최저한세소득에서 차감)",
  included_dividend: "포함배당 (단기 포트폴리오)",
  covered_tax: "대상조세",
  not_covered_tax: "대상조세 아님",
  tax_to_payer: "배당 지급회사의 대상조세로 배분",
  eligible_payroll: "실질기반제외 인건비",
  not_eligible_payroll: "실질기반제외 대상 아닌 인건비",
  disallowed: "소득에 다시 더하는 비용",
};

export type Values = Record<string, string | number | null | undefined>;

export interface Field {
  key: string;
  label: string;
  kind: "money" | "percent" | "select" | "company";
  /** entry: needed to record the event at all. optional: never asked for. */
  need: "entry" | "optional" | "posting" | "pillar2";
  options?: [value: string, label: string][];
  /** Asked in accounting where the answer is missing. */
  question?: string;
  why?: string;
  when?: (v: Values, ctx: Context) => boolean;
}

export interface Line {
  role: Role;
  /** Debit positive, in the currency of the company. */
  amount: number;
  partnerId?: number | null;
  p2Tag?: P2Tag;
  p2Amount?: number;
}

export interface Context {
  isGroupCompany: (id: number) => boolean;
}

export interface EventType {
  key: string;
  module: ModuleKey;
  name: string;
  fields: Field[];
  build: (v: Values, ctx: Context) => { lines: Line[]; reasons: string[] };
}

export type ModuleKey = "investment" | "sales" | "purchase" | "asset" | "hr" | "tax";
export const MODULES: Record<ModuleKey, { name: string; sap: string }> = {
  investment: { name: "투자", sap: "TRM" },
  sales: { name: "판매", sap: "SD" },
  purchase: { name: "구매", sap: "MM" },
  asset: { name: "고정자산", sap: "FI-AA" },
  hr: { name: "인사·급여", sap: "HCM" },
  tax: { name: "세무", sap: "FI-GL" },
};

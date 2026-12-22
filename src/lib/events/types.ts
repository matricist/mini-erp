/**
 * Business events: what a module records, and the rules that turn it into a journal entry.
 *
 * A rule asks for two kinds of information.
 *   posting:  without it the entry itself is undecided, so the event waits in accounting as "판단 필요".
 *   pillar2:  the entry can be posted, but how it enters the Pillar Two calculation is open.
 */
import type { Role } from "../consolidation/engine.ts";
import type { ElectionKey } from "../pillar2/elections.ts";
import type { ItemCode } from "../pillar2/items.ts";

export type P2Tag =
  | "excluded_dividend" | "included_dividend" | "covered_tax" | "not_covered_tax" | "tax_to_payer"
  | "eligible_payroll" | "not_eligible_payroll" | "not_eligible_tangible" | "disallowed" | "by_holding";

export const P2_TAGS: Record<P2Tag, string> = {
  excluded_dividend: "제외배당 (글로벌최저한세소득에서 차감)",
  included_dividend: "포함배당 (단기 포트폴리오)",
  covered_tax: "대상조세",
  not_covered_tax: "대상조세 아님",
  tax_to_payer: "배당 지급회사의 대상조세로 배분",
  eligible_payroll: "실질기반제외 인건비",
  not_eligible_payroll: "실질기반제외 대상 아닌 인건비",
  not_eligible_tangible: "실질기반제외에 넣지 않는 재평가 금액",
  by_holding: "지분율과 보유기간으로 그룹에서 판정",
  disallowed: "소득에 다시 더하는 비용",
};

export type Values = Record<string, string | number | null | undefined>;

export interface Field {
  key: string;
  label: string;
  kind: "money" | "number" | "percent" | "select" | "company" | "security" | "counterparty" | "payee";
  /** derived: worked out from the records, never typed. entry: needed to record the event at all. optional: never asked for. */
  need: "derived" | "entry" | "optional" | "posting" | "pillar2";
  /** The amount may be negative. */
  signed?: boolean;
  options?: [value: string, label: string][];
  /** Asked in accounting where the answer is missing. */
  question?: string;
  why?: string;
  when?: (v: Values, ctx: Context) => boolean;
  /** In a company outside any group: false where only Pillar Two uses the field, or the options that matter to the books. */
  books?: false | [value: string, label: string][];
}

export interface Line {
  role: Role;
  /** Debit positive, in the currency of the company. */
  amount: number;
  partnerId?: number | null;
  p2Tag?: P2Tag;
  p2Amount?: number;
}

/** An adjustment that differs from the amount of a line, or has no line at all. Positive raises GloBE Income or Covered Taxes. */
export interface Adjustment {
  item: ItemCode;
  /** In the currency of the company that recorded the event. */
  amount: number;
  /** The company it belongs to, where it is not the one that recorded the event. */
  entityId?: number;
  /** Counts only where this election is in force. */
  election?: ElectionKey;
  /** Set while an answer is missing: how the amount is treated meanwhile. */
  assumed?: string;
}

export interface Context {
  isGroupCompany: (id: number) => boolean;
}

export interface EventType {
  key: string;
  module: ModuleKey;
  name: string;
  fields: Field[];
  /** Changes only the Pillar Two calculation and never makes an entry. */
  offLedger?: boolean;
  /** Moves a holding of shares outside the group, and what it does to it. */
  shares?: (v: Values) => "acquire" | "dispose" | "value" | "return" | null;
  build: (v: Values, ctx: Context) => { lines: Line[]; reasons: string[]; adjustments?: Adjustment[] };
}

export type ModuleKey = "investment" | "sales" | "purchase" | "asset" | "hr" | "vat" | "withholding" | "income" | "tax" | "closing";
export type LegalForm = "corporation" | "individual";
export const AREAS = ["업무", "세무", "결산"] as const;
export interface Module {
  name: string;
  area: (typeof AREAS)[number];
  note: string;
  sap: string;
  /** Its own screen under the company, for a module that is more than a form of events. */
  path?: string;
  /** Offered only to this legal form. */
  only?: LegalForm;
  /** Ticked when a single company opens its books. */
  starter: boolean;
}
/** Every module. A new one needs a line here and its event types in rules.ts, or a screen of its own named by `path`. */
export const MODULES: Record<ModuleKey, Module> = {
  sales: { name: "판매", area: "업무", note: "제품 매출과 매출원가", sap: "SD", starter: true },
  purchase: { name: "구매", area: "업무", note: "재고, 용역, 비품 구입", sap: "MM", starter: true },
  asset: { name: "고정자산", area: "업무", note: "설비 지출, 감가상각, 처분, 재평가", sap: "FI-AA", starter: true },
  hr: { name: "인사·급여", area: "업무", note: "급여, 퇴직연금, 주식기준보상", sap: "HCM", starter: true },
  investment: { name: "투자", area: "업무", note: "배당, 이자, 주식 취득과 처분", sap: "TRM", starter: false },
  vat: { name: "부가가치세", area: "세무", note: "매출·매입 증빙, 공제 구분, 신고 금액", sap: "FI-GL", path: "vat", only: "individual", starter: true },
  withholding: { name: "원천세", area: "세무", note: "급여, 일용직, 프리랜서 지급과 원천징수 신고 금액", sap: "HCM", path: "withholding", only: "individual", starter: true },
  income: { name: "종합소득세", area: "세무", note: "세무조정, 소득공제, 세액공제, 신고 금액", sap: "FI-GL", path: "income-tax", only: "individual", starter: true },
  tax: { name: "세금", only: "corporation", area: "세무", note: "법인세와 벌과금, 납부와 환급, 이연법인세", sap: "FI-GL", starter: true },
  closing: { name: "결산 조정", area: "결산", note: "외환손익, 전기오류, 채무면제", sap: "FI-GL", starter: true },
};
export const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[];
export const modulesFor = (form: LegalForm) => MODULE_KEYS.filter((k) => (MODULES[k].only ?? form) === form);
/** Ticked for a new sole proprietor: sales and purchases go through the value added tax module instead. */
export const INDIVIDUAL_STARTER: ReadonlySet<ModuleKey> = new Set(["vat", "withholding", "income", "asset", "closing"]);

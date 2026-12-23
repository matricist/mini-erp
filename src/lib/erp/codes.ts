/**
 * The tag an amount of the trial balance carries: what it is for Pillar Two, and what that does to the calculation. A tag
 * is defined by its meaning, not by an ERP. docs/interface.md, the template and the screens are all written from this table.
 * Where an amount carries several, overlaps.ts says which of them count.
 */
import type { Role } from "../consolidation/engine.ts";
import type { P2Tag } from "../events/types.ts";
import type { ElectionKey } from "../pillar2/elections.ts";
import type { ItemCode } from "../pillar2/items.ts";
import { MINIMUM_RATE } from "../pillar2/topup.ts";
import { type Resolution, resolve } from "./overlaps.ts";

/** partner: it belongs to the company at the other end of the line. */
export interface LineAdjustment { item: ItemCode; amount: number; election?: ElectionKey; assumed?: string; partner?: boolean }

export interface P2Code {
  code: string;
  name: string;
  article: string;
  /** Kinds of account a line may be on. */
  roles: Role[];
  /** What a line with the tag is. */
  meaning: string;
  tag?: P2Tag;
  /** The trading partner must be a company of the group. */
  partner?: boolean;
  /** What the tag amount holds, and whether the line is incomplete without it. */
  base?: { what: string; required: boolean; /** Must point the same way as the line: another reading of the same amount. */ sameSign?: boolean };
  /** What the tag rate holds. */
  rate?: { what: string; required: boolean };
  /** a: the amount of the line, debit positive. b: the tag amount, signed the same way; null where there is none. */
  adjust?: (a: number, b: number | null, rate: number | null) => LineAdjustment[];
  /** The items of the information return it feeds. */
  items: ItemCode[];
}

const PROFIT: Role[] = ["sales", "cogs", "expense", "interest", "depreciation", "other_income", "investment_gain", "asset_gain", "fx_gain", "equity_income"];
const cents = (x: number) => Math.round(x * 100) / 100;
/** Deferred tax at 15% where it was recorded above that rate (Article 4.4.1), for a loss also where below (4.4.3). */
const recast = (a: number, rate: number, loss = false) => cents(rate > MINIMUM_RATE * 100 || loss ? (a * MINIMUM_RATE * 100) / rate : a);
const outOfDeferred = (code: string, item: ItemCode, article: string, name: string, meaning: string): P2Code => ({
  code, name, article, meaning, roles: ["deferred_tax"], tag: "covered_tax", items: [item], adjust: (a) => [{ item, amount: -a }],
});

/** Covered Taxes in the books of one company that count for another (Articles 4.3.2 and 4.3.4). */
const allocated = (code: string, tag: P2Tag, article: string, name: string, meaning: string): P2Code => ({
  code, name, article, meaning, tag, roles: ["current_tax"], partner: true, items: ["GIR2001"], base: { what: "줄의 일부만 옮기면 그 금액", required: false },
});

/** What N00 records on an account where a line without a tag would wait, or be read another way. */
const UNCHANGED: Partial<Record<Role, P2Tag>> = { dividend_income: "included_dividend", current_tax: "covered_tax", payroll: "not_eligible_payroll" };

/** Besides N00, a tag exists only where it changes an input of the calculation. */
export const P2_CODES: P2Code[] = [
  { code: "N00", name: "조정 없음", article: "–", items: [], roles: [...PROFIT, "dividend_income", "payroll", "current_tax", "oci", "other_equity", "retained_earnings", "dividends_declared"],
    meaning: "검토했고 회계 금액 그대로 두는 금액. 배당이면 소득에 남고, 당기법인세면 이 회사의 대상조세이고, 급여면 적격 인건비에 넣지 않습니다" },

  { code: "I02", name: "제외배당", article: "3.2.1(b)", items: ["GIR2002"], roles: ["dividend_income"], tag: "excluded_dividend",
    meaning: "제외배당. 그룹사 배당은 태그가 없어도 제외배당으로 계산합니다",
    base: { what: "배당 중 일부만 제외배당이면 그 금액", required: false }, adjust: (_, b) => (b === null ? [] : [{ item: "GIR2002", amount: b }]) },
  { code: "I03", name: "제외지분손익", article: "3.2.1(c)", items: ["GIR2003"], roles: ["investment_gain", "asset_gain", "other_income", "expense"], meaning: "제외지분손익에 들어가는 지분의 평가손익과 처분손익",
    adjust: (a) => [{ item: "GIR2003", amount: a }] },
  { code: "I04", name: "재평가손익", article: "3.2.1(d)", items: ["GIR2004"], roles: ["oci"], meaning: "기타포괄손익으로 인식한 유형자산 재평가손익", adjust: (a) => [{ item: "GIR2004", amount: -a }] },
  { code: "I05", name: "조직재편 처분손익", article: "3.2.1(e), 6.3", items: ["GIR2005"], roles: ["asset_gain", "investment_gain", "other_income", "expense"], meaning: "적격 조직재편에서 생겨 소득에서 빼는 자산·부채의 처분손익",
    base: { what: "소득에 남기는 부분(비적격 손익)이 있으면 그 금액", required: false }, adjust: (a, b) => [{ item: "GIR2005", amount: a - (b ?? 0) }] },
  { code: "I06", name: "비대칭 외환손익", article: "3.2.1(f)", items: ["GIR2006"], roles: ["fx_gain", "other_income", "expense"], meaning: "회계 기능통화와 세무상 기능통화가 달라서 맞추는 외환손익",
    base: { what: "세무상 기능통화로 잰 외환손익. 없으면 0", required: true }, adjust: (a, b) => [{ item: "GIR2006", amount: a - b! }] },
  { code: "I07", name: "정책적 부인비용", article: "3.2.1(g)", items: ["GIR2007"], roles: ["expense", "cogs"], tag: "disallowed", meaning: "불법 지급, 벌금과 과태료 중 정책적 부인비용" },
  { code: "I08", name: "전기오류 수정", article: "3.2.1(h)", items: ["GIR2008"], roles: ["retained_earnings"], meaning: "필라2 적용 연도의 손익을 기초 이익잉여금으로 고친 전기오류", adjust: (a) => [{ item: "GIR2008", amount: -a }] },
  { code: "I09", name: "회계정책 변경", article: "3.2.1(h)", items: ["GIR2009"], roles: ["retained_earnings"], meaning: "정책 변경의 누적효과 중 필라2 적용 연도의 손익", adjust: (a) => [{ item: "GIR2009", amount: -a }] },
  { code: "I10", name: "발생연금비용", article: "3.2.1(i)", items: ["GIR2010"], roles: ["payroll", "expense"], meaning: "사외 연금기금에 대한 퇴직급여 비용. 급여 계정이면 W01이나 N00을 함께 붙여 적격 인건비인지 알립니다",
    base: { what: "이 비용에 대해 올해 낸 기여금. 줄과 같은 부호", required: true, sameSign: true }, adjust: (a, b) => [{ item: "GIR2010", amount: a - b! }] },
  { code: "I11", name: "채무면제이익", article: "3.2.1", items: ["GIR2011"], roles: ["other_income"], meaning: "소득에서 빼기로 선택한 채무면제이익", adjust: (a) => [{ item: "GIR2011", amount: a }] },
  { code: "I12", name: "주식기준보상", article: "3.2.2", items: ["GIR2012"], roles: ["payroll", "expense"], meaning: "주식기준보상 비용. 3.2.2를 선택한 나라에서만 계산에 들어갑니다. 급여 계정이면 W01이나 N00을 함께 붙여 적격 인건비인지 알립니다",
    base: { what: "세무상 손금으로 인정된 금액. 줄과 같은 부호, 없으면 0", required: true, sameSign: true }, adjust: (a, b) => [{ item: "GIR2012", amount: a - b!, election: "3.2.2" }] },
  { code: "I13", name: "정상가격 조정", article: "3.2.3", items: ["GIR2013"], roles: PROFIT, partner: true, meaning: "정상가격으로 고쳐야 하는 그룹내 거래. 상대 회사의 줄에도 붙입니다",
    base: { what: "정상가격으로 계산한 금액. 줄과 같은 부호", required: true, sameSign: true }, adjust: (a, b) => [{ item: "GIR2013", amount: a - b! }] },
  { code: "I15", name: "공정가치·손상 손익", article: "3.2.5", items: ["GIR2015"], roles: ["investment_gain", "asset_gain", "expense", "other_income"], meaning: "공정가치 평가와 손상, 그 자산의 처분손익. 실현주의(3.2.5)를 선택한 나라에서만 계산에 들어갑니다",
    base: { what: "실현주의로 다시 계산한 손익. 평가와 손상은 비워 둡니다", required: false }, adjust: (a, b) => [{ item: "GIR2015", amount: a - (b ?? 0), election: "3.2.5" }] },
  { code: "I17", name: "그룹내 금융약정 비용", article: "3.2.7", items: ["GIR2017"], roles: ["interest", "expense"], partner: true, meaning: "소득에서 뺄 수 없는 그룹내 금융약정의 비용", adjust: (a) => [{ item: "GIR2017", amount: a }] },
  { code: "I19", name: "보험계약자에게 청구한 세금", article: "3.2.9", items: ["GIR2019"], roles: ["sales", "other_income"], meaning: "보험사가 낸 세금을 보험계약자에게 청구해 얻은 수익", adjust: (a) => [{ item: "GIR2019", amount: a }] },
  { code: "I20", name: "규제자본 분배금", article: "3.2.10", items: ["GIR2020"], roles: ["dividends_declared", "retained_earnings"], meaning: "자본에서 뺀 기타기본자본·제한기본자본의 분배금", adjust: (a) => [{ item: "GIR2020", amount: -a }] },
  { code: "P01", name: "고정사업장의 손익", article: "3.4", items: [], roles: [...PROFIT, "payroll"], tag: "pe_income", partner: true, meaning: "본점 장부에 있지만 상대 그룹사로 적은 고정사업장에 속하는 손익. 급여면 W01이나 N00을 함께 붙입니다" },

  { code: "T02", name: "대상조세 아님", article: "4.1.3(a)", items: ["GIR2001", "GIR2405"], roles: ["current_tax"], tag: "not_covered_tax", meaning: "필라2 소득에서 빠지는 소득에 대한 당기법인세" },
  { code: "T03", name: "배당에 대한 세금을 지급회사에 배분", article: "4.3.2(e)", items: ["GIR2001"], roles: ["current_tax"], tag: "tax_to_payer", partner: true, meaning: "배당을 받을 때 낸 세금을 지급한 그룹사의 대상조세로", base: { what: "줄의 일부만 옮기면 그 금액", required: false } },
  { code: "T04", name: "비용으로 처리한 대상조세", article: "4.1.2(a)", items: ["GIR2001", "GIR2401"], roles: ["expense"], meaning: "판매비와관리비로 처리했지만 대상조세인 세금", adjust: (a) => [{ item: "GIR2001", amount: a }, { item: "GIR2401", amount: a }] },
  { code: "T05", name: "불확실한 세무처리 세금", article: "4.1.3(d)", items: ["GIR2001", "GIR2408"], roles: ["current_tax"], tag: "covered_tax", meaning: "불확실한 세무처리 때문에 미리 인식한 당기법인세", adjust: (a) => [{ item: "GIR2408", amount: -a }] },
  { code: "T06", name: "3년 안에 내지 않을 세금", article: "4.1.3(e)", items: ["GIR2001", "GIR2409"], roles: ["current_tax"], tag: "covered_tax", meaning: "회계연도 말부터 3년 안에 내지 않을 당기법인세", adjust: (a) => [{ item: "GIR2409", amount: -a }] },
  { code: "T07", name: "불확실한 세무처리 세금의 납부", article: "4.1.2(c)", items: ["GIR2402"], roles: ["tax_payable"], meaning: "T05로 뺐던 세금의 납부. 미지급법인세 줄에 붙입니다", adjust: (a) => [{ item: "GIR2402", amount: a }] },
  { code: "T08", name: "수익으로 처리한 세금 환급", article: "4.1.3(c)", items: ["GIR2001", "GIR2407"], roles: ["other_income"], meaning: "법인세비용이 아니라 수익으로 처리한 대상조세 환급", adjust: (a) => [{ item: "GIR2001", amount: a }, { item: "GIR2407", amount: a }] },
  { code: "T09", name: "법인세에서 뺀 적격 세액공제", article: "3.2.4, 4.1.2(d)", items: ["GIR2001", "GIR2014", "GIR2403"], roles: ["current_tax"], tag: "covered_tax", meaning: "4년 안에 환급되거나 시장에서 양도할 수 있는 세액공제를 법인세비용에서 뺀 것",
    adjust: (a) => [{ item: "GIR2014", amount: -a }, { item: "GIR2403", amount: -a }] },
  { code: "T10", name: "수익으로 처리한 비적격 세액공제", article: "3.2.4, 4.1.3(b)", items: ["GIR2014", "GIR2406"], roles: ["other_income"], meaning: "그 밖의 세액공제를 수익으로 처리한 것", adjust: (a) => [{ item: "GIR2014", amount: a }, { item: "GIR2406", amount: a }] },
  { code: "T11", name: "적격투과 세제혜택", article: "3.2.1(c)", items: ["GIR2001", "GIR2404"], roles: ["current_tax"], tag: "covered_tax", meaning: "지분투자를 통해 받아 법인세비용을 줄인 적격투과 세제혜택", adjust: (a) => [{ item: "GIR2404", amount: -a }] },
  { code: "T12", name: "신고 후 줄어든 전기 세금", article: "4.6.1", items: ["GIR2001", "GIR2410"], roles: ["current_tax"], tag: "covered_tax", meaning: "올해 비용에 들어 있지만 그 전 연도를 다시 계산해 반영하는 세금 감소액", adjust: (a) => [{ item: "GIR2410", amount: -a }] },
  { code: "T17", name: "기타포괄손익에 인식한 세금", article: "4.1.1(c)", items: ["GIR2417"], roles: ["oci", "other_equity", "retained_earnings"], meaning: "필라2 소득에 들어가는 자본 항목에 대한 당기·이연법인세",
    rate: { what: "이연법인세면 적용한 세율 (%)", required: false }, adjust: (a, _, r) => [{ item: "GIR2417", amount: r === null ? a : recast(a, r) }] },
  allocated("T21", "tax_main_pe", "4.3.2(a)", "고정사업장 소득에 대한 세금", "본점이 낸 세금을 상대 그룹사로 적은 고정사업장의 대상조세로"),
  allocated("T22", "tax_transparent", "4.3.2(b)", "세무상 투과기업 소득에 대한 세금", "투과기업이 낸 세금을 상대 그룹사로 적은 투자자의 대상조세로"),
  allocated("T23", "tax_cfc", "4.3.2(c)", "CFC 과세", "주주가 피지배외국법인 과세로 낸 세금을 그 법인의 대상조세로. 수동소득 한도(4.3.3) 안의 금액만 옮깁니다"),
  allocated("T24", "tax_hybrid", "4.3.2(d)", "혼성기업 소득에 대한 세금", "투자자가 낸 세금을 혼성기업의 대상조세로. 수동소득 한도(4.3.3) 안의 금액만 옮깁니다"),
  allocated("T28", "tax_from_pe", "4.3.4", "본점으로 보내는 고정사업장의 세금", "결손이 본점 소득에서 빠진 고정사업장의 세금을 본점의 대상조세로"),

  { code: "D00", name: "이연법인세", article: "4.4.1", items: ["GIR2001", "GIR2416"], roles: ["deferred_tax"], tag: "covered_tax", meaning: "일시적차이의 발생과 소멸", rate: { what: "적용한 세율 (%). 15%를 넘으면 15%로 다시 계산합니다", required: true } },
  { code: "D10", name: "결손금 이연법인세자산", article: "4.4.3", items: ["GIR2001", "GIR2416"], roles: ["deferred_tax"], tag: "covered_tax", meaning: "글로벌최저한세 결손에서 생긴 이연법인세자산", rate: { what: "적용한 세율 (%). 15%보다 낮아도 15%로 다시 계산합니다", required: true } },
  outOfDeferred("D01", "GIR2501", "4.4.1(a)", "제외소득 관련 이연법인세", "필라2 소득에서 빠지는 항목의 이연법인세"),
  outOfDeferred("D02", "GIR2502", "4.4.1(b)", "부인된 발생액", "불확실한 세무처리와 그룹사 배당 예정분의 이연법인세"),
  outOfDeferred("D03", "GIR2503", "4.4.1(b)", "미청구 발생액", "5년 안에 내지 않을 이연법인세부채 중 청구하지 않기로 선택한 것"),
  outOfDeferred("D04", "GIR2504", "4.4.1(c)", "평가·인식 조정", "이연법인세자산의 실현 가능성을 다시 평가한 금액"),
  outOfDeferred("D05", "GIR2505", "4.4.1(d)", "세율 변경 재측정", "세율이 바뀌어 다시 잰 금액"),
  outOfDeferred("D06", "GIR2506", "4.4.1(e)", "세액공제의 발생과 사용", "이월세액공제의 이연법인세자산"),
  outOfDeferred("D08", "GIR2508", "4.4.2(a)", "부인·미청구 발생액의 납부", "D02나 D03으로 뺐던 금액을 올해 내서 되돌아간 이연법인세"),
  outOfDeferred("D09", "GIR2509", "4.4.2(b)", "환입했던 이연법인세부채의 납부", "4.4.4에 따라 환입했던 부채를 올해 내서 되돌아간 이연법인세"),

  { code: "W01", name: "적격 인건비", article: "5.3.3", items: [], roles: ["payroll"], tag: "eligible_payroll", meaning: "회사 소재지국에서 일한 직원의 급여" },
  { code: "A01", name: "재평가로 늘어난 유형자산", article: "5.3.4", items: [], roles: ["tangible"], tag: "not_eligible_tangible", meaning: "재평가로 늘어난 유형자산" },
];
export const p2Code = (code: string | null | undefined) => P2_CODES.find((c) => c.code === code);
/** The tags of one amount are kept as one text, set apart by spaces, in the order of the table. */
export const codesOf = (code: string | null | undefined) => (code ? code.split(" ").filter(Boolean) : []);
export function joined(codes: string[]): string | null {
  const place = (c: string) => { const i = P2_CODES.findIndex((x) => x.code === c); return i < 0 ? P2_CODES.length : i; };
  return [...new Set(codes)].sort((x, y) => place(x) - place(y)).join(" ") || null;
}
/** Whether every tag in the text is one of the interface. */
export const isKnown = (code: string | null | undefined) => { const c = codesOf(code); return c.length > 0 && c.every((x) => p2Code(x)); };
/** Whether the tags that count need an amount or a rate, which only a line can give. */
export const needsFigures = (code: string | null | undefined) => resolve(codesOf(code), null).apply.some((c) => p2Code(c)?.base?.required || p2Code(c)?.rate?.required);

/** Accounts where a line without a tag cannot be calculated properly, and how it counts until somebody has chosen one. */
export const ASKS: Partial<Record<Role, { why: string; assumed?: LineAdjustment }>> = {
  // For the first three the calculation itself reports what it assumed: see globe.ts.
  dividend_income: { why: "제외배당인지 포함배당인지 알 수 없습니다" },
  payroll: { why: "근무지를 알 수 없습니다" },
  deferred_tax: { why: "이연법인세의 성격과 적용세율을 알 수 없습니다" },
  investment_gain: { why: "지분율을 알 수 없어 제외지분손익인지 정할 수 없습니다",
    assumed: { item: "GIR2003", amount: 0, assumed: "지분율을 몰라 소득에 포함" } },
  oci: { why: "기타포괄손익 중 재평가나 그 세금인지 알 수 없습니다",
    assumed: { item: "GIR2004", amount: 0, assumed: "재평가인지 몰라 소득에 넣지 않음" } },
  retained_earnings: { why: "전기오류 수정이나 회계정책 변경인지 알 수 없습니다",
    assumed: { item: "GIR2008", amount: 0, assumed: "이유를 몰라 소득에 넣지 않음" } },
};

/** code: one tag or several, as `joined` writes them. */
export interface Tagging { code: string | null; base: number | null; rate: number | null }
export interface Treatment {
  tag: P2Tag | null; amount: number | null; adjustments: LineAdjustment[]; issue: string | null;
  /** How tags on the same amount were settled. */
  notes: Resolution["notes"];
}

/** What an amount does in Pillar Two. Tags that cannot be applied leave it in the books, with the reason. */
export function treat(l: Tagging & { role: Role | null; amount: number; partner: boolean }): Treatment {
  const ask = l.role ? ASKS[l.role] : undefined, codes = codesOf(l.code), { apply, notes, clash } = resolve(codes, l.role);
  const open = (issue: string): Treatment => ({ tag: null, amount: null, adjustments: ask?.assumed ? [ask.assumed] : [], issue, notes: [] });
  if (!codes.length) {
    if (l.role === "dividend_income" && l.partner) return { tag: "excluded_dividend", amount: null, adjustments: [], issue: null, notes };
    if (l.role === "current_tax" && l.partner) {
      return { ...open("그룹사와의 세금입니다. 배당 원천세(T03)인지 알 수 없습니다"), adjustments: [{ item: "GIR2405", amount: 0, assumed: "배당 원천세인지 몰라 이 회사의 대상조세로 계산" }] };
    }
    return ask ? open(`필라2 태그가 없습니다. ${ask.why}`) : { tag: null, amount: null, adjustments: [], issue: null, notes };
  }
  if (!isKnown(l.code)) return open(`인터페이스에 없는 필라2 태그입니다: ${l.code}`);
  for (const c of codes.map((x) => p2Code(x)!)) {
    if (!l.role || !c.roles.includes(l.role)) return open(`${c.code} ${c.name}은(는) 이 계정에 쓸 수 없는 태그입니다`);
    if (c.partner && !l.partner) return open(`${c.code} ${c.name}에는 상대 그룹사가 필요합니다`);
  }
  if (clash) {
    const [x, y] = clash.map((c) => p2Code(c)!);
    return open(x.code === "N00" ? `N00은 조정이 없다는 뜻이라 ${y.code} ${y.name}와(과) 함께 쓸 수 없습니다` : `${x.code} ${x.name}와(과) ${y.code} ${y.name}이(가) 한 금액에 겹쳤는데, 어느 쪽이 우선하는지 정한 규정을 찾지 못했습니다`);
  }
  const used = apply.map((x) => p2Code(x)!), has = (code: string) => apply.includes(code);
  if (l.rate !== null && !(l.rate > 0 && l.rate <= 100)) return open("태그 세율은 0보다 크고 100 이하여야 합니다");
  // 0.231 for 23.1: no tax rate is under 1%.
  if (l.rate !== null && l.rate < 1) return open(`태그 세율은 23.1처럼 퍼센트로 적습니다: ${l.rate}`);
  // No two tags that take an amount count together, so the tag amount belongs to the one that does.
  const sized = used.find((c) => c.base), base = sized ? l.base : null;
  const moves = l.role === "current_tax" && sized !== undefined, partly = has("I02") && base !== null, pe = has("P01");
  const own = used.map((c) => (c.code === "N00" ? UNCHANGED[l.role!] : c.tag)).filter((t) => t !== undefined);
  const tag = pe ? (has("W01") ? "pe_payroll" : "pe_income") : partly ? "included_dividend" : own.find((t) => t !== "not_covered_tax") ?? own[0] ?? null;
  if (sized?.base?.required && base === null) return { ...open(`${sized.code} ${sized.name}에는 태그 금액이 필요합니다: ${sized.base.what}`), tag, adjustments: [{ item: sized.items[0], amount: 0, assumed: "기준 금액이 없어 회계 금액 그대로 계산" }] };
  if (sized?.base?.sameSign && base! * l.amount < 0) return open(`${sized.code} ${sized.name}의 태그 금액은 줄의 금액과 부호가 같아야 합니다`);
  const rated = used.find((c) => c.rate);
  if (rated?.rate?.required && l.rate === null) return open(`${rated.code} ${rated.name}에는 태그 세율이 필요합니다`);
  if (base !== null && (partly || moves) && (base * l.amount < 0 || Math.abs(base) > Math.abs(l.amount))) return open(`${sized!.code} ${sized!.name}의 태그 금액은 줄의 금액과 부호가 같고 그보다 클 수 없습니다`);

  const adjustments = used.flatMap((c) => c.adjust?.(l.amount, base, l.rate) ?? []), moved = moves ? base ?? l.amount : 0;
  if (pe && has("I07")) adjustments.push({ item: "GIR2007", amount: l.amount });
  // Tax on excluded income that another company takes over leaves the Covered Taxes there, and the rest leaves them here.
  if (codes.includes("T02") && moved !== 0) adjustments.push({ item: "GIR2405", amount: moved - l.amount }, ...(has("T02") ? [{ item: "GIR2405" as const, amount: -moved, partner: true }] : []));
  return {
    tag, notes,
    amount: l.role === "deferred_tax" && rated ? recast(l.amount, l.rate!, rated.code === "D10") : moves ? base : null,
    adjustments: adjustments.map((x) => ({ ...x, amount: cents(x.amount), ...(pe && { partner: true }) })).filter((x) => x.amount !== 0),
    issue: l.role === "payroll" && !has("W01") && !has("N00") ? "근무지를 알 수 없습니다. 적격 인건비면 W01, 아니면 N00을 함께 붙입니다" : null,
  };
}

/**
 * Where each input of the Taxing Rights Model and the GIR Model of github.com/matricist/oecd-pillar2-dx-model comes from.
 *   tag:   an amount of the trial balance, by its account or its tag.
 *   data:  the company or the group, typed in or uploaded; no trial balance holds it.
 *   none:  nowhere yet, apart from an amount typed in as "필라2 조정" where `typed` says so.
 */
import { ADJUSTMENTS, type ItemCode } from "../pillar2/items.ts";
import { P2_CODES } from "./codes.ts";

export type Source = "tag" | "data" | "none";
export interface Input { input: string; what: string; source: Source; from: string }

const row = (source: Source) => (input: string, what: string, from: string): Input => ({ input, what, source, from });
const [ledger, data, none] = [row("tag"), row("data"), row("none")];

/** Items no tag gives. An amount cannot carry them, because they depend on other years, on owners or on the group. */
const UNTAGGED: Partial<Record<ItemCode, [Source, string]>> = {
  GIR2001: ["tag", "당기·이연법인세 계정, T04, T08"],
  GIR2018: ["tag", "같은 나라 그룹사와의 거래 (상대 그룹사). 태그는 필요 없음"],
  GIR2416: ["tag", "이연법인세 줄의 합 (D 태그)"],
};
const TYPED: ItemCode[] = ["GIR2016", "GIR2021", "GIR2022", "GIR2023", "GIR2024", "GIR2025", "GIR2026", "GIR2411", "GIR2412", "GIR2413", "GIR2414", "GIR2415", "GIR2507", "GIR2510", "GIR2511", "GIR2512", "GIR2513", "GIR2514", "GIR2515", "GIR2516"];

/** The adjustments of the information return, each with the tags that give it. */
export const ITEM_INPUTS: Input[] = ADJUSTMENTS.map(({ code, name, article }) => {
  const what = `${name} (${article})`, fixed = UNTAGGED[code], tags = P2_CODES.filter((c) => c.items.includes(code)).map((c) => c.code);
  if (fixed) return { input: code, what, source: fixed[0], from: fixed[1] };
  if (tags.length) return { input: code, what, source: "tag", from: tags.join(", ") };
  if (TYPED.includes(code)) return { input: code, what, source: "none", from: "금액만 필라2 조정으로 입력" };
  throw new Error(`${code} has no source`);
});

export const INPUTS: Input[] = [
  ledger("fanil", "회계상 순이익", "모든 손익 계정"),
  ledger("income-tax, defer-expense", "당기법인세비용과 이연법인세비용", "당기법인세·이연법인세 계정, D00, D10"),
  ledger("payroll", "적격 인건비", "W01"),
  ledger("tangible", "적격 유형자산", "유형자산 계정, A01"),
  ledger("Def^hi, Def^lo", "이연법인세를 15%로 다시 계산한 차이", "D00, D10의 태그 세율"),
  ledger("transfer: GIR1701", "본점과 고정사업장 사이의 소득 (3.4)", "P01"),
  ledger("tax-transfer: GIR2301~2305, 2308", "다른 회사의 대상조세로 옮기는 세금 (4.3.2, 4.3.4)", "T21, T22, T23, T24, T03, T28"),
  ledger("cross-border", "정상가격 조정과 그룹내 금융약정 (3.2.3, 3.2.7)", "I13, I17"),

  data("X0, C0", "직접 지분율과 지배관계", "회사 시트, 법인·지분 화면"),
  data("jur, cjur, pe, fte, ie, ee, upe", "소재지국과 법인의 종류", "회사 시트, 법인·지분 화면"),
  data("iir, qiir, dom-iir, qutpr, qdmtt", "국가별 제도", "국가별 제도 화면"),
  data("elections", "선택 규정과 세이프하버", "필라2 의사결정 화면"),
  data("rev, pbt, tax, d_R, d_P", "국가별보고서 숫자와 소액 기준", "장부에서 계산하고 의사결정 화면에서 덮어씀"),
  data("emp", "종업원 수", "회사 시트"),
  data("ente-prior, loss-dta", "앞 연도에서 넘어온 초과 음의 조세비용과 결손 이연법인세자산", "앞 연도의 계산"),
  data("filing, TIN, ee-type", "신고하는 회사, 납세자번호, 제외기업 종류", "필라2 신고서 화면"),

  none("transfer: GIR1702~1704", "투과기업 소득을 고정사업장과 투자자에게 배분 (3.5)", "계산하지 않음"),
  none("tax-transfer: GIR2306, 2307, 2309", "수동소득 한도(4.3.3)와 혼합 CFC 배분", "계산하지 않음. T23, T24에는 한도 안의 금액을 적음"),
  none("ship-*, anc-*", "국제해운소득과 부수소득의 수익, 비용, 인건비, 유형자산, 세금 (3.3)", "GIR2025 금액만 필라2 조정으로 입력"),
  none("upe-adj, upe-owner", "투과기업이나 배당공제제도인 최종모기업의 투자자별 차감 (7.1, 7.2)", "금액만 필라2 조정으로 입력"),
  none("art-7.5, art-7.6", "투자기업의 투과 취급과 과세분배방법", "선택 여부만 기록"),
  none("recalc", "앞 연도 실효세율의 재계산 (GIR2601~2606)", "계산하지 않음"),
  none("def-diff, Recapture", "이연법인세부채의 5년 환입 (4.4.4)", "계산하지 않음"),
  none("ddt-*", "간주배당세 환입 계정 (7.3)", "계산하지 않음"),
  none("transition, art-6.3.4", "전환기 이연법인세와 공정가치 조정 (9.1, 6.3.4)", "계산하지 않음"),
  none("nm-rev, nm-simplified", "중요하지 않은 구성기업의 간이 계산", "선택 여부만 기록"),
  none("change", "연도 중 지분 변동", "기록하지 않음"),
  none("utpr-carry, utpr-cash", "아직 걷지 못한 소득산입보완규칙 추가세액 (2.6)", "계산하지 않음"),
];

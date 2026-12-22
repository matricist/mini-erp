/** 원천징수세액과 4대보험료. 지급한 날의 규정을 쓴다. */
import { floor10 } from "./profile.ts";
import { WAGE_TABLE } from "./wage-table.ts";

const dated = <T>(rows: [from: string, value: T][], date: string): T => (rows.findLast(([from]) => from <= date) ?? rows[0])[1];

const CHILD: [string, [one: number, two: number, more: number]][] = [["2024-03", [12_500, 29_160, 25_000]], ["2026-03", [20_830, 45_830, 33_330]]];
/** 월급여 1,000만원 초과분에 더하는 세액: 별표 2의 [초과 기준, 더할 금액, 초과분 비율]. */
const ABOVE: [over: number, add: number, rate: number][] = [
  [10e6, 25_000, 0.98 * 0.35], [14e6, 1_397_000, 0.98 * 0.38], [28e6, 6_610_600, 0.98 * 0.4], [30e6, 7_394_600, 0.4], [45e6, 13_394_600, 0.42], [87e6, 31_034_600, 0.45],
];

export interface Employee { family: number; /** 8세 이상 20세 이하 자녀 */ children: number; /** 80, 100, 120 */ ratio: number }
/** 매월 급여의 소득세 (소득세법 시행령 별표 2 근로소득 간이세액표). `pay`는 비과세를 뺀 월급여. */
export function salaryTax(pay: number, e: Employee, date: string): number {
  const row = WAGE_TABLE.findLast((r) => r[0] * 1000 <= pay);
  if (!row) return 0;
  // 11명을 넘으면 10명과 11명의 차이만큼 계속 줄인다.
  let tax = e.family <= 11 ? row[e.family] : Math.max(0, row[11] - (row[10] - row[11]) * (e.family - 11));
  if (pay > 10e6) {
    const [over, add, rate] = ABOVE.findLast(([from]) => pay > from)!;
    tax += add + (pay - over) * rate;
  }
  const [one, two, more] = dated(CHILD, date);
  tax -= e.children === 0 ? 0 : e.children === 1 ? one : two + more * (e.children - 2);
  const held = floor10((Math.max(0, tax) * e.ratio) / 100);
  return held < 1000 ? 0 : held; // 소액부징수 (소득세법 86조)
}

/** 일용근로자: (일급 − 15만원) × 6% × 45%. 한 번에 지급한 금액의 세액이 1,000원 미만이면 걷지 않는다. */
export function dailyTax(wage: number, days: number): number {
  const tax = floor10(Math.max(0, wage - 150_000) * 0.06 * 0.45 * days);
  return tax < 1000 ? 0 : tax;
}

/**
 * 인적용역 사업소득 3%. 2027년 1월 1일 이후 지급분은 2%이고 의료보건용역, 보험·방문판매, 음료품 배달은 3%를 유지한다
 * (2026년 12월 2일 국회 통과). 소액부징수는 적용하지 않는다.
 */
export const serviceRate = (date: string, keeps: boolean) => (date >= "2027-01-01" && !keeps ? 0.02 : 0.03);
/** 일시적 인적용역의 기타소득: 필요경비 60%를 뺀 소득금액의 20%. 소득금액 5만원 이하는 과세하지 않는다. */
export const occasionalTax = (paid: number) => (paid * 0.4 <= 50_000 ? 0 : floor10(paid * 0.4 * 0.2));
export const localTax = (tax: number) => floor10(tax * 0.1);

/** [기준소득월액 하한, 상한, 근로자 부담률]. 사업주도 같은 금액을 낸다. */
const PENSION: [string, [number, number, number]][] = [
  ["2025-01", [390_000, 6_170_000, 0.045]], ["2025-07", [400_000, 6_370_000, 0.045]], ["2026-01", [400_000, 6_370_000, 0.0475]], ["2026-07", [410_000, 6_590_000, 0.0475]], ["2027-01", [410_000, 6_590_000, 0.05]],
];
/** [건강보험 근로자 부담률, 장기요양보험료율 ÷ 건강보험료율]. */
const HEALTH: [string, [number, number]][] = [["2025-01", [0.03545, 0.9182 / 7.09]], ["2026-01", [0.03595, 0.9448 / 7.19]], ["2027-01", [0.03595, 0.9994 / 7.19]]];
export const pensionPremium = (pay: number, date: string) => {
  const [low, high, rate] = dated(PENSION, date);
  return floor10(Math.min(high, Math.max(low, Math.floor(pay / 1000) * 1000)) * rate);
};
/** 건강보험과 장기요양보험을 더한 근로자 부담분. */
export const healthPremium = (pay: number, date: string) => {
  const [rate, care] = dated(HEALTH, date), health = floor10(pay * rate);
  return health + floor10(health * care);
};
export const employmentPremium = (pay: number) => floor10(pay * 0.009);
/** 150인 미만 사업주만 내는 고용안정·직업능력개발 보험료. */
export const stabilityPremium = (pay: number) => floor10(pay * 0.0025);

export interface Payment { type: "salary_payment" | "daily_wage" | "fee_payment"; payee: number; month: number; paid: number; tax: number; local: number; occasional: boolean }
export interface WithholdingLine { code: string; label: string; people: number; paid: number; tax: number; total?: boolean }
/** 원천징수이행상황신고서의 금액 (소득세법 시행규칙 별지 21호서식). */
export function withholdingReturn(payments: Payment[]): { lines: WithholdingLine[]; tax: number; local: number } {
  const row = (code: string, label: string, test: (p: Payment) => boolean, total = false): WithholdingLine => {
    const own = payments.filter(test);
    return { code, label, people: new Set(own.map((p) => `${p.type}|${p.payee}`)).size, paid: own.reduce((s, p) => s + p.paid, 0), tax: own.reduce((s, p) => s + p.tax, 0), total };
  };
  const wages = (p: Payment) => p.type !== "fee_payment", all = row("A99", "총합계", () => true, true);
  return {
    lines: [
      row("A01", "근로소득 간이세액", (p) => p.type === "salary_payment"), row("A03", "근로소득 일용근로", (p) => p.type === "daily_wage"), row("A10", "근로소득 가감계", wages, true),
      row("A25", "사업소득 매월징수", (p) => !wages(p) && !p.occasional), row("A42", "기타소득 그 외", (p) => p.occasional), all,
    ],
    tax: all.tax, local: payments.reduce((s, p) => s + p.local, 0),
  };
}

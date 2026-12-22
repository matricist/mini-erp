/** 종합소득세 신고 금액: 사업소득이 중심인 거주자. 2026년 귀속을 기준으로 확인했다. */
import { doubleEntryDuty, floor10, INDUSTRIES, type Profile, won } from "./profile.ts";

const M = 1e6;
/** 소득세법 55조: [과세표준 상한, 세율, 누진공제]. 2023년 귀속부터 같다. */
const BRACKETS: [upTo: number, rate: number, less: number][] = [
  [14 * M, 0.06, 0], [50 * M, 0.15, 1.26 * M], [88 * M, 0.24, 5.76 * M], [150 * M, 0.35, 15.44 * M], [300 * M, 0.38, 19.94 * M], [500 * M, 0.4, 25.94 * M], [1000 * M, 0.42, 35.94 * M], [Infinity, 0.45, 65.94 * M],
];
export function incomeTax(base: number) {
  const [, rate, less] = BRACKETS.find(([upTo]) => base <= upTo)!;
  return { rate, tax: Math.floor(Math.max(0, base) * rate - less + 1e-6) };
}
/** 소기업·소상공인 공제부금(노란우산)의 한도, 사업소득금액 기준 (조세특례제한법 86조의3). */
export const umbrellaLimit = (business: number) => (business <= 40 * M ? 6 * M : business <= 60 * M ? 5 * M : business <= 100 * M ? 4 * M : 2 * M);
/** 기업업무추진비 한도 (소득세법 35조): 중소기업 기본 3,600만원과 수입금액별 한도. */
export const entertainmentLimit = (sales: number) =>
  36 * M + Math.min(sales, 10_000 * M) * 0.003 + Math.max(0, Math.min(sales, 50_000 * M) - 10_000 * M) * 0.002 + Math.max(0, sales - 50_000 * M) * 0.0003;
export const childCredit = (n: number) => (n <= 0 ? 0 : n === 1 ? 250_000 : 550_000 + (n - 2) * 400_000);
/** 전자신고세액공제. 2026년 2월 개정으로 2만원에서 1만원이 되었다. */
export const incomeEfileCredit = (year: number) => (year >= 2025 ? 10_000 : 20_000);

export interface InputField { key: string; label: string; group: "소득" | "소득공제" | "세액감면·공제" | "이미 낸 세금"; kind: "money" | "count" | "check" | "select"; options?: [string, string][]; hint?: string }
export const INCOME_INPUTS = [
  { key: "otherIncome", label: "합산할 다른 소득금액", group: "소득", kind: "money", hint: "근로소득금액, 연금소득금액, 합산하기로 한 기타소득금액 등. 총수입이 아니라 소득금액입니다." },
  { key: "lossCarried", label: "이월결손금", group: "소득", kind: "money", hint: "앞선 15년의 사업에서 생겨 아직 빼지 않은 결손금" },
  { key: "family", label: "기본공제 인원 (본인 포함)", group: "소득공제", kind: "count", hint: "1명에 150만원. 배우자와 부양가족은 연간 소득금액 100만원 이하여야 합니다." },
  { key: "elderly", label: "그중 70세 이상", group: "소득공제", kind: "count", hint: "1명에 100만원" },
  { key: "disabled", label: "그중 장애인", group: "소득공제", kind: "count", hint: "1명에 200만원" },
  { key: "singleParent", label: "한부모", group: "소득공제", kind: "check", hint: "100만원" },
  { key: "woman", label: "부녀자공제 대상", group: "소득공제", kind: "check", hint: "50만원. 종합소득금액이 3천만원 이하일 때만, 한부모와 겹치면 한부모만 적용합니다." },
  { key: "pension", label: "본인 국민연금 보험료", group: "소득공제", kind: "money", hint: "낸 금액 전부" },
  { key: "umbrella", label: "노란우산 납입액", group: "소득공제", kind: "money", hint: "사업소득금액에 따라 연 200만~600만원까지" },
  { key: "otherDeduction", label: "그 밖의 소득공제", group: "소득공제", kind: "money", hint: "한도를 적용한 뒤의 금액" },
  { key: "children", label: "8세 이상 기본공제 자녀", group: "세액감면·공제", kind: "count", hint: "1명 25만원, 2명 55만원, 그다음부터 1명에 40만원" },
  { key: "birthCredit", label: "출산·입양 세액공제", group: "세액감면·공제", kind: "money", hint: "첫째 30만원, 둘째 50만원, 셋째부터 70만원" },
  { key: "pensionSavings", label: "연금저축 납입액", group: "세액감면·공제", kind: "money", hint: "연 600만원까지 12% 또는 15%" },
  { key: "irp", label: "퇴직연금(IRP) 납입액", group: "세액감면·공제", kind: "money", hint: "연금저축과 더해 연 900만원까지" },
  { key: "specialCredit", label: "특별세액공제 (표준세액공제 대신)", group: "세액감면·공제", kind: "money", hint: "비우면 표준세액공제 7만원을 적용합니다. 근로소득이 있거나 성실사업자면 계산한 공제액을 입력하세요." },
  {
    key: "smeRate", label: "중소기업 특별세액감면율", group: "세액감면·공제", kind: "select",
    options: [["0", "적용하지 않음"], ["10", "10% 소기업 도소매·의료업"], ["20", "20% 소기업 그 밖의 업종, 수도권"], ["30", "30% 소기업 그 밖의 업종, 수도권 밖"]],
    hint: "일반 음식점업과 숙박업은 대상이 아닙니다. 상시근로자가 줄면 한도 1억원이 낮아집니다.",
  },
  { key: "otherCredit", label: "그 밖의 세액공제", group: "세액감면·공제", kind: "money", hint: "한도를 적용한 뒤의 금액" },
  { key: "penalty", label: "가산세", group: "이미 낸 세금", kind: "money" },
  { key: "interim", label: "중간예납세액", group: "이미 낸 세금", kind: "money", hint: "11월에 낸 세금" },
  { key: "withheld", label: "원천징수된 세액", group: "이미 낸 세금", kind: "money", hint: "소득세만. 지방소득세는 뺍니다." },
] as const satisfies readonly InputField[];
export type InputKey = (typeof INCOME_INPUTS)[number]["key"];
export type IncomeAnswers = Partial<Record<InputKey, number>>;

export interface Adjustment { label: string; amount: number; why?: string; id?: number }
export interface Step { label: string; amount: number; note?: string; total?: boolean }

export interface IncomeInput { profile: Profile; year: number; /** 손익계산서의 수익과 비용 */ revenue: number; expenses: number; adjustments: Adjustment[]; answers: IncomeAnswers }

export function incomeReturn({ profile, year, revenue, expenses, adjustments, answers }: IncomeInput) {
  const a = (k: InputKey) => answers[k] ?? 0;
  const profit = revenue - expenses, business = won(profit + adjustments.reduce((s, x) => s + x.amount, 0));
  const carried = Math.min(a("lossCarried"), Math.max(0, business));
  const total = Math.max(0, business - carried + a("otherIncome"));

  const family = Math.max(1, a("family"));
  const single = a("singleParent") ? 1 * M : 0, woman = !single && a("woman") && total <= 30 * M ? 0.5 * M : 0;
  const umbrella = Math.min(a("umbrella"), umbrellaLimit(Math.max(0, business - carried)));
  const deductions: Step[] = [
    { label: `기본공제 ${family}명`, amount: family * 1.5 * M }, { label: "경로우대", amount: a("elderly") * 1 * M }, { label: "장애인", amount: a("disabled") * 2 * M },
    { label: single ? "한부모" : "부녀자", amount: single + woman }, { label: "국민연금 보험료", amount: a("pension") },
    { label: "노란우산", amount: umbrella, note: a("umbrella") > umbrella ? "한도까지만" : undefined }, { label: "그 밖의 소득공제", amount: a("otherDeduction") },
  ].filter((d) => d.amount > 0);
  const deducted = Math.min(total, deductions.reduce((s, d) => s + d.amount, 0));
  const base = Math.floor(total - deducted), { rate, tax } = incomeTax(base);

  // 감면과 기장세액공제는 산출세액 중 사업소득에 해당하는 몫에만 적용한다.
  const share = total > 0 ? Math.min(1, Math.max(0, business - carried) / total) : 0;
  const reduction = Math.min(100 * M, won((tax * share * a("smeRate")) / 100));
  const duty = doubleEntryDuty(profile);
  const saved = Math.min(9 * M, Math.min(6 * M, a("pensionSavings")) + a("irp"));
  const credits: Step[] = [
    { label: "자녀세액공제", amount: childCredit(a("children")) }, { label: "출산·입양", amount: a("birthCredit") },
    { label: `연금계좌 ${total <= 45 * M ? 15 : 12}%`, amount: won(saved * (total <= 45 * M ? 0.15 : 0.12)) },
    { label: a("specialCredit") ? "특별세액공제" : "표준세액공제", amount: a("specialCredit") || 70_000 },
    { label: "기장세액공제", amount: duty ? 0 : Math.min(1 * M, won(tax * share * 0.2)), note: "간편장부대상자가 복식부기로 신고" },
    { label: "전자신고세액공제", amount: profile.efile ? incomeEfileCredit(year) : 0 }, { label: "그 밖의 세액공제", amount: a("otherCredit") },
  ].filter((c) => c.amount > 0);
  const credited = Math.min(tax - reduction, credits.reduce((s, c) => s + c.amount, 0));
  const decided = tax - reduction - credited;
  const due = decided + a("penalty") - a("interim") - a("withheld");
  // 분납 (소득세법 77조): 1천만원을 넘는 금액, 2천만원을 넘으면 절반까지.
  const installment = due > 20 * M ? Math.floor(due / 2) : Math.max(0, due - 10 * M);
  return {
    profit, business, carried, total, deductions, deducted, base, rate, tax, reduction, credits, credited, decided, due, installment, local: floor10(decided * 0.1),
    loss: Math.max(0, -(business + a("otherIncome"))), duty, verified: revenue >= INDUSTRIES[profile.industry].verified,
  };
}
export type IncomeReturn = ReturnType<typeof incomeReturn>;

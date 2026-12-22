/** What the tax rules need to know about a sole proprietor. */
export type Regime = "general" | "simplified" | "exempt";
export const REGIMES: Record<Regime, string> = { general: "일반과세자", simplified: "간이과세자", exempt: "면세사업자" };

export interface Industry {
  name: string;
  /** 간이과세자의 업종별 부가가치율 (부가가치세법 시행령 111조). Null: 간이과세를 받을 수 없는 업종. */
  valueAdded: number | null;
  /** 의제매입세액 공제율의 업종 구분 (부가가치세법 42조). */
  deemed: "restaurant" | "bakery" | "manufacturing" | "other";
  /** 직전 연도 수입금액이 이 금액 이상이면 복식부기의무자 (소득세법 시행령 208조). */
  doubleEntry: number;
  /** 해당 연도 수입금액이 이 금액 이상이면 성실신고확인대상자 (소득세법 시행령 133조). */
  verified: number;
}
const M = 1e6;
export const INDUSTRIES = {
  restaurant: { name: "음식점업", valueAdded: 0.15, deemed: "restaurant", doubleEntry: 150 * M, verified: 750 * M },
  retail: { name: "소매업", valueAdded: 0.15, deemed: "other", doubleEntry: 300 * M, verified: 1500 * M },
  wholesale: { name: "도매업", valueAdded: null, deemed: "other", doubleEntry: 300 * M, verified: 1500 * M },
  manufacturing: { name: "제조업", valueAdded: 0.2, deemed: "manufacturing", doubleEntry: 150 * M, verified: 750 * M },
  bakery: { name: "과자점, 도정, 제분, 떡방앗간", valueAdded: 0.2, deemed: "bakery", doubleEntry: 150 * M, verified: 750 * M },
  lodging: { name: "숙박업", valueAdded: 0.25, deemed: "other", doubleEntry: 150 * M, verified: 750 * M },
  construction: { name: "건설업", valueAdded: 0.3, deemed: "other", doubleEntry: 150 * M, verified: 750 * M },
  transport: { name: "운수·창고업, 정보통신업", valueAdded: 0.3, deemed: "other", doubleEntry: 150 * M, verified: 750 * M },
  rental: { name: "부동산임대업", valueAdded: 0.4, deemed: "other", doubleEntry: 75 * M, verified: 500 * M },
  professional: { name: "전문·과학·기술 서비스업", valueAdded: 0.4, deemed: "other", doubleEntry: 75 * M, verified: 500 * M },
  service: { name: "그 밖의 서비스업", valueAdded: 0.3, deemed: "other", doubleEntry: 75 * M, verified: 500 * M },
} satisfies Record<string, Industry>;
export type IndustryKey = keyof typeof INDUSTRIES;

export interface Profile {
  regime: Regime;
  industry: IndustryKey;
  consumer: boolean;
  /** 직전 연도 수입금액 (공급가액). 신규 사업자는 0. */
  priorSales: number;
  efile: boolean;
  licensed: boolean;
  halfYearly: boolean;
}
export const doubleEntryDuty = (p: Profile) => p.licensed || p.priorSales >= INDUSTRIES[p.industry].doubleEntry;

export const won = (x: number) => Math.round(x);
/** 10원 미만 버림. The small addition keeps 30.000000000000004-like products on the right side. */
export const floor10 = (x: number) => Math.floor((x + 1e-6) / 10) * 10;
/** 신고 기한. 토요일과 일요일이면 월요일로 늦춘다. 공휴일은 따로 확인해야 한다. */
export function deadline(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day)), late = { 6: 2, 0: 1 }[d.getUTCDay()] ?? 0;
  d.setUTCDate(d.getUTCDate() + late);
  return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

/**
 * Every adjustment the GloBE Information Return asks for between the financial accounts and the two sides of the
 * effective tax rate: GIR2001-2026 (income), GIR2401-2417 (current tax) and GIR2501-2516 (deferred tax).
 * The codes and articles are those of the enumerations in the OECD's GLOBEXML schema.
 *
 * source
 *   ledger:  follows from journal lines or master data alone.
 *   event:   produced by a transaction type in lib/events/rules.ts.
 *   manual:  worked out outside the books and recorded with the transaction type "필라2 조정".
 */
export type ItemGroup = "income" | "tax" | "deferred";
export type ItemSource = "ledger" | "event" | "manual";

const rows = {
  GIR2001: ["3.2.1(a)", "순조세비용", "ledger"],
  GIR2002: ["3.2.1(b)", "제외배당", "event"],
  GIR2003: ["3.2.1(c)", "제외지분손익", "event"],
  GIR2004: ["3.2.1(d)", "재평가손익", "event"],
  GIR2005: ["3.2.1(e), 6.3", "조직재편 자산·부채 처분손익", "manual"],
  GIR2006: ["3.2.1(f)", "비대칭 외환손익", "event"],
  GIR2007: ["3.2.1(g)", "정책적 부인비용 (불법 지급, 벌금)", "event"],
  GIR2008: ["3.2.1(h)", "전기오류 수정", "event"],
  GIR2009: ["3.2.1(h)", "회계정책 변경", "event"],
  GIR2010: ["3.2.1(i)", "발생연금비용", "event"],
  GIR2011: ["3.2.1", "채무면제이익", "event"],
  GIR2012: ["3.2.2", "주식기준보상", "event"],
  GIR2013: ["3.2.3", "정상가격 조정", "event"],
  GIR2014: ["3.2.4", "적격환급가능·시장양도가능 세액공제", "event"],
  GIR2015: ["3.2.5", "공정가치·손상 손익의 실현주의", "event"],
  GIR2016: ["3.2.6", "부동산 처분이익 5년 배분", "manual"],
  GIR2017: ["3.2.7", "그룹내 금융약정 비용", "event"],
  GIR2018: ["3.2.8", "같은 나라 그룹내 거래", "ledger"],
  GIR2019: ["3.2.9", "보험계약자에게 청구한 세금", "manual"],
  GIR2020: ["3.2.10", "기타·제한 기본자본 분배금", "event"],
  GIR2021: ["3.2.11, 6.2", "그룹 편입·이탈", "manual"],
  GIR2022: ["3.2.11, 7.1", "투과기업인 최종모기업의 소득 차감", "manual"],
  GIR2023: ["3.2.11, 7.2", "배당공제제도 최종모기업의 소득 차감", "manual"],
  GIR2024: ["3.2.11, 7.6", "과세분배방법 선택", "manual"],
  GIR2025: ["3.3", "국제해운소득", "manual"],
  GIR2026: ["9.1.3", "전환기 이전 그룹내 자산 이전", "manual"],

  GIR2401: ["4.1.2(a)", "비용으로 처리한 대상조세", "event"],
  GIR2402: ["4.1.2(c)", "불확실한 세무처리 세금의 납부", "event"],
  GIR2403: ["4.1.2(d)", "세금에서 뺀 적격 세액공제", "event"],
  GIR2404: ["3.2.1(c)", "적격투과 세제혜택", "manual"],
  GIR2405: ["4.1.3(a)", "제외소득에 대한 당기법인세", "event"],
  GIR2406: ["4.1.3(b)", "수익으로 처리한 비적격 세액공제", "event"],
  GIR2407: ["4.1.3(c)", "세금에서 빼지 않은 환급세액", "event"],
  GIR2408: ["4.1.3(d)", "불확실한 세무처리 관련 당기법인세", "event"],
  GIR2409: ["4.1.3(e)", "3년 안에 내지 않을 당기법인세", "event"],
  GIR2410: ["4.6.1", "신고 후 조정", "manual"],
  GIR2411: ["3.2.6", "부동산 순처분손익 관련 세금", "manual"],
  GIR2412: ["7.1", "투과기업인 최종모기업의 세금 차감", "manual"],
  GIR2413: ["7.2.2", "배당공제제도 최종모기업의 세금 차감", "manual"],
  GIR2414: ["7.3", "간주분배세", "manual"],
  GIR2415: ["7.6", "과세분배방법 선택 관련 세금", "manual"],
  GIR2416: ["4.1.1(b), 4.4.1", "총이연법인세조정금액", "ledger"],
  GIR2417: ["4.1.1(c)", "자본·기타포괄손익에 인식한 세금", "event"],

  GIR2501: ["4.4.1(a)", "제외소득 관련 이연법인세", "event"],
  GIR2502: ["4.4.1(b)", "부인된 발생액", "event"],
  GIR2503: ["4.4.1(b)", "미청구 발생액", "event"],
  GIR2504: ["4.4.1(c)", "평가·인식 조정", "event"],
  GIR2505: ["4.4.1(d)", "세율 변경에 따른 재측정", "event"],
  GIR2506: ["4.4.1(e)", "세액공제의 발생과 사용", "event"],
  GIR2507: ["4.4.1(e)", "대체 이월결손금 이연법인세자산", "manual"],
  GIR2508: ["4.4.2(a)", "부인·미청구 발생액의 납부", "manual"],
  GIR2509: ["4.4.2(b)", "환입된 이연법인세부채의 납부", "manual"],
  GIR2510: ["4.4.2(c)", "인식하지 않은 결손금 이연법인세자산", "manual"],
  GIR2511: ["4.6.2", "세율 인하", "manual"],
  GIR2512: ["4.6.3", "세율 인상", "manual"],
  GIR2513: ["6.2", "그룹 편입·이탈", "manual"],
  GIR2514: ["7.1", "투과기업인 최종모기업의 이연법인세", "manual"],
  GIR2515: ["7.2", "배당공제제도 최종모기업의 이연법인세", "manual"],
  GIR2516: ["9.1.3", "전환기 이전 그룹내 자산 이전", "manual"],
} as const satisfies Record<string, readonly [article: string, name: string, source: ItemSource]>;

export type ItemCode = keyof typeof rows;
export interface AdjustmentItem { code: ItemCode; group: ItemGroup; article: string; name: string; source: ItemSource }

const GROUP: Record<string, ItemGroup> = { "20": "income", "24": "tax", "25": "deferred" };
export const ADJUSTMENTS: AdjustmentItem[] = (Object.keys(rows) as ItemCode[]).map((code) => ({
  code, group: GROUP[code.slice(3, 5)], article: rows[code][0], name: rows[code][1], source: rows[code][2],
}));
export const isItem = (code: string): code is ItemCode => Object.hasOwn(rows, code);
export const itemName = (code: ItemCode) => rows[code][1];

/** Elections of the filing entity, made for a jurisdiction, that switch adjustments on. */
export const ELECTIONS = {
  "3.2.2": "주식기준보상을 비용 대신 세무상 손금으로 계산",
  "3.2.5": "공정가치·손상 손익을 실현될 때 인식",
  "3.2.8": "같은 나라 연결납세그룹의 그룹내 거래 제거",
} as const;
export type Election = keyof typeof ELECTIONS;

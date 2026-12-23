/**
 * What the system suggests for a dividend of shares outside the group, or a gain on them, and what it rests on.
 * It only suggests: the person who enters the transaction chooses.
 */
import type { Holding } from "../shares.ts";

export type Subject = "dividend" | "gain";
/** partial: one part of a dividend is excluded, by the age of the shares. */
export type Treatment = "excluded" | "partial" | "included";
export interface Choice { treatment: Treatment; /** The part of the amount that leaves GloBE Income. */ excluded: number }
export interface Advice extends Omit<Choice, "treatment"> {
  /** Null: nothing can be suggested, and the basis says why. */
  treatment: Treatment | null;
  basis: string[];
}

export const TREATMENTS: Record<Subject, Partial<Record<Treatment, string>>> = {
  dividend: { excluded: "제외배당", partial: "일부만 제외배당", included: "포함배당" },
  gain: { excluded: "제외지분손익", included: "소득에 포함" },
};

const cents = (x: number) => Math.round(x * 100) / 100;
const count = (x: number) => x.toLocaleString("ko-KR", { maximumFractionDigits: 4 });
const percent = (x: number) => `${(x * 100).toLocaleString("ko-KR", { maximumFractionDigits: 2 })}%`;

export interface Facts {
  subject: Subject;
  /** Income positive. */
  amount: number;
  date: string;
  /** Null: nobody has said which shares. */
  security: { name: string; issued: number } | null;
  holding: Holding | null;
  /** Companies of the group that hold the shares on the date. */
  holders: { name: string; shares: number }[];
  /** The election to keep dividends of Portfolio Shareholdings in GloBE Income (3.2.1(b)). */
  includePortfolio: boolean;
  /** The election of the realisation method (3.2.5), under which a gain needs figures the holding does not give. */
  realisation: boolean;
}

export function advise(f: Facts): Advice {
  const none = (why: string): Advice => ({ treatment: null, excluded: 0, basis: [why] });
  if (!f.security) return none("어느 종목인지 몰라 제안할 수 없습니다.");
  if (!f.holding?.lots.length) return none(`${f.date}에 이 회사가 ${f.security.name}을(를) 보유한 기록이 없어 제안할 수 없습니다. 보유 주식에 취득과 처분을 기록해 주세요.`);
  const { groupShare, major, lots } = f.holding;
  const basis = [
    `그룹 지분율 ${percent(groupShare)}: ${f.holders.map((h) => `${h.name} ${count(h.shares)}주`).join(", ")}, 발행주식 ${count(f.security.issued)}주. 이 도구에 보유 기록이 있는 회사만 더했습니다.`,
  ];
  if (f.subject === "gain") {
    if (major) return { treatment: "excluded", excluded: f.amount, basis: [...basis, "10% 이상이므로 손익을 필라2 소득에서 뺍니다 (3.2.1(c))."] };
    if (f.realisation) return { treatment: null, excluded: 0, basis: [...basis, "10% 미만이라 제외지분손익은 아닙니다. 이 나라는 실현주의(3.2.5)를 선택해서, 보유 기록만으로는 제안할 수 없습니다."] };
    return { treatment: "included", excluded: 0, basis: [...basis, "10% 미만이므로 손익이 필라2 소득에 그대로 남습니다 (3.2.1(c))."] };
  }
  if (major) return { treatment: "excluded", excluded: f.amount, basis: [...basis, "10% 이상이므로 보유기간과 상관없이 제외배당입니다 (3.2.1(b))."] };
  if (f.includePortfolio) return { treatment: "included", excluded: 0, basis: [...basis, "10% 미만이고, 이 회사는 포트폴리오 배당을 소득에 포함하기로 선택했습니다 (3.2.1(b))."] };
  basis.push(`${f.date}까지의 보유기간: ${lots.map((l) => `${l.date} 취득 ${count(l.shares)}주는 ${l.long ? "1년 이상" : "1년 미만"}`).join(", ")}. 처분은 가장 최근에 취득한 주식부터 뺐습니다.`);
  const treatment: Treatment = f.holding.excluded === 1 ? "excluded" : f.holding.excluded === 0 ? "included" : "partial";
  basis.push(`10% 미만이면 1년 이상 보유한 주식의 배당만 제외합니다 (3.2.1(b)). 그 비율은 ${percent(f.holding.excluded)}입니다.`);
  return { treatment, excluded: cents(f.amount * f.holding.excluded), basis };
}

/** Whether what was chosen comes to another amount than the suggestion. Rounding to whole units is no difference. */
export const differs = (a: Advice, c: Choice) => a.treatment !== null && Math.abs(a.excluded - c.excluded) > 1;

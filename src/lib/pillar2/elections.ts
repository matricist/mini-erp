/** The elections of the Model Rules and the safe harbours, and the terms on which they are made and revoked. */

export type Scope = "jurisdiction" | "entity" | "group";
/** five: kept for five years, then until revoked. annual: made again each year. once: with the first return of the jurisdiction. */
export type Term = "five" | "annual" | "once";

export interface ElectionDef {
  article: string;
  name: string;
  scope: Scope;
  term: Term;
  /** false: the year is recorded for the return, but the calculation does not follow it by itself. */
  calculated: boolean;
  note: string;
}

export const ELECTIONS = {
  "3.2.2": { article: "3.2.2", name: "주식기준보상을 세무상 손금으로 계산", scope: "jurisdiction", term: "five", calculated: true, note: "회계 비용 대신 그 나라에서 손금으로 인정된 금액을 뺍니다." },
  "3.2.5": { article: "3.2.5", name: "공정가치·손상 손익을 실현될 때 인식", scope: "jurisdiction", term: "five", calculated: true, note: "평가손익을 소득에서 빼고, 처분할 때 한꺼번에 넣습니다." },
  "3.2.8": { article: "3.2.8", name: "같은 나라 연결납세그룹의 그룹내 거래 제거", scope: "jurisdiction", term: "five", calculated: true, note: "같은 나라 회사끼리의 미실현이익을 소득에서 뺍니다." },
  "4.3.2": { article: "4.3.2", name: "국경을 넘는 이연법인세 배분하지 않기", scope: "jurisdiction", term: "five", calculated: false, note: "다른 나라 회사로 옮길 이연법인세를 이전하지 않습니다." },
  "4.5": { article: "4.5", name: "글로벌최저한세 결손 선택", scope: "jurisdiction", term: "once", calculated: false, note: "이연법인세를 계산하는 대신 결손의 15%를 이월합니다. 그 나라가 들어간 첫 신고서에서만 고를 수 있습니다." },
  "3.2.6": { article: "3.2.6", name: "부동산 처분이익을 5년에 나누기", scope: "jurisdiction", term: "annual", calculated: false, note: "나눈 금액은 필라2 조정(GIR2016, GIR2411)으로 입력합니다." },
  "4.1.5": { article: "4.1.5", name: "음의 조세비용 이월", scope: "jurisdiction", term: "annual", calculated: true, note: "소득이 없는데 대상조세가 예상보다 더 음수일 때, 올해 추가세액을 내는 대신 다음 해 대상조세에서 뺍니다. 이월 잔액은 아직 다음 연도로 넘어가지 않습니다." },
  "4.6.1": { article: "4.6.1", name: "100만 유로 미만의 전기 세금 감소를 올해 반영", scope: "jurisdiction", term: "annual", calculated: false, note: "감소액은 필라2 조정(GIR2410)으로 입력합니다." },
  "5.3.1": { article: "5.3.1", name: "실질기반제외소득 적용하지 않기", scope: "jurisdiction", term: "annual", calculated: true, note: "인건비와 유형자산 자료를 모으지 않아도 되는 대신 추가세액이 늘 수 있습니다." },
  "7.3.1": { article: "7.3.1", name: "배당 과세제도의 간주배당세 반영", scope: "jurisdiction", term: "annual", calculated: false, note: "배당할 때 과세하는 나라에서 씁니다. 금액은 필라2 조정(GIR2414)으로 입력합니다." },
  tcsh: { article: "8.2", name: "전환기 국가별보고서 세이프하버", scope: "jurisdiction", term: "annual", calculated: true, note: "국가별보고서 숫자로 세 가지 시험 중 하나를 통과하면 추가세액이 0입니다." },
  "5.5.1": { article: "5.5.1", name: "소액 제외", scope: "jurisdiction", term: "annual", calculated: true, note: "3년 평균 매출이 1천만 유로 미만이고 평균 소득이 100만 유로 미만이면 추가세액이 0입니다." },
  "3.2.1b": { article: "3.2.1(b)", name: "포트폴리오 배당을 모두 소득에 포함", scope: "entity", term: "five", calculated: true, note: "10% 미만 주식의 보유기간을 따로 관리하지 않아도 되는 대신 소득이 늘어납니다." },
  "3.2.1c": { article: "3.2.1(c)", name: "지분투자 손익을 소득에 포함", scope: "entity", term: "five", calculated: false, note: "관련 손익과 세금은 필라2 조정(GIR2003, GIR2404)으로 입력합니다." },
  "3.2.1c-fx": { article: "3.2.1(c)", name: "지분투자 위험회피 외환손익을 소득에서 제외", scope: "entity", term: "five", calculated: false, note: "금액은 필라2 조정(GIR2003)으로 입력합니다." },
  "4.4.7": { article: "4.4.7", name: "5년 안에 내지 않을 이연법인세부채를 청구하지 않기", scope: "entity", term: "annual", calculated: false, note: "금액은 이연법인세 거래에서 발생 원인을 골라 입력합니다." },
  "1.5.3": { article: "1.5.3", name: "제외기업을 제외기업으로 보지 않기", scope: "entity", term: "five", calculated: true, note: "1.5.2에 따른 제외기업만 고를 수 있고, 고르면 필라2 계산에 넣습니다." },
  "7.5": { article: "7.5", name: "투자기업을 세무상 투과기업으로 보기", scope: "entity", term: "five", calculated: false, note: "투자기업의 소득을 투자자에게 배분합니다. 아직 계산하지 않습니다." },
  "7.6": { article: "7.6", name: "투자기업의 과세분배 방법", scope: "entity", term: "five", calculated: false, note: "투자기업이 분배할 때 투자자의 소득에 넣습니다. 아직 계산하지 않습니다." },
  "4.5.6": { article: "4.5.6", name: "투과기업인 최종모기업의 결손 선택", scope: "entity", term: "five", calculated: false, note: "투과기업인 최종모기업이 결손 선택을 할 때 씁니다. 아직 계산하지 않습니다." },
  nmce: { article: "8.2", name: "중요하지 않은 구성기업의 간이 계산", scope: "entity", term: "annual", calculated: false, note: "규모가 작아 연결에서 뺀 회사의 소득과 세금을 국가별보고서 숫자로 계산합니다. 아직 계산하지 않습니다." },
  "8.1.4": { article: "8.1.4", name: "전환기 간이 신고", scope: "jurisdiction", term: "annual", calculated: false, note: "회사별 대신 나라별 금액으로 신고합니다. 신고서를 만들 때 씁니다." },
  utprsh: { article: "8.2", name: "전환기 소득산입보완규칙 세이프하버", scope: "group", term: "annual", calculated: true, note: "최종모기업 나라의 명목 법인세율이 20% 이상이면, 2025년까지 그 나라의 추가세액에 소득산입보완규칙을 적용하지 않습니다." },
  sbs: { article: "8.2", name: "병행체계(Side-by-Side) 세이프하버", scope: "group", term: "annual", calculated: true, note: "2026년부터 최종모기업이 적격 병행체계 나라에 있으면 소득산입규칙과 소득산입보완규칙의 추가세액이 0입니다. 각국의 적격소재국추가세는 그대로 냅니다." },
} as const satisfies Record<string, ElectionDef>;
export type ElectionKey = keyof typeof ELECTIONS;
export const ELECTION_KEYS = Object.keys(ELECTIONS) as ElectionKey[];
export const definition = (key: ElectionKey): ElectionDef => ELECTIONS[key];

export interface Target { jurisdiction: string | null; entityId: number | null }
export interface ElectionRecord extends Target {
  id: number;
  election: ElectionKey;
  electionYear: number;
  revocationYear: number | null;
}
export const sameTarget = (a: Target, b: Target) => a.jurisdiction === b.jurisdiction && a.entityId === b.entityId;

export function inForce(r: ElectionRecord, year: number): boolean {
  if (definition(r.election).term === "annual") return r.electionYear === year;
  return r.electionYear <= year && (r.revocationYear === null || year < r.revocationYear);
}
/** Whether an election counts for a year. */
export const isElected = (records: ElectionRecord[], year: number, key: ElectionKey, target: Target) =>
  records.some((r) => r.election === key && sameTarget(r, target) && inForce(r, year));
/** The first year a five-year election can be revoked for: not its own year, nor the four after it. */
export const revocableFrom = (r: ElectionRecord) => (definition(r.election).term === "five" ? r.electionYear + 5 : r.electionYear + 1);

/** Why an election cannot be made for a year, or null. `earlier` holds the records of the same election and target. */
export function refusal(key: ElectionKey, earlier: ElectionRecord[], year: number): string | null {
  const { term } = definition(key);
  if (earlier.some((r) => inForce(r, year))) return "이미 선택되어 있습니다.";
  if (term === "once" && earlier.length) return "한 번만 고를 수 있어 취소한 뒤에는 다시 고를 수 없습니다.";
  if (term === "five") {
    // Not for the year of the revocation, nor the four after it.
    const revoked = earlier.flatMap((r) => (r.revocationYear !== null && year >= r.revocationYear && year <= r.revocationYear + 4 ? [r.revocationYear] : []));
    if (revoked.length) return `${revoked[0]}년에 취소했으므로 ${revoked[0] + 5}년부터 다시 고를 수 있습니다.`;
    const next = earlier.filter((r) => r.electionYear > year);
    if (next.length) return `${next[0].electionYear}년부터 이미 선택되어 있습니다.`;
  }
  return null;
}

/**
 * What happens where one amount carries more than one tag. Every pair that may stand together has a rule here with the
 * place it is taken from; a pair without one is not guessed at, but goes to accounting.
 */
export interface Overlap {
  /** Tags of the one side and of the other. */
  a: string[];
  b: string[];
  /** first: only a counts, for the whole amount or for the part it names. both: each changes something else. */
  result: "first" | "both";
  /** Only on these kinds of account. */
  roles?: string[];
  why: string;
  article: string;
  /** stated: the source says so. derived: it follows from what the articles do to the amount. */
  basis: "stated" | "derived";
  /** Where to read it: paragraphs are those of the Commentary as Pillar Two Portal numbers them. */
  source: string;
}

export const BASIS: Record<Overlap["basis"], string> = { stated: "규정에 명시", derived: "규정에서 이끌어 냄" };

const PORTAL = "https://www.pillartwoportal.com/wiki/full-etr", RULES = "https://www.oecd.org/taxation/tax-challenges-arising-from-digitalisation-of-the-economy-global-anti-base-erosion-model-rules-pillar-two_782bac33-en.html";
const [INCOME, TAXES, ALLOCATION, DEFERRED] = [`${PORTAL}/globe-income-adjustments`, `${PORTAL}/covered-taxes`, `${PORTAL}/tax-allocation`, `${PORTAL}/deferred-tax`];
const allocations = ["T21", "T22", "T23", "T24", "T28"], excluded = ["D01", "D02", "D03", "D04", "D05", "D06"];

export const OVERLAPS: Overlap[] = [
  // ---- income
  { a: ["I03"], b: ["I05"], result: "first", article: "3.2.1(c), 6.3", basis: "stated", source: `${INCOME} (주석 53~54, 63~65)`,
    why: "포트폴리오가 아닌 지분의 이전은 6.3의 조직재편이 아니라 제외지분손익으로 다룹니다" },
  { a: ["I03"], b: ["I15"], result: "first", article: "3.2.1(c), 3.2.5", basis: "derived", source: `${INCOME} (주석 47~49, 115~116)`,
    why: "지분의 공정가치 변동은 제외지분손익으로 이미 전액 빠지므로 실현주의가 바꿀 금액이 남지 않습니다" },
  // ---- income, payroll and the company they belong to
  { a: ["I10", "I12"], b: ["W01"], result: "both", article: "3.2.1(i), 3.2.2, 5.3.3", basis: "derived", source: RULES,
    why: "앞의 태그는 소득을, W01은 실질기반제외소득을 바꿉니다. 서로 다른 입력값이라 모두 적용합니다" },
  { a: ["I10", "I12", "P01"], b: ["N00"], roles: ["payroll"], result: "both", article: "5.3.3", basis: "derived", source: RULES,
    why: "소득은 앞의 태그대로 고치고, 급여는 적격 인건비에 넣지 않습니다" },
  { a: ["P01"], b: ["W01"], result: "both", article: "3.4, 5.3.6", basis: "stated", source: RULES, why: "고정사업장에 속하는 급여는 본점이 아니라 고정사업장의 적격 인건비입니다" },
  { a: ["P01"], b: ["I03", "I05", "I06", "I07", "I10", "I11", "I12", "I15", "I19"], result: "both", article: "1.3.2, 3.4", basis: "derived", source: RULES,
    why: "고정사업장은 본점과 별개의 구성기업이므로, 손익을 먼저 고정사업장으로 옮기고 조정도 고정사업장의 소득에서 합니다" },
  // ---- current tax
  { a: ["T03"], b: ["T02"], result: "first", article: "4.1.3(a), 4.3.2(e)", basis: "stated", source: `${TAXES} (주석 11)`,
    why: "그룹사 배당에 대한 세금은 받은 회사에서 빼고 지급한 회사의 대상조세로 옮깁니다. 태그 금액으로 일부만 옮기면 남은 금액은 T02대로 뺍니다" },
  { a: ["T02"], b: allocations, result: "both", article: "4.1.3(a), 4.3.2", basis: "stated", source: `${ALLOCATION} (주석 52.27~52.29)`,
    why: "먼저 상대 회사로 옮기고, 필라2 소득에서 빠지는 소득에 대한 세금이므로 받은 회사에서 다시 뺍니다" },
  { a: ["T02"], b: ["T05", "T06"], result: "first", article: "4.1.3, 4.1.4", basis: "derived", source: `${TAXES} (주석 18)`,
    why: "같은 세금은 한 번만 셉니다. 제외소득에 대한 세금은 나중에 내더라도 대상조세가 되지 않으므로 T02로 뺍니다" },
  { a: ["T05"], b: ["T06"], result: "first", article: "4.1.3(d), 4.1.3(e), 4.1.4", basis: "derived", source: `${TAXES} (주석 16~18)`,
    why: "같은 세금은 한 번만 뺍니다. 불확실한 세무처리는 3년이 지난 뒤에 내도 다시 더할 수 있으므로 T05로 뺍니다" },
  { a: ["T05", "T06"], b: ["T03", ...allocations], result: "first", article: "4.1.3(d), 4.1.3(e), 4.3.2", basis: "derived", source: `${ALLOCATION} (주석 52.13~52.15, 52.27~52.29)`,
    why: "불확실하거나 3년 안에 내지 않을 세금은 옮긴 뒤에도 대상조세가 아니므로 옮기지 않고 뺍니다" },
  // ---- deferred tax
  { a: ["D10"], b: ["D00"], result: "first", article: "4.4.1, 4.4.3", basis: "stated", source: `${DEFERRED} (주석 87)`, why: "글로벌최저한세 결손에서 생긴 자산에는 15%보다 낮아도 다시 계산하는 4.4.3이 적용됩니다" },
  { a: ["D01", "D02", "D03", "D04", "D05", "D08", "D09"], b: ["D00", "D10"], result: "first", article: "4.4.1, 4.4.2", basis: "stated", source: DEFERRED, why: "전액 빠지는 이연법인세이므로 15%로 다시 계산할 금액이 남지 않습니다" },
  { a: ["D06"], b: ["D00"], result: "first", article: "4.4.1(e)", basis: "stated", source: DEFERRED, why: "세액공제의 이연법인세는 전액 빠지므로 15%로 다시 계산할 금액이 남지 않습니다" },
  ...excluded.slice(0, -1).map((x, i): Overlap => ({ a: [x], b: excluded.slice(i + 1), result: "first", article: "4.1.4, 4.4.1(a)~(e)", basis: "derived", source: DEFERRED,
    why: "4.4.1의 제외는 모두 같은 금액을 전액 빼므로 한 번만 빼고, 규정에 먼저 나오는 항목으로 신고합니다" })),
];

const between = (x: string, y: string, role: string | null) => OVERLAPS.find((o) => (!o.roles || !role || o.roles.includes(role)) && ((o.a.includes(x) && o.b.includes(y)) || (o.a.includes(y) && o.b.includes(x))));

export interface Resolution {
  /** The tags that count. */
  apply: string[];
  /** How each pair was settled. */
  notes: { tags: [string, string]; result: Overlap["result"]; rule: Overlap }[];
  /** The pair nobody has a rule for. */
  clash: [string, string] | null;
}
/** Which tags of one amount count. role: null leaves out what depends on the account. */
export function resolve(codes: string[], role: string | null): Resolution {
  const notes: Resolution["notes"] = [], out = new Set<string>();
  codes.forEach((x, i) => codes.slice(i + 1).forEach((y) => {
    const rule = between(x, y, role);
    if (!rule) return;
    const [first, second] = rule.a.includes(x) ? [x, y] : [y, x];
    notes.push({ tags: [first, second], result: rule.result, rule });
    if (rule.result === "first") out.add(second);
  }));
  const apply = codes.filter((c) => !out.has(c));
  // Three tags can each give way to the next; then none is left, and nothing says which one counts.
  if (!apply.length && codes.length) return { apply: codes, notes: [], clash: [codes[0], codes[1]] };
  for (const [i, x] of apply.entries()) for (const y of apply.slice(i + 1)) if (!between(x, y, role)) return { apply, notes, clash: [x, y] };
  return { apply, notes, clash: null };
}

/** One settled pair in a sentence, for the screens. */
export function told({ tags: [first, second], result, rule }: Resolution["notes"][number]): string {
  return `${result === "both" ? `${first}, ${second} 모두 적용` : `${second}보다 ${first} 우선`} (${rule.article}). ${rule.why}.`;
}

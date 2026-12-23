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
  /** Where to read it. Paragraphs are those of the OECD Consolidated Commentary of 2026, counted within its chapters. */
  source: string;
}

export const BASIS: Record<Overlap["basis"], string> = { stated: "Stated in the rules", derived: "Derived from the rules" };

const COMMENTARY = "https://doi.org/10.1787/4377e89f-en", RULES = "https://www.oecd.org/taxation/tax-challenges-arising-from-digitalisation-of-the-economy-global-anti-base-erosion-model-rules-pillar-two_782bac33-en.html";
const c = (place: string) => `${COMMENTARY} (Commentary, ${place})`;
const allocations = ["T21", "T22", "T23", "T24", "T28"], excluded = ["D01", "D02", "D03", "D04", "D05", "D06"];

export const OVERLAPS: Overlap[] = [
  // ---- income
  { a: ["I03"], b: ["I05"], result: "first", article: "3.2.1(c), 6.3", basis: "stated", source: c("Chapter 3, para. 53 and 65"),
    why: "The transfer of an interest that is not a Portfolio Shareholding is an Excluded Equity Gain or Loss, not a GloBE Reorganisation under Article 6.3" },
  { a: ["I03"], b: ["I15"], result: "first", article: "3.2.1(c), 3.2.5", basis: "derived", source: c("Chapter 3, para. 49 and 116"),
    why: "A fair value change of an interest has already left income in full as Excluded Equity Gain or Loss, so the realisation method has nothing left to change" },
  // ---- income, payroll and the company they belong to
  { a: ["I10", "I12"], b: ["W01"], result: "both", article: "3.2.1(i), 3.2.2, 5.3.3", basis: "derived", source: RULES,
    why: "The first tag changes income and W01 the Substance-based Income Exclusion. They are different inputs, so both count" },
  { a: ["I10", "I12", "P01"], b: ["N00"], roles: ["payroll"], result: "both", article: "5.3.3", basis: "derived", source: RULES,
    why: "Income is adjusted by the first tag, and the payroll is left out of Eligible Payroll Costs" },
  { a: ["P01"], b: ["W01"], result: "both", article: "3.4, 5.3.6", basis: "stated", source: RULES, why: "Payroll that belongs to a Permanent Establishment is an Eligible Payroll Cost there and not of the Main Entity" },
  { a: ["P01"], b: ["I03", "I05", "I06", "I07", "I10", "I11", "I12", "I15", "I19"], result: "both", article: "1.3.2, 3.4", basis: "derived", source: RULES,
    why: "A Permanent Establishment is a Constituent Entity of its own, so the income moves there first and is adjusted there" },
  // ---- current tax
  { a: ["T03"], b: ["T02"], result: "first", article: "4.1.3(a), 4.3.2(e)", basis: "stated", source: c("Chapter 4, para. 11"),
    why: "Tax on a dividend from a group company leaves the recipient and moves to the Covered Taxes of the distributing company. Where the tag amount moves only a part, the rest is taken out as T02 says" },
  { a: ["T02"], b: allocations, result: "both", article: "4.1.3(a), 4.3.2", basis: "stated", source: c("Chapter 4, para. 52.29"),
    why: "The tax moves to the other company first, and is taken out there because it is on income excluded from GloBE Income" },
  { a: ["T02"], b: ["T05", "T06"], result: "first", article: "4.1.3, 4.1.4", basis: "derived", source: c("Chapter 4, para. 7 and 18"),
    why: "The same tax counts once. Tax on excluded income never becomes a Covered Tax, even when paid later, so T02 takes it out" },
  { a: ["T05"], b: ["T06"], result: "first", article: "4.1.3(d), 4.1.3(e), 4.1.4", basis: "derived", source: c("Chapter 4, para. 16 to 18"),
    why: "The same tax is taken out once. Tax on an uncertain position can be added back when paid, even after three years, so T05 takes it out" },
  { a: ["T05", "T06"], b: ["T03", ...allocations], result: "first", article: "4.1.3(d), 4.1.3(e), 4.3.2", basis: "derived", source: c("Chapter 4, para. 52.15 and 52.29"),
    why: "Tax that is uncertain or not paid within three years would not be a Covered Tax after the move either, so it is taken out and not moved" },
  // ---- deferred tax
  { a: ["D10"], b: ["D00"], result: "first", article: "4.4.1, 4.4.3", basis: "stated", source: c("Chapter 4, para. 87"), why: "Article 4.4.3 applies to an asset attributable to a GloBE Loss: it is recast to 15% from below as well" },
  { a: ["D01", "D02", "D03", "D04", "D05", "D08", "D09"], b: ["D00", "D10"], result: "first", article: "4.4.1, 4.4.2", basis: "stated", source: c("Chapter 4, para. 72 to 79 and 83"), why: "This deferred tax is excluded in full, so nothing is left to recast at 15%" },
  { a: ["D06"], b: ["D00"], result: "first", article: "4.4.1(e)", basis: "stated", source: c("Chapter 4, para. 80 to 82"), why: "Deferred tax on tax credits is excluded in full, so nothing is left to recast at 15%" },
  ...excluded.slice(0, -1).map((x, i): Overlap => ({ a: [x], b: excluded.slice(i + 1), result: "first", article: "4.1.4, 4.4.1(a)~(e)", basis: "derived", source: c("Chapter 4, para. 18 and 72 to 82"),
    why: "The exclusions of Article 4.4.1 each take out the same amount in full. It is taken out once, and reported under the one that comes first in the article" })),
];

const between = (x: string, y: string, role: string | null) => OVERLAPS.find((o) => (!o.roles || !role || o.roles.includes(role)) && ((o.a.includes(x) && o.b.includes(y)) || (o.a.includes(y) && o.b.includes(x))));

export interface Resolution {
  /** The tags that count. */
  apply: string[];
  /** How each pair was settled. */
  notes: { tags: [string, string]; result: Overlap["result"]; rule: Overlap }[];
  /** The pair nobody has a rule for. */
  clash: [string, string] | null;
  /** Every pair has a rule, but each tag gives way to another, so none is left. */
  circle?: boolean;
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
  if (!apply.length && codes.length) return { apply: codes, notes: [], clash: [codes[0], codes[1]], circle: true };
  for (const [i, x] of apply.entries()) for (const y of apply.slice(i + 1)) if (!between(x, y, role)) return { apply, notes, clash: [x, y] };
  return { apply, notes, clash: null };
}

/** One settled pair in a sentence, for the screens. */
export function told({ tags: [first, second], result, rule }: Resolution["notes"][number]): string {
  return `${result === "both" ? `${first} and ${second} both count` : `${first} prevails over ${second}`} (${rule.article}). ${rule.why}.`;
}

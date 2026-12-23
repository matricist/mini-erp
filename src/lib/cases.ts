/**
 * Case studies: small invented groups in the form of the input, each in a few variants that differ in one fact. A case holds
 * no results. The page runs the engine on every variant, and tests/cases.test.ts compares it with figures worked out by hand.
 */
import { ACCOUNTS } from "./accounts.ts";
import type { Book, Cell, Row } from "./erp/read.ts";
import { type SheetKind, sheetOf } from "./erp/spec.ts";

export interface Variant { label: string; book: Book }
export interface Case {
  id: string;
  part: "Structure" | "Tags";
  title: string;
  /** The question, for the list and the head of the page. */
  question: string;
  facts: string;
  variants: Variant[];
  why: string[];
  /** Where the rules are silent, surprising or open to more than one reading. */
  look: string[];
  /** What the engine leaves to a person here. */
  engine?: string;
  sources: string[];
}

const YEAR = 2025, MILLION = 1_000_000;
type Cells = Record<string, Cell | undefined>;
const sheet = (kind: SheetKind, list: Cells[]): Row[] => {
  const keys = sheetOf(kind).columns.map((c) => c.key);
  return list.map((cells, i) => ({ row: i + 3, cells: Object.fromEntries(keys.map((k) => [k, cells[k] ?? null])) }));
};

/** Rules in force in 2025, as far as the sources of the engine tell. A case that assumes others says so. */
const COUNTRIES: Record<string, Cells> = {
  DE: { name: "Germany", iir: "yes", qutpr: "yes", qdmtt: "yes" }, HU: { name: "Hungary", iir: "yes", qutpr: "yes", qdmtt: "yes" }, KR: { name: "Korea", iir: "yes", qutpr: "yes" },
  JP: { name: "Japan", iir: "yes" }, KY: { name: "Cayman Islands" }, NL: { name: "Netherlands", iir: "yes", qutpr: "yes", qdmtt: "yes" }, PH: { name: "Philippines" }, RS: { name: "Serbia" }, US: { name: "United States" },
};
type Company = [code: string, name: string, country: string, more?: { by?: string; kind?: string; equity?: boolean; employees?: number }];
/** In millions, debit positive. */
type Amount = [account: string, amount: number, more?: { tag?: string; base?: number; rate?: number; with?: string; opening?: number }];
interface Group {
  companies: Company[];
  holdings: [holder: string, company: string, ratio: number][];
  books: Record<string, Amount[]>;
  countries?: Record<string, Cells>;
  elections?: Cells[];
  settings?: Cells;
}
function group(name: string, g: Group): Book {
  const settings: Cells = { group_name: name, year: YEAR, currency: "EUR", accounting_standard: "IFRS", eur_rate: 1, doc_type_indic: "OECD11", ...g.settings };
  const balances = g.companies.flatMap(([company]) => {
    const rows = (g.books[company] ?? []).map(([account, amount, m = {}]): Cells => ({
      company, year: YEAR, account, partner: m.with, code: m.tag, rate: m.rate, base: m.base === undefined ? null : m.base * MILLION,
      opening: m.opening === undefined ? null : m.opening * MILLION, closing: ((m.opening ?? 0) + amount) * MILLION, name: ACCOUNTS.find((a) => a.code === account)!.name,
    }));
    const left = (k: "opening" | "closing") => -rows.reduce((s, r) => s + Number(r[k] ?? 0), 0) || 0;
    return [...rows, { company, year: YEAR, account: "1010", opening: left("opening"), closing: left("closing"), name: "Cash and cash equivalents" }];
  });
  return {
    settings: sheet("settings", Object.entries(settings).map(([field, value]) => ({ field, value }))),
    companies: sheet("companies", g.companies.map(([company, title, country, m = {}]) => ({ company, name: title, country, currency: "EUR", controller: m.by, method: m.equity ? "EQUITY" : null, kind: m.kind, employees: m.employees, excludedType: m.kind?.includes("EXCLUDED") ? "GIR1008" : null }))),
    holdings: sheet("holdings", g.holdings.map(([holder, company, ratio]) => ({ holder, company, ratio }))),
    countries: sheet("countries", [...new Set(g.companies.map((c) => c[2]))].map((country) => ({ country, ...COUNTRIES[country], ...g.countries?.[country] }))),
    accounts: sheet("accounts", ACCOUNTS.map((a) => ({ account: a.code, name: a.name, target: a.code }))),
    balances: sheet("balances", balances),
    ...(g.elections && { elections: sheet("elections", g.elections.map((e) => ({ from: YEAR, ...e }))) }),
  };
}
const earns = (income: number, tax = 0): Amount[] => [["4010", -income], ...(tax ? [["5910", tax] as Amount] : [])];
const commentary = (chapter: string, para: string) => `OECD Consolidated Commentary 2026, ${chapter}, para. ${para}`;
const rules = (articles: string) => `OECD Model Rules, ${articles}`;

// ---------------------------------------------------------------- structure
const popeGroup = (ratio: number, iir = true) => group("Minority in the holding", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["H", "Holding", "NL", { by: "P" }], ["S", "Island Sub", "KY", { by: "H" }]],
  holdings: [["P", "H", ratio], ["OUTSIDE", "H", 100 - ratio], ["H", "S", 100]],
  books: { S: earns(100) },
  ...(!iir && { countries: { NL: { iir: "no", qutpr: "no", qdmtt: "no" } } }),
});
const crossGroup = (held: boolean) => group("Shares held in a circle", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["A", "Holding A", "NL", { by: "P" }], ["B", "Company B", "US", { by: "A" }], ["S", "Island Sub", "KY", { by: "A" }]],
  holdings: [["P", "A", held ? 72 : 82], ...(held ? [["B", "A", 10] as [string, string, number]] : []), ["OUTSIDE", "A", 18], ["A", "B", 80], ["OUTSIDE", "B", 20], ["A", "S", 100]],
  books: { S: earns(100) },
});
const directGroup = (direct: number, tangible = true) => group("One percent held directly", {
  companies: [["P", "Parent", "US", { kind: "UPE" }], ["H", "Holding", "NL", { by: "P", employees: 50 }], ["S", "Island Sub", "KY", { by: "H" }]],
  holdings: [["P", "H", 100], ["H", "S", 80 - direct], ...(direct ? [["P", "S", direct] as [string, string, number]] : []), ["OUTSIDE", "S", 20]],
  books: { H: tangible ? [["1400", 0, { opening: 10 }]] : [], S: earns(100) },
});
const mocGroup = (ratio: number, taxes: [partly: number, wholly: number]) => group("Thirty or thirty-one percent", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["M", "Partly owned", "PH", { by: "P" }], ["W", "Wholly owned", "PH", { by: "P" }]],
  holdings: [["P", "M", ratio], ["OUTSIDE", "M", 100 - ratio], ["P", "W", 100]],
  books: { M: earns(100, taxes[0]), W: earns(100, taxes[1]) },
});
const jvGroup = (ratio: number, more: Company[3]) => group("Half of a company", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["J", "Half-owned", "PH", more], ["W", "Wholly owned", "PH", { by: "P" }]],
  holdings: [["P", "J", ratio], ["OUTSIDE", "J", 100 - ratio], ["P", "W", 100]],
  books: { J: earns(100, 5), W: earns(100, 25) },
});
const homeGroup = (o: Partial<Group> = {}) => group("Low tax at home", {
  companies: [["P", "Parent", "KR", { kind: "UPE", employees: 900 }], ["G", "Germany Sub", "DE", { by: "P", employees: 100 }]],
  holdings: [["P", "G", 100]],
  books: { P: [...earns(100, 10), ["1400", 0, { opening: 70 }]], G: [...earns(100, 30), ["1400", 0, { opening: 30 }]] },
  ...o, elections: [{ election: "5.3.1", country: "KR" }, ...(o.elections ?? [])],
});
const returnGroup = (through: boolean, o: Partial<Group> = {}) => group("Out and back again", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["J", "Japan Holding", "JP", { by: "P" }], ["S", "Korea Sub", "KR", { by: through ? "J" : "P", employees: 100 }]],
  holdings: [["P", "J", 100], [through ? "J" : "P", "S", 100]],
  books: { S: [...earns(100, 5), ["1400", 0, { opening: 10 }]] },
  ...o, elections: [{ election: "5.3.1", country: "KR" }, ...(o.elections ?? [])],
});
const utprHarbour: Partial<Group> = { elections: [{ election: "utprsh" }], settings: { upe_tax_rate: 24 } };

// ---------------------------------------------------------------- tags
const dividendGroup = (tag?: string, base?: number) => group("Tax on a dividend", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["S", "Manila Sub", "PH", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { P: [...earns(100, 24), ["4020", -80, { with: "S" }], ["5910", 12, { with: "S", tag, base }]], S: [...earns(100, 5), ["3030", 80]] },
});
const branchGroup = (income: boolean, local: boolean, home: boolean) => group("A branch in the books", {
  companies: [["P", "Main Entity", "KR", { kind: "UPE" }], ["E", "Manila Branch", "PH", { by: "P", kind: "PE" }]],
  holdings: [["P", "E", 100]],
  books: { P: [["4010", -200], ["5910", 40], ["4010", -100, income ? { with: "E", tag: "P01" } : {}], ["5910", 12, local ? { with: "E", tag: "T21" } : {}], ["5910", 8, home ? { with: "E", tag: "T21" } : {}]] },
});
const gainGroup = (gain: Amount[2], tax?: string) => group("Shares in a reorganisation", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["S", "Manila Sub", "PH", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { S: [...earns(100, 16), ["4050", -100, gain], ["5910", 2, { tag: tax }]] },
});
const lossAssetGroup = (tag?: string) => group("A loss at nine percent", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["S", "Budapest Sub", "HU", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { S: [["1600", -9, { opening: 9 }], ["4010", -100], ["5920", 9, { tag, rate: tag ? 9 : undefined }]] },
});
const optionGroup = (tag: string, elected: boolean) => group("Share options", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["S", "Manila Sub", "PH", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { S: [...earns(300, 19.6), ["5110", 100, { tag, base: 160 }]] },
  ...(elected && { elections: [{ election: "3.2.2", country: "PH" }] }),
});
const lossGroup = (asset: number, elected = false) => group("Top-up Tax on a loss", {
  companies: [["P", "Parent", "KR", { kind: "UPE" }], ["S", "Belgrade Lab", "RS", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { S: [["5130", 100], ["5920", -asset, { tag: "D10", rate: 15 }]] },
  ...(elected && { elections: [{ election: "4.1.5", country: "RS" }] }),
});

export const CASES: Case[] = [
  {
    id: "minority-in-the-holding", part: "Structure", title: "One more percent of minority owners",
    question: "The parent sells one more percent of a holding company. Why does the group pay more tax and not less?",
    facts: "Island Sub earns 100 million without tax, so its Top-up Tax is 15 million. It belongs to a holding company that has owners outside the group.",
    variants: [{ label: "Outside owners hold 20%", book: popeGroup(80) }, { label: "Outside owners hold 21%", book: popeGroup(79) }, { label: "21%, and the holding's jurisdiction has no IIR", book: popeGroup(79, false) }],
    why: [
      "At exactly 20% the holding is an Intermediate Parent Entity. The parent has priority and pays on its own share of 80%. The part of the outside owners is not charged.",
      "Above 20% the holding becomes a Partially-Owned Parent Entity. It applies the IIR before the parent, on everything it owns, which is the whole of Island Sub. The parent's share is then reduced by what the holding has paid.",
      "The rule works only where the holding is located in a jurisdiction with an IIR. Without one, the parent pays on its share again and the part of the outside owners stays free.",
    ],
    look: ["The limit is a cliff. One percent of the shares moves the charge from 80% to 100% of the Top-up Tax, and the holding, not the parent, pays it. Shareholders of the holding bear part of a tax that did not exist for them at 20%."],
    sources: [rules("Articles 2.1.3, 2.1.4 and 2.3, and Article 10.1, Partially-Owned Parent Entity"), commentary("Chapter 2", "7 to 9 and 21")],
  },
  {
    id: "shares-held-in-a-circle", part: "Structure", title: "Shares held in a circle",
    question: "Outside owners hold 18% of the holding in both variants. Why is it a Partially-Owned Parent Entity in one of them?",
    facts: "Holding A owns Island Sub, whose Top-up Tax is 15 million, and 80% of Company B. In the second variant Company B holds 10% of Holding A, so the two companies own each other. The chart draws control. Point at Holding A or tap it to see this interest as well.",
    variants: [{ label: "No shares held back", book: crossGroup(false) }, { label: "Company B holds 10% of Holding A", book: crossGroup(true) }],
    why: [
      "The limit of 20% counts interests held directly or indirectly by persons outside the group. Outside owners also hold 20% of Company B, and through it a part of Holding A.",
      "The first round adds 20% of 10%, which gives exactly 20.0% and would not pass the limit. But what Company B holds in Holding A leads back to Company B again. The engine follows the circle to its end: 20% divided by (1 − 80% × 10%) is 21.7%.",
      "So the limit is passed by the circle alone, and Holding A pays the whole Top-up Tax in place of the parent's 82%.",
    ],
    look: ["We found no paragraph of the Commentary on companies that hold each other. Following the circle to its end is the reading of the model behind this engine. Stopping after the first round would leave the parent as the only payer."],
    sources: [rules("Article 10.1, Partially-Owned Parent Entity, paragraph (b)"), "OECD Pillar Two DX model, Taxing Rights Model, Ownership Interest"],
  },
  {
    id: "one-percent-held-directly", part: "Structure", title: "One percent held directly by the parent",
    question: "The parent takes 1% of the low-taxed company out of the holding. Why does this bring the whole share of outside owners into charge?",
    facts: "The parent is in a jurisdiction without an IIR. The Dutch holding applies one, and the Netherlands has a UTPR as well. The group owns 80% of Island Sub in every variant, and outside owners 20%.",
    variants: [
      { label: "The holding owns all 80%", book: directGroup(0) }, { label: "The holding owns 79%, the parent 1%", book: directGroup(1) },
      { label: "The same, but no tangible assets in a UTPR jurisdiction", book: directGroup(1, false) },
    ],
    why: [
      "Where Parent Entities under a Qualified IIR hold all of the parent's interest, Article 2.5.2 sets the UTPR amount to zero. The part of the outside owners is left alone.",
      "With 1% held past the holding, Article 2.5.2 no longer applies. Article 2.5.3 takes the full Top-up Tax and deducts only what the IIR has charged. What is left holds the 1% of the parent and the 20% of the outside owners.",
      "The Commentary says that this is meant to keep the rule simple, and accepts a higher tax than an IIR at the parent would give.",
    ],
    look: [
      "The step from 80% to 79% raises the tax by a quarter. In a real group such a small direct interest can be a leftover of history that nobody looks at.",
      "The third variant finds a gap in a formula. Half of the UTPR key is the share of tangible assets. If no UTPR jurisdiction has any, that half is zero divided by zero. The rules do not say what then happens. The engine counts it as zero, so half of the UTPR amount is not attributed to anybody.",
    ],
    sources: [rules("Articles 2.5.2, 2.5.3 and 2.6.1"), commentary("Chapter 2", "72 to 78 and 83")],
  },
  {
    id: "thirty-or-thirty-one-percent", part: "Structure", title: "Thirty or thirty-one percent",
    question: "Two companies in one jurisdiction average exactly 15%. When does the average stop helping?",
    facts: "The parent controls a company of which it owns 30% or 31%, and owns another in the same jurisdiction in full. One pays 5% tax and the other 25%, on the same income of 100 million.",
    variants: [
      { label: "31% held, taxed at 5%", book: mocGroup(31, [5, 25]) }, { label: "30% held, taxed at 5%", book: mocGroup(30, [5, 25]) }, { label: "30% held, taxed at 25%", book: mocGroup(30, [25, 5]) },
    ],
    why: [
      "At 30% or less, a controlled company is a Minority-Owned Constituent Entity. Its ETR is calculated on its own, and its income and taxes leave the average of the jurisdiction.",
      "At 31% both companies are in one average of 15%, and there is no Top-up Tax. At 30% the one taxed at 5% has a Top-up Tax of 10 million. The parent pays its share of 30% of it.",
      "In the third variant the high tax is in the partly owned company. It can no longer protect the other one, which the parent owns in full. So the parent pays all of the 10 million.",
    ],
    look: ["The rule is there to protect outside owners from the low tax of other companies. Its effect on the parent depends on which side has the low tax. The same percent costs 3 million in one variant and 10 million in the other."],
    sources: [rules("Article 5.6.2 and Article 10.1, Minority-Owned Constituent Entity"), commentary("Chapter 5", "97, 102 and 106")],
  },
  {
    id: "half-of-a-company", part: "Structure", title: "Four ways to hold half of a company",
    question: "The income, the tax and almost the percentage are the same. What does the accounting method decide?",
    facts: "A half-owned company pays 5% tax on 100 million. A wholly owned company in the same jurisdiction pays 25% on 100 million.",
    variants: [
      { label: "50%, controlled and consolidated", book: jvGroup(50, { by: "P" }) }, { label: "50%, equity method", book: jvGroup(50, { equity: true }) },
      { label: "49%, equity method", book: jvGroup(49, { equity: true }) }, { label: "50%, equity method, but not a Joint Venture by definition", book: jvGroup(50, { equity: true, kind: "NOT_JV" }) },
    ],
    why: [
      "Consolidated line by line, the company is a Constituent Entity and shares one average of 15% with the other. There is no Top-up Tax.",
      "Under the equity method with 50% or more it is a Joint Venture. It is calculated as if it were a group of its own, so the 25% of the other company does not help. The parent pays its half of the 10 million.",
      "With 49% it is outside the rules altogether.",
      "Paragraphs (a) to (d) of the definition take some companies out even at 50%, such as an Excluded Entity, or the parent of another group under the GloBE Rules.",
    ],
    look: ["Control and percentage lead in opposite directions. More control removes the tax here, and one percent less ownership removes it too. Only the case in the middle is charged."],
    engine: "The engine cannot see from the books whether paragraphs (a), (c) or (d) apply. Somebody has to say so with the kind NOT_JV in the sheet Control. An Excluded Entity is recognised without it.",
    sources: [rules("Article 6.4.1 and Article 10.1, Joint Venture"), commentary("Chapter 6", "85 to 91")],
  },
  {
    id: "low-tax-at-home", part: "Structure", title: "The parent itself has low tax",
    question: "The parent applies a Qualified IIR. Can its own income still be charged elsewhere?",
    facts: "The Korean parent pays 10% on its own 100 million. Its only subsidiary is in Germany and is taxed at 30%. The Substance-based Income Exclusion is waived for Korea (Article 5.3.1), to keep the figures round.",
    variants: [
      { label: "No election", book: homeGroup() },
      { label: "Transitional UTPR Safe Harbour elected", book: homeGroup(utprHarbour) },
      { label: "Assumed: Korea already has a QDMTT", book: homeGroup({ countries: { KR: { qdmtt: "yes" } } }) },
    ],
    why: [
      "The IIR of the Model Rules looks only at companies in other jurisdictions. For the parent's own low-taxed income nobody applies an IIR, so its Top-up Tax goes to the UTPR.",
      "It is divided among all UTPR jurisdictions by employees and tangible assets. Here Germany receives a part because the group has a subsidiary there, and Korea receives the rest itself.",
      "The Transitional UTPR Safe Harbour sets the amount to zero for years beginning by the end of 2025 where the nominal rate is at least 20%. A QDMTT keeps the whole tax at home.",
    ],
    look: ["The safe harbour looks at the nominal rate and not at the effective one. A parent with a nominal rate of 24% and an effective one of 10% passes it."],
    sources: [rules("Articles 2.1.6, 2.5.1 and 2.6.1"), commentary("Chapter 2", "76 and 86"), commentary("Annex A, Chapter 4", "4 and 5")],
  },
  {
    id: "out-and-back-again", part: "Structure", title: "Korea, Japan and Korea again",
    question: "A Korean parent holds a Korean company through Japan. Who pays for its low tax, if the Korean IIR does not look at Korea?",
    facts: "Korea Sub pays 5% on 100 million, so its Top-up Tax is 10 million. The parent applies a Qualified IIR, and so does the holding in Japan. Neither IIR covers companies in its own jurisdiction. In 2025 Korea has a UTPR and Japan has none yet. The Substance-based Income Exclusion is waived for Korea (Article 5.3.1), to keep the figures round.",
    variants: [
      { label: "The parent holds Korea Sub directly", book: returnGroup(false) },
      { label: "Directly, with the Transitional UTPR Safe Harbour", book: returnGroup(false, utprHarbour) },
      { label: "Japan Holding holds Korea Sub", book: returnGroup(true) },
      { label: "Through Japan, with the Transitional UTPR Safe Harbour", book: returnGroup(true, utprHarbour) },
      { label: "Through Japan, assumed: Korea already has a QDMTT", book: returnGroup(true, { countries: { KR: { qdmtt: "yes" } } }) },
    ],
    why: [
      "Article 2.1.6 limits an IIR to companies outside the jurisdiction of the Parent Entity. The parent therefore pays nothing for Korea Sub. Held directly, Korea Sub is left to the UTPR, and here Korea is the only UTPR jurisdiction.",
      "For Japan Holding, Korea Sub is a foreign company. It is an Intermediate Parent Entity, and nobody above it is charged for Korea Sub. So it applies the IIR and pays the whole 10 million, although the parent applies a Qualified IIR for all other jurisdictions.",
      "The Transitional UTPR Safe Harbour sets only the UTPR to zero. It takes away the tax where the parent holds Korea Sub directly, and changes nothing where Japan charges it under the IIR.",
      "A QDMTT in Korea comes before both. The tax stays in Korea and nothing is left for Japan.",
    ],
    look: [
      "Article 2.1.3(a) switches off the Intermediate Parent Entity if the parent \"is required to apply a Qualified IIR for that Fiscal Year\". It does not say for which company. Read word for word, the Korean IIR would switch off the Japanese one here too, and the 10 million would go to the UTPR, or to nobody under the safe harbour.",
      "The engine decides company by company: a parent has priority only for a company it is itself charged for. The purpose given in the Commentary supports this, since the priority is there to prevent double taxation and here there is none. But Article 2.5.2 says \"with respect to that Low-Taxed Constituent Entity\" and Article 2.1.3 does not, and we found no example in the Commentary that settles it.",
    ],
    sources: [rules("Articles 2.1.2, 2.1.3, 2.1.6, 2.5.1 and 2.5.2"), commentary("Chapter 2", "10, 17, 18, 24 and 73 to 76"), commentary("Annex A, Chapter 4", "4 and 5"), "OECD Pillar Two DX model, Taxing Rights Model, IIR Payability", "Pillar Two Portal, Japan and Korea (rules in force)"],
  },
  {
    id: "tax-on-a-dividend", part: "Tags", title: "Two tags on the tax on a dividend",
    question: "The dividend is excluded from income. Does its withholding tax disappear with it, or does it count somewhere else?",
    facts: "Manila Sub pays 5% tax on 100 million and distributes 80 million. The parent bears 12 million of withholding tax on the dividend, in its own books.",
    variants: [
      { label: "No tag", book: dividendGroup() }, { label: "T02", book: dividendGroup("T02") }, { label: "T02 and T03", book: dividendGroup("T02 T03") }, { label: "T02 and T03, 8 million to move", book: dividendGroup("T02 T03", 8) },
    ],
    why: [
      "Both tags describe the tax correctly. T02 says that it is on excluded income, and T03 that it is on the distribution of a group company.",
      "T03 prevails. The tax leaves the parent and counts for the company that paid the dividend, because that company's income was taxed when it was earned. Manila Sub rises from 5% to 17%, and no Top-up Tax is left.",
      "With T02 alone the tax leaves the parent and arrives nowhere, which costs 10 million of Top-up Tax.",
      "Where a tag amount moves only a part, the rest is still tax on excluded income. T02 then takes it out.",
    ],
    look: ["The tax moves to the company that paid the dividend and not to the one that earned the income. In a chain of holdings it can stop at a holding company, where it helps nobody. The Commentary knows this and accepts it, because tracing would be too complex."],
    sources: [rules("Articles 3.2.1(b), 4.1.3(a) and 4.3.2(e)"), commentary("Chapter 4", "7 to 11, 60 and 61")],
  },
  {
    id: "three-tags-in-a-circle", part: "Tags", title: "Three tags that beat each other in turn",
    question: "Each pair of tags has a rule. What happens where all three stand on one amount?",
    facts: "As in “Two tags on the tax on a dividend”, Manila Sub pays 5% tax on 100 million, and the parent bears 12 million of withholding tax on its dividend. That tax is now also disputed, so it is an uncertain tax position (T05).",
    variants: [
      { label: "T02 and T03", book: dividendGroup("T02 T03") }, { label: "T03 and T05", book: dividendGroup("T03 T05") }, { label: "T02 and T05", book: dividendGroup("T02 T05") }, { label: "T02, T03 and T05", book: dividendGroup("T02 T03 T05") },
    ],
    why: [
      "T03 prevails over T02, T05 over T03, and T02 over T05. With all three tags none is left, so the engine does not choose. The amount goes to review and stays in the taxes of the parent until somebody decides.",
      "T02 over T05 has a reason of its own: tax on excluded income never counts, even when it is paid later. That reason fails here, because this income did count, in the company that paid the dividend.",
    ],
    look: [
      "Our reading is that T05 should decide. The amount counts nowhere while it is disputed, and for Manila Sub once it is paid. Leaving out T02 gives this result for the year of the dispute.",
      "The Commentary adds a disputed tax back in the year of payment, but we found no passage on a disputed tax that would by then belong to another company.",
    ],
    engine: "Tag T07, for the later payment, adds the tax to the company that pays it. It cannot yet move it to the company that paid the dividend.",
    sources: [rules("Articles 4.1.2(c), 4.1.3(a), 4.1.3(d) and 4.3.2(e)"), commentary("Chapter 4", "5(c), 7, 11, 16 and 18")],
  },
  {
    id: "a-branch-in-the-books", part: "Tags", title: "One set of books, two jurisdictions",
    question: "The income and the taxes of a branch stand in the books of its Main Entity. What if only some of them are tagged?",
    facts: "The Main Entity pays 20% on its own 200 million. Its branch earns 100 million and pays 12 million of local tax. At home a credit is given, and 8 million more are due on the branch. All of this is in the books of the Main Entity.",
    variants: [
      { label: "No income moved", book: branchGroup(false, false, false) }, { label: "Income moved (P01)", book: branchGroup(true, false, false) },
      { label: "Income and local tax moved (T21)", book: branchGroup(true, true, false) }, { label: "Income and both taxes moved", book: branchGroup(true, true, true) },
    ],
    why: [
      "A Permanent Establishment is a Constituent Entity of its own, in the jurisdiction where it is. P01 moves its income there, and T21 the taxes on that income.",
      "If only the income moves, the branch shows 100 million without tax and a Top-up Tax of 15 million. With its local tax it stands at 12%, and with the tax at home at 20%.",
      "Income and tax are different rows, and each needs its own tag. The last variant follows the example of the Commentary with 20% at home and 12% abroad.",
    ],
    look: ["Without any tag everything looks fine. The ETR is 20%, no Top-up Tax arises and nothing is listed for review, but a jurisdiction is missing from the return. The engine cannot know that the income belongs to a branch."],
    sources: [rules("Articles 1.3.2, 3.4.1 and 4.3.2(a)"), commentary("Chapter 3", "191 to 193"), commentary("Chapter 4", "46 to 50")],
  },
  {
    id: "shares-in-a-reorganisation", part: "Tags", title: "Shares inside a reorganisation",
    question: "A business is transferred, and one of its assets is a shareholding. Which exclusion counts for the gain on the shares?",
    facts: "Manila Sub pays 16% on 100 million of other income. In a GloBE Reorganisation it also gains 100 million on shares of which the group holds 10% or more. 40 million of the gain are taxable, with a tax of 2 million.",
    variants: [
      { label: "No tag", book: gainGroup({}) }, { label: "I05 only", book: gainGroup({ tag: "I05", base: -40 }) }, { label: "I03 and I05", book: gainGroup({ tag: "I03 I05", base: -40 }, "T02") },
    ],
    why: [
      "I05 takes out the gain of a reorganisation, except for the Non-qualifying Gain that is taxed. Those 40 million stay in income, and the ETR falls below 15%.",
      "But Article 6.3 does not cover shares other than Portfolio Shareholdings. Their gain is an Excluded Equity Gain, so I03 prevails and the whole 100 million leave income. The tag amount of I05 no longer matters.",
      "The tax of 2 million is then tax on excluded income and carries T02.",
    ],
    look: ["In one and the same transfer, a taxed gain on a machine stays in income and a taxed gain on shares does not. So the price has to be divided among the assets, although neither the tax nor the accounts may need that."],
    sources: [rules("Articles 3.2.1(c), 3.2.1(e), 6.3.2 and 6.3.3"), commentary("Chapter 3", "53 and 65"), commentary("Chapter 6", "76 and 77")],
  },
  {
    id: "a-loss-at-nine-percent", part: "Tags", title: "An old loss where the tax rate is 9%",
    question: "The deferred tax and its rate are the same in every variant. What does it matter that it comes from a loss?",
    facts: "Budapest Sub earns 100 million and uses up an old loss of the same amount, so it pays no current tax. The deferred tax asset of 9 million, recorded at 9%, reverses.",
    variants: [{ label: "D00 at 9%", book: lossAssetGroup("D00") }, { label: "D10 at 9%", book: lossAssetGroup("D10") }, { label: "D00 and D10", book: lossAssetGroup("D00 D10") }, { label: "No tag", book: lossAssetGroup() }],
    why: [
      "Deferred tax recorded above 15% is always reduced to 15%. Below 15% it stays as it is, except where it belongs to a GloBE Loss. That one may be raised to 15%, so that a loss of 100 covers an income of 100.",
      "D00 leaves 9 million of tax and a Top-up Tax of 6 million. D10 raises the tax to 15 million, and nothing is due. Where both stand on one amount, D10 prevails.",
    ],
    look: [
      "Above 15% both tags give the same result, so a wrong tag goes unnoticed there. In a jurisdiction with a low rate it costs 6% of the loss.",
      "The increase has to be made in the year of the loss and not when the loss is used. D10 is right here only if the asset was already raised in the return of the loss year.",
    ],
    engine: "The engine sees one year only. It cannot check whether the asset was raised when the loss arose.",
    sources: [rules("Articles 4.4.1 and 4.4.3"), commentary("Chapter 4", "87 and 88")],
  },
  {
    id: "share-options", part: "Tags", title: "Share options counted twice, on purpose",
    question: "One expense carries a tag for income and one for payroll. Which amount does each of them use?",
    facts: "Manila Sub has income of 300 million before options. The options cost 100 million in the accounts and 160 million for tax. The tax is 14% of what remains.",
    variants: [
      { label: "I12 and W01, no election", book: optionGroup("I12 W01", false) }, { label: "I12 and W01, with the election", book: optionGroup("I12 W01", true) }, { label: "I12 only, with the election", book: optionGroup("I12", true) },
    ],
    why: [
      "The two tags change different inputs, so both count. I12 replaces the expense by the amount for tax, but only where the election of Article 3.2.2 is made. W01 brings the expense into the payroll of the Substance-based Income Exclusion.",
      "The payroll keeps the 100 million of the accounts even with the election. The Commentary says so.",
      "Without W01 it is not known where the employees work. The amount goes to review, and the exclusion is missing meanwhile.",
    ],
    look: ["The election lowers income by 60 million, although nothing was paid for those 60 million. The Top-up Tax falls to about an eighth. The election is made for a whole jurisdiction and for five years, so it also counts when the share price falls."],
    sources: [rules("Articles 3.2.2 and 5.3.3"), commentary("Chapter 3", "87 to 92"), commentary("Chapter 5", "34")],
  },
  {
    id: "top-up-tax-on-a-loss", part: "Tags", title: "Top-up Tax in a year with a loss",
    question: "The company has a loss and no income. How can it owe Top-up Tax?",
    facts: "Belgrade Lab has a loss of 100 million. Its tax law deducts more for research than was spent, so the loss for tax can be 150 million. The deferred tax asset is recorded at 15%.",
    variants: [{ label: "Tax loss of 100 million", book: lossGroup(15) }, { label: "Tax loss of 150 million", book: lossGroup(22.5) }, { label: "Tax loss of 150 million, carry-forward elected", book: lossGroup(22.5, true) }],
    why: [
      "A loss of 100 million should give a deferred tax asset of 15 million. The extra deduction gives 22.5 million, and it would protect income in later years that was never matched by a loss.",
      "Article 4.1.5 charges the difference of 7.5 million at once, as Additional Current Top-up Tax. These are the figures of the Commentary.",
      "With the election nothing is due this year. The 7.5 million are carried forward and reduce the Covered Taxes of a later year with income.",
    ],
    look: ["The election is a loan without interest. Its cost comes later, or never, if the jurisdiction has no income again. The carry-forward stays with the group even after all companies there are sold."],
    engine: "The engine keeps nothing for next year. The balance C01 has to be stored by the ERP and given back.",
    sources: [rules("Articles 4.1.5 and 5.4.3"), commentary("Chapter 4", "19 to 21.8"), commentary("Chapter 5", "69 and 71")],
  },
];
export const caseOf = (id: string | undefined) => CASES.find((c) => c.id === id);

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
  /** A case on tags in which an amount moves from one company to another, so that the page shows the structure. */
  between?: boolean;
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
  holdings: [holder: string, company: string, ratio: number, profit?: number][];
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
    holdings: sheet("holdings", g.holdings.map(([holder, company, ratio, profit]) => ({ holder, company, ratio, profit }))),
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
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["H", "Holding", "NL", { by: "P" }], ["S", "Island Sub", "KY", { by: "H" }]],
  holdings: [["P", "H", ratio], ["OUTSIDE", "H", 100 - ratio], ["H", "S", 100]],
  books: { S: earns(100) },
  ...(!iir && { countries: { NL: { iir: "no", qutpr: "no", qdmtt: "no" } } }),
});
const crossGroup = (held: boolean) => group("Shares held in a circle", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["A", "Holding A", "NL", { by: "P" }], ["B", "Company B", "US", { by: "A" }], ["S", "Island Sub", "KY", { by: "A" }]],
  holdings: [["P", "A", held ? 72 : 82], ...(held ? [["B", "A", 10] as [string, string, number]] : []), ["OUTSIDE", "A", 18], ["A", "B", 80], ["OUTSIDE", "B", 20], ["A", "S", 100]],
  books: { S: earns(100) },
});
const directGroup = (direct: number, tangible = true) => group("One percent held directly", {
  companies: [["P", "HQ", "US", { kind: "UPE" }], ["H", "Holding", "NL", { by: "P", employees: 50 }], ["S", "Island Sub", "KY", { by: "H" }]],
  holdings: [["P", "H", 100], ["H", "S", 80 - direct], ...(direct ? [["P", "S", direct] as [string, string, number]] : []), ["OUTSIDE", "S", 20]],
  books: { H: tangible ? [["1400", 0, { opening: 10 }]] : [], S: earns(100) },
});
const mocGroup = (ratio: number, taxes: [partly: number, wholly: number]) => group("Thirty or thirty-one percent", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["M", "Partly owned", "PH", { by: "P" }], ["W", "Wholly owned", "PH", { by: "P" }]],
  holdings: [["P", "M", ratio], ["OUTSIDE", "M", 100 - ratio], ["P", "W", 100]],
  books: { M: earns(100, taxes[0]), W: earns(100, taxes[1]) },
});
/** Without a second number, the holding of the HQ carries the same rights to profits, capital and reserves. */
const mopeGroup = (ratio: number, profit = ratio) => group("Minority-Owned but no POPE", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["H", "Holding", "NL", { by: "P" }], ["S", "Manila Sub", "PH", { by: "H" }], ["W", "Wholly owned", "PH", { by: "P" }]],
  holdings: [["P", "H", ratio, profit], ["OUTSIDE", "H", 100 - ratio, 100 - profit], ["H", "S", 100], ["P", "W", 100]],
  books: { S: earns(100, 5), W: earns(100, 25) },
});
const jvGroup = (ratio: number, more: Company[3]) => group("Half of a company", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["J", "Half-owned", "PH", more], ["W", "Wholly owned", "PH", { by: "P" }]],
  holdings: [["P", "J", ratio], ["OUTSIDE", "J", 100 - ratio], ["P", "W", 100]],
  books: { J: earns(100, 5), W: earns(100, 25) },
});
const returnGroup = (through: boolean, o: Partial<Group> = {}) => group("Out and back again", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["J", "Japan Holding", "JP", { by: "P" }], ["S", "Korea Sub", "KR", { by: through ? "J" : "P", employees: 900 }], ["G", "Germany Sub", "DE", { by: "P", employees: 100 }]],
  holdings: [["P", "J", 100], [through ? "J" : "P", "S", 100], ["P", "G", 100]],
  books: { S: [...earns(100, 5), ["1400", 0, { opening: 70 }]], G: [...earns(100, 30), ["1400", 0, { opening: 30 }]] },
  ...o, elections: [{ election: "5.3.1", country: "KR" }, ...(o.elections ?? [])],
});
const utprHarbour: Partial<Group> = { elections: [{ election: "utprsh" }], settings: { upe_tax_rate: 24 } };

// ---------------------------------------------------------------- tags
const dividendGroup = (tag?: string, base?: number) => group("Tax on a dividend", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["S", "Manila Sub", "PH", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { P: [...earns(100, 24), ["4020", -80, { with: "S" }], ["5910", 12, { with: "S", tag, base }]], S: [...earns(100, 5), ["3030", 80]] },
});
const branchGroup = (income: boolean, local: boolean, home: boolean) => group("A branch in the books", {
  companies: [["P", "Main Entity", "KR", { kind: "UPE" }], ["E", "Manila Branch", "PH", { by: "P", kind: "PE" }]],
  holdings: [["P", "E", 100]],
  books: { P: [["4010", -200], ["5910", 40], ["4010", -100, income ? { with: "E", tag: "P01" } : {}], ["5910", 12, local ? { with: "E", tag: "T21" } : {}], ["5910", 8, home ? { with: "E", tag: "T21" } : {}]] },
});
const gainGroup = (gain: Amount[2], tax?: string) => group("Shares in a reorganisation", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["S", "Manila Sub", "PH", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { S: [...earns(100, 16), ["4050", -100, gain], ["5910", 2, { tag: tax }]] },
});
const lossAssetGroup = (tag?: string) => group("A loss at nine percent", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["S", "Budapest Sub", "HU", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { S: [["1600", -9, { opening: 9 }], ["4010", -100], ["5920", 9, { tag, rate: tag ? 9 : undefined }]] },
});
const optionGroup = (tag: string, elected: boolean) => group("Share options", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["S", "Manila Sub", "PH", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { S: [...earns(300, 19.6), ["5110", 100, { tag, base: 160 }]] },
  ...(elected && { elections: [{ election: "3.2.2", country: "PH" }] }),
});
const lossGroup = (asset: number, elected = false, income = false) => group("Top-up Tax on a loss", {
  companies: [["P", "HQ", "KR", { kind: "UPE" }], ["S", "Belgrade Lab", "RS", { by: "P" }]],
  holdings: [["P", "S", 100]],
  books: { S: [income ? ["4010", -100] : ["5130", 100], ["5920", -asset, { tag: "D10", rate: 15 }]] },
  ...(elected && { elections: [{ election: "4.1.5", country: "RS" }] }),
});

export const CASES: Case[] = [
  {
    id: "minority-in-the-holding", part: "Structure", title: "One more percent of minority owners",
    question: "HQ sells one more percent of a holding company. Why does the group pay more tax and not less?",
    facts: "Only Island Sub has Top-up Tax. The holding company above it has some owners from outside the group.",
    variants: [{ label: "Outside owners hold 20%", book: popeGroup(80) }, { label: "Outside owners hold 21%", book: popeGroup(79) }, { label: "21%, and the holding's jurisdiction has no IIR", book: popeGroup(79, false) }],
    why: ["If only HQ paid, the part of the Top-up Tax that belongs to outside owners would be lost. Once they hold more than 20%, the rules consider that too much to lose. So the holding, now a Partially-Owned Parent Entity, pays first and on its whole share."],
    look: ["The change isn't gradual. Up to 20% the outside owners' part isn't charged at all, and one percent later all of it is."],
    sources: [rules("Articles 2.1.3, 2.1.4 and 2.3, and Article 10.1, Partially-Owned Parent Entity"), commentary("Chapter 2", "7 to 9 and 21")],
  },
  {
    id: "shares-held-in-a-circle", part: "Structure", title: "Shares held in a circle",
    question: "Outside owners hold 18% of the holding in both variants. Why is it a Partially-Owned Parent Entity in one of them?",
    facts: "Holding A owns Island Sub, the only company with Top-up Tax, and 80% of Company B. In the second variant Company B also holds 10% of Holding A. To see that interest in the chart, point at Holding A or tap it.",
    variants: [{ label: "No shares held back", book: crossGroup(false) }, { label: "Company B holds 10% of Holding A", book: crossGroup(true) }],
    why: ["The 20% limit also counts what outside owners hold indirectly, and they own 20% of Company B. One round through Company B adds 20% × 10%, which makes exactly 20% and is still within the limit. But Company B's stake leads back to Company B itself. If you follow the circle all the way, you get 20% / (1 − 80% × 10%) = 21.7%, which is over the limit."],
    look: ["We found nothing in the Commentary about companies that own each other. Following the circle all the way is how the model behind this engine reads the rule. If you stopped after one round, only HQ would pay."],
    sources: [rules("Article 10.1, Partially-Owned Parent Entity, paragraph (b)"), "OECD Pillar Two DX model, Taxing Rights Model, Ownership Interest"],
  },
  {
    id: "one-percent-held-directly", part: "Structure", title: "One percent held directly by HQ",
    question: "HQ takes 1% of the low-taxed company out of the holding. Why does this bring the whole share of outside owners into charge?",
    facts: "HQ's jurisdiction has no IIR, but the Netherlands has both an IIR and a UTPR. In every variant the group owns 80% of Island Sub, the only company with Top-up Tax, and outside owners hold the other 20%.",
    variants: [
      { label: "The holding owns all 80%", book: directGroup(0) }, { label: "The holding owns 79%, HQ 1%", book: directGroup(1) },
      { label: "The same, but no tangible assets in a UTPR jurisdiction", book: directGroup(1, false) },
    ],
    why: ["The UTPR stays out only if every ownership chain from HQ down to Island Sub has a company on it that applies a Qualified IIR (Article 2.5.2). HQ's direct 1% is a chain without one. The UTPR then takes the full Top-up Tax less what the IIR has charged (Article 2.5.3), so it also collects the outside owners' part. The Commentary accepts this because it keeps the UTPR simple."],
    look: ["In the third variant, the tangible assets half of the UTPR key is 0/0. The OECD rules don't cover this. The UK uses employees alone, or tangible assets alone if there are no employees, and the engine follows that. If both are zero, there is no answer."],
    sources: [rules("Articles 2.5.2, 2.5.3 and 2.6.1"), commentary("Chapter 2", "72 to 78 and 83"), "HMRC, Multinational Top-up Tax manual, MTT62320"],
  },
  {
    id: "thirty-or-thirty-one-percent", part: "Structure", title: "Thirty or thirty-one percent",
    question: "Two companies in one jurisdiction average exactly 15%. When does the average stop helping?",
    facts: "HQ controls two companies in the same jurisdiction. It owns 30% or 31% of one and all of the other. Each earns 100 million, but one pays 5% tax and the other 25%.",
    variants: [
      { label: "31% held, taxed at 5%", book: mocGroup(31, [5, 25]) }, { label: "30% held, taxed at 5%", book: mocGroup(30, [5, 25]) }, { label: "30% held, taxed at 25%", book: mocGroup(30, [25, 5]) },
    ],
    why: ["When HQ owns so little, most of the company belongs to outside owners. If it stayed in the jurisdiction's average, they could end up paying for the low tax of companies they don't own. So at 30% or less, the rules calculate it on its own."],
    look: ["The separation also works against HQ. If the partly owned company was the one with the high tax, that no longer raises the average for the wholly owned one, and HQ pays for all of it."],
    sources: [rules("Article 5.6.2 and Article 10.1, Minority-Owned Constituent Entity"), commentary("Chapter 5", "97, 102 and 106")],
  },
  {
    id: "minority-owned-but-no-pope", part: "Structure", title: "Minority-Owned, but not a POPE",
    question: "HQ has 30% or less of a holding company. Do outside owners then always have more than 20% of its profits?",
    facts: "HQ controls Holding, which owns all of Manila Sub. HQ also owns another company in the Philippines outright. Each of the two Philippine companies earns 100 million, but Manila Sub pays 5% tax and the other 25%.",
    variants: [
      { label: "HQ has 85% of all rights in Holding", book: mopeGroup(85) }, { label: "HQ has 85% of the profits, but no capital or reserves", book: mopeGroup(85 / 3, 85) }, { label: "HQ has 79% of the profits, but no capital or reserves", book: mopeGroup(79 / 3, 79) },
    ],
    why: [
      "The two tests look at different rights. The POPE test only counts profits. The 30% test names no right, so the rights to profits, capital and reserves count equally. 85% of the profits and nothing else makes 28.3% on average.",
      "So Holding and Manila Sub are Minority-Owned and calculated apart from the other company, although outside owners have only 15% of the profits. HQ pays its 85%, and the rest is charged to nobody. With 79% of the profits, Holding is also a POPE and pays on the full amount.",
    ],
    look: [
      "The separate calculation is meant for companies that belong mostly to outside owners. Here HQ has most of the profits, and it still loses the average with its other company.",
      "This only happens with 80% to 90% of the profits and almost no other rights. It also takes three kinds of rights. If shares carry rights to profits and capital only, the average is 42.5%, and nothing is calculated apart.",
      "HQ has to control Holding for any of this to apply, for example through shares with most of the votes. That is possible, but unusual.",
    ],
    engine: "The engine doesn't work out the average. You enter it as the interest, and the interest in the profits beside it.",
    sources: [rules("Article 5.6.1 and Article 10.1, Minority-Owned Constituent Entity, Minority-Owned Parent Entity and Partially-Owned Parent Entity"), commentary("Chapter 5", "97 to 103"), commentary("Chapter 10", "82 and 83")],
  },
  {
    id: "half-of-a-company", part: "Structure", title: "Four ways to hold half of a company",
    question: "The income, the tax and almost the percentage are the same. What does the accounting method decide?",
    facts: "The half-owned company earns 100 million and pays 5% tax. A wholly owned company in the same jurisdiction also earns 100 million, but pays 25%.",
    variants: [
      { label: "50%, controlled and consolidated", book: jvGroup(50, { by: "P" }) }, { label: "50%, equity method", book: jvGroup(50, { equity: true }) },
      { label: "49%, equity method", book: jvGroup(49, { equity: true }) }, { label: "50%, equity method, but itself the UPE of another group in scope", book: jvGroup(50, { equity: true, kind: "NOT_JV" }) },
    ],
    why: ["A company under the equity method isn't a Constituent Entity. Without a special rule, two groups could own half of it each and neither would be charged. So the rules bring it in from 50%, but calculate it apart from the rest of the group. If the company is itself the UPE of a group in scope, it is already covered there, so it doesn't count as a Joint Venture here."],
    look: ["Being a Joint Venture is the most expensive of these positions. With control, the company's 5% would be averaged with the other company's 25%. At 49%, it would be outside the rules altogether."],
    engine: "Paragraphs (a) to (d) of the definition leave out some companies held at 50%. The engine recognises an Excluded Entity, but it can't tell from the books whether (a), (c) or (d) applies. If one does, enter the kind NOT_JV in the sheet Control.",
    sources: [rules("Article 6.4.1 and Article 10.1, Joint Venture"), commentary("Chapter 6", "83 to 91"), commentary("Chapter 10", "46 to 52")],
  },
  {
    id: "out-and-back-again", part: "Structure", title: "Low tax in HQ's own jurisdiction",
    question: "The Korean IIR doesn't cover Korean companies. Who pays for the low tax of a Korean company, and does it matter if HQ holds it through Japan?",
    facts: "Only Korea Sub has Top-up Tax. Korea, Japan and Germany all have a Qualified IIR. In 2025 Korea and Germany also have a UTPR, while Japan doesn't have one yet. Korea doesn't apply its IIR to domestic companies.",
    variants: [
      { label: "HQ holds Korea Sub directly", book: returnGroup(false) },
      { label: "Directly, with the Transitional UTPR Safe Harbour", book: returnGroup(false, utprHarbour) },
      { label: "Directly, assumed: the Korean IIR also covers domestic companies", book: returnGroup(false, { countries: { KR: { domesticIir: "yes" } } }) },
      { label: "Japan Holding holds Korea Sub", book: returnGroup(true) },
      { label: "Through Japan, with the Transitional UTPR Safe Harbour", book: returnGroup(true, utprHarbour) },
      { label: "Through Japan, assumed: Korea already has a QDMTT", book: returnGroup(true, { countries: { KR: { qdmtt: "yes" } } }) },
    ],
    why: ["Article 2.1.6 only requires an IIR to cover companies abroad. A jurisdiction may extend it to domestic ones, but Korea hasn't, so its IIR doesn't apply to Korea Sub. The UTPR is there to catch what is left, and Korea and Germany share it. For Japan, however, Korea Sub is a foreign company, so Japan Holding pays under its IIR and nothing is left for the UTPR. That is also why the safe harbour doesn't help there: it only holds back the UTPR, to give UPE jurisdictions time to adopt rules of their own. With a QDMTT, Korea collects the tax itself."],
    look: [
      "If the low tax is HQ's own, there is no company above it that could apply an IIR. The Commentary lets a jurisdiction apply its IIR to the Parent Entity itself as well. Without that, only the UTPR or a QDMTT can charge HQ's own low tax.",
      "The safe harbour asks about the nominal rate, which is 24% here, and not the effective one. So it applies however little tax is really paid.",
      "Article 2.1.3(a) switches off the Intermediate Parent Entity if the UPE \"is required to apply a Qualified IIR for that Fiscal Year\", but it doesn't say for which company. If you take that literally, the Korean IIR would switch off the Japanese one here too. The 10 million would then go to the UTPR, or to nobody under the safe harbour.",
      "The engine looks at each company separately, and gives HQ priority only where HQ itself is charged. That fits the purpose given in the Commentary, which is to prevent double taxation, and there is none here. Still, Article 2.5.2 says \"with respect to that Low-Taxed Constituent Entity\" and Article 2.1.3 doesn't, and we found no example in the Commentary that settles the question.",
    ],
    sources: [rules("Articles 2.1.2, 2.1.3, 2.1.6, 2.5.1, 2.5.2 and 2.6.1"), commentary("Chapter 2", "10, 17, 18, 24 to 26, 73 to 76 and 86"), commentary("Annex A, Chapter 4", "3 to 5"), "OECD Pillar Two DX model, Taxing Rights Model, IIR Payability", "Pillar Two Portal, Japan and Korea (rules in force)"],
  },
  {
    id: "tax-on-a-dividend", part: "Tags", between: true, title: "Two tags on the tax on a dividend",
    question: "The dividend is excluded from income. Does its withholding tax disappear with it, or does it count somewhere else?",
    facts: "Manila Sub earns 100 million, pays 5% tax on it, and distributes a dividend to HQ. HQ bears 12 million of withholding tax on that dividend.",
    variants: [
      { label: "No tag", book: dividendGroup() }, { label: "T02", book: dividendGroup("T02") }, { label: "T02 and T03", book: dividendGroup("T02 T03") }, { label: "T02 and T03, 8 million to move", book: dividendGroup("T02 T03", 8) },
    ],
    why: ["The dividend is excluded because the income behind it already counted in Manila Sub. The withholding tax is one more tax on that same income, so it belongs there too. That is why T03 beats T02."],
    look: ["The tax goes to the company that paid the dividend, which isn't always the one that earned the income. In a chain of holdings it can end up with a holding company, where it doesn't raise the ETR of the company that earned the income. The Commentary accepts this, because tracing the income would be too complex."],
    sources: [rules("Articles 3.2.1(b), 4.1.3(a) and 4.3.2(e)"), commentary("Chapter 4", "7 to 11, 60 and 61")],
  },
  {
    id: "three-tags-in-a-circle", part: "Tags", between: true, title: "Three tags that beat each other in turn",
    question: "Each pair of tags has a rule. What happens where all three stand on one amount?",
    facts: "Manila Sub earns 100 million and pays 5% tax on it, and HQ bears 12 million of withholding tax on its dividend. This time the withholding tax is also in dispute, which makes it an uncertain tax position (T05).",
    variants: [
      { label: "T02 and T03", book: dividendGroup("T02 T03") }, { label: "T03 and T05", book: dividendGroup("T03 T05") }, { label: "T02 and T05", book: dividendGroup("T02 T05") }, { label: "T02, T03 and T05", book: dividendGroup("T02 T03 T05") },
    ],
    why: ["Each rule makes sense on its own. T03 beats T02 because tax on a group dividend follows the income behind it. T05 beats T03 because a tax that may never be paid shouldn't count yet. T02 beats T05 because tax on excluded income doesn't count even once it is paid. Put together, they go round in a circle, so the engine sends the amount to review."],
    look: [
      "We think T05 should decide. The reason for T02 doesn't hold here, because the income did count, in Manila Sub. The tax would then count nowhere while it is in dispute, and for Manila Sub once it is paid. For the year of the dispute, you get this result by leaving out T02.",
      "The Commentary adds a disputed tax back in the year it is paid. We found nothing on what happens if the tax would by then belong to another company.",
    ],
    engine: "Tag T07 is for the later payment. It adds the tax to the company that pays it, and can't yet move it to the company that paid the dividend.",
    sources: [rules("Articles 4.1.2(c), 4.1.3(a), 4.1.3(d) and 4.3.2(e)"), commentary("Chapter 4", "5(c), 7, 11, 16 and 18")],
  },
  {
    id: "a-branch-in-the-books", part: "Tags", between: true, title: "One set of books, two jurisdictions",
    question: "The income and the taxes of a branch stand in the books of its Main Entity. What if only some of them are tagged?",
    facts: "The Main Entity earns 200 million of its own and pays 20% on it. Its branch earns another 100 million and pays 12 million of local tax, and after a credit another 8 million are due on it at home. All of this sits in the books of the Main Entity.",
    variants: [
      { label: "No income moved", book: branchGroup(false, false, false) }, { label: "Income moved (P01)", book: branchGroup(true, false, false) },
      { label: "Income and local tax moved (T21)", book: branchGroup(true, true, false) }, { label: "Income and both taxes moved", book: branchGroup(true, true, true) },
    ],
    why: ["An ETR only means something if the taxes sit with the income they were paid on. The branch is a Constituent Entity of its own, but these books don't show it separately. So its income (P01) and each of its taxes (T21) have to be moved."],
    look: ["Without any tags, everything looks fine, and there is nothing to review. But a whole jurisdiction is missing from the return, and the engine has no way of knowing."],
    sources: [rules("Articles 1.3.2, 3.4.1 and 4.3.2(a)"), commentary("Chapter 3", "191 to 193"), commentary("Chapter 4", "46 to 50")],
  },
  {
    id: "shares-in-a-reorganisation", part: "Tags", title: "Shares inside a reorganisation",
    question: "A business is transferred, and one of its assets is a shareholding. Which exclusion counts for the gain on the shares?",
    facts: "Manila Sub earns 100 million from other business and pays 16% on it. In a GloBE Reorganisation it also gains 100 million on shares of which the group holds 10% or more. 40 million of that gain are taxable, and the tax on them is 2 million.",
    variants: [
      { label: "No tag", book: gainGroup({}) }, { label: "I05 only", book: gainGroup({ tag: "I05", base: -40 }) }, { label: "I03 and I05", book: gainGroup({ tag: "I03 I05", base: -40 }, "T02") },
    ],
    why: ["In a reorganisation, a gain only counts as far as it is taxed (I05). Gains on shares of 10% or more never count, taxed or not, since many jurisdictions don't tax them fully (I03). Article 6.3 leaves such shares to that second rule, so I03 wins, and the tax on the gain goes out with it (T02)."],
    look: ["Within the same transfer, a taxed gain on a machine stays in income, but a taxed gain on shares doesn't. So you have to split the price between the assets, even if you don't need that for tax or for the accounts."],
    sources: [rules("Articles 3.2.1(c), 3.2.1(e), 6.3.2 and 6.3.3"), commentary("Chapter 3", "53, 54 and 65"), commentary("Chapter 6", "76 and 77")],
  },
  {
    id: "a-loss-at-nine-percent", part: "Tags", title: "An old loss where the tax rate is 9%",
    question: "The deferred tax and its rate are the same in every variant. What does it matter that it comes from a loss?",
    facts: "Budapest Sub earns 100 million, but uses up an old loss of the same size and so pays no current tax. The deferred tax asset for that loss, 9 million at a rate of 9%, reverses.",
    variants: [{ label: "D00 at 9%", book: lossAssetGroup("D00") }, { label: "D10 at 9%", book: lossAssetGroup("D10") }, { label: "D00 and D10", book: lossAssetGroup("D00 D10") }, { label: "No tag", book: lossAssetGroup() }],
    why: ["A loss of 100 should cover an income of 100. A deferred tax asset recorded at 9% can't do that, so the rules let you raise it to 15%, but only if it comes from a GloBE Loss. D10 is how the engine knows."],
    look: [
      "In a jurisdiction that taxes above 15%, both tags give the same result, so you wouldn't notice a wrong one.",
      "The increase has to be made in the year of the loss, not when the loss is used. So D10 is only right here if the return for that year already raised the asset.",
    ],
    engine: "The engine only sees one year, so it can't check whether the asset was raised when the loss arose.",
    sources: [rules("Articles 4.4.1 and 4.4.3"), commentary("Chapter 4", "87 and 88")],
  },
  {
    id: "share-options", part: "Tags", title: "Share options counted twice, on purpose",
    question: "One expense carries a tag for income and one for payroll. Which amount does each of them use?",
    facts: "Before options, Manila Sub has income of 300 million. The options cost 100 million in the accounts, but 160 million can be deducted for tax. The tax is 14% of what remains.",
    variants: [
      { label: "I12 and W01, no election", book: optionGroup("I12 W01", false) }, { label: "I12 and W01, with the election", book: optionGroup("I12 W01", true) }, { label: "I12 only, with the election", book: optionGroup("I12", true) },
    ],
    why: ["If the share price rises, the deduction for tax grows beyond the expense in the accounts and lowers the ETR. The election corrects this by using the amount deducted for tax (I12). W01 is a separate matter: the expense is also payroll for the Substance-based Income Exclusion, always at the amount in the accounts."],
    look: ["The election covers a whole jurisdiction for five years, so you are also bound by it if the share price falls."],
    engine: "Without W01, the engine doesn't know where the employees work. It sends the amount to review and leaves out the exclusion for it.",
    sources: [rules("Articles 3.2.2 and 5.3.3"), commentary("Chapter 3", "87 to 92"), commentary("Chapter 5", "34")],
  },
  {
    id: "top-up-tax-on-a-loss", part: "Tags", title: "Top-up Tax in a year with a loss",
    question: "The company has a loss and no income. How can it owe Top-up Tax?",
    facts: "Belgrade Lab makes a loss of 100 million in the accounts, and its GloBE Loss is the same. Its tax law lets it deduct more for research than it spent, so its loss for tax can be as high as 150 million. The tax rate is 15%, and the deferred tax asset is 15% of the tax loss. In the last variant it has income of 100 million instead, and the extra deductions turn that into a tax loss of 50 million.",
    variants: [{ label: "Tax loss of 100 million", book: lossGroup(15) }, { label: "Tax loss of 150 million", book: lossGroup(22.5) }, { label: "Tax loss of 150 million, carry-forward elected", book: lossGroup(22.5, true) }, { label: "Income of 100 million, tax loss of 50 million", book: lossGroup(7.5, false, true) }],
    why: ["Say Belgrade Lab earns 150 million next year. A tax loss of 150 million covers all of it, so no tax is paid. But using up the deferred tax asset counts as 22.5 million of tax, which makes the ETR 15%, and there is no Top-up Tax either. As the actual loss was only 100 million, the other 50 million would never be taxed.", "Article 4.1.5 therefore charges 15% of these 50 million in the year of the loss. You can elect to carry the amount forward instead (Excess Negative Tax Expense Carry-forward). This is not the GloBE Loss Election of Article 4.5."],
    look: ["In a year with income, the carry-forward isn't a choice. The deferred tax asset of 7.5 million would make the ETR negative and the Top-up Tax higher than 15% of the income. So the 7.5 million have to be carried forward, and the ETR is zero.", "If you elect the carry-forward in a year with a loss, you pay later, or never if the jurisdiction has no income again. The carry-forward stays with the group, even after it has sold every company there."],
    engine: "The engine doesn't keep anything for next year. Your ERP has to store the balance C01, and you enter it again next year.",
    sources: [rules("Articles 4.1.5 and 5.4.3"), commentary("Chapter 4", "19 to 21.8"), commentary("Chapter 5", "69 and 71")],
  },
];
export const caseOf = (id: string | undefined) => CASES.find((c) => c.id === id);

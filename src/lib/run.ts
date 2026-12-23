/**
 * The engine: the input of one year in, the calculation and the GloBE Information Return out. It reads no file, clock or
 * network of its own and keeps nothing, so the same input always gives the same result.
 */
import { type Info, type Reading, readBook } from "./book.ts";
import type { Posting } from "./erp/files.ts";
import type { Book } from "./erp/read.ts";
import { informationReturn, type Problem, type RecordId, type Return } from "./gir/build.ts";
import { pillar2, type Pillar2, type YearData } from "./pillar2/calculate.ts";

/** A figure the ERP keeps, because next year's input asks for it. */
export interface Kept { item: string; name: string; jurisdiction: string; company: string; amount: number }
/** What Jurisdictions asks for next year. */
export interface KeptCountry { jurisdiction: string; revenue1: number; income1: number; fanil1: number; revenue2: number | null; income2: number | null; fanil2: number | null; onceOut: boolean }
export interface Next { balances: Kept[]; movements: Kept[]; countries: KeptCountry[]; records: RecordId[]; messageRefId: string | null }
export interface Run {
  year: number | null;
  info: Info;
  /** What does not fit, and what somebody has to decide. */
  review: Pick<Reading, "faults" | "held" | "open" | "settled" | "differences">;
  data: YearData | null;
  result: Pillar2 | null;
  gir: Return | null;
  /** Whatever keeps the return from being made, or is worth knowing about it. */
  problems: Problem[];
  entries: Posting[];
  next: Next | null;
}

export function run(book: Book, options: { now: Date }): Run {
  const reading = readBook(book), { info, faults, held, open, settled, differences, data } = reading;
  const review = { faults, held, open, settled, differences }, year = typeof info.year === "number" ? info.year : null;
  const problems: Problem[] = faults.map((f) => ({ stops: f.stops, sheet: f.sheet, text: f.row === null ? f.text : `Row ${f.row}: ${f.text}` }));
  const none = { year, info, review, data, result: null, gir: null, entries: [], next: null };
  if (!data) return { ...none, problems };
  let result: Pillar2;
  // Interests or relations of control that contradict each other.
  try { result = pillar2(data); } catch (e) { return { ...none, problems: [...problems, { stops: true, sheet: "companies", text: (e as Error).message }] }; }
  problems.push(...result.problems.map((text): Problem => ({ stops: false, sheet: "entries", text })));
  const made = informationReturn(data, result, reading, options);
  problems.push(...made.problems);
  const stopped = problems.some((p) => p.stops), gir = stopped ? { ...made, xml: null, tree: null } : made;
  return { year, info, review, data, result, gir, problems: problems.filter((p, i) => problems.findIndex((x) => x.text === p.text) === i),
    // Nothing is posted on figures that are not complete.
    entries: stopped ? [] : entriesOf(reading, data, result, made.messageRefId), next: nextYear(data, result, made, stopped) };
}

const NO_CENTS = new Set(["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF"]);
/** Top-up Tax each company owes, less what its books already hold. */
function entriesOf(reading: Reading, d: YearData, p: Pillar2, reference: string): Posting[] {
  return p.payable.flatMap((x) => {
    const e = d.entities.find((y) => y.id === x.entityId)!, booked = reading.booked.get(e.id) ?? 0, unit = NO_CENTS.has(e.currency) ? 1 : 100;
    const amount = Math.round(((x.qdmtt + x.iir) / x.rate - booked) * unit) / unit;
    if (!amount) return [];
    const account = (target: string) => reading.accountFor(e.id, target) ?? "", parts = [x.qdmtt > 0 && "QDMTT", x.iir > 0 && "IIR"].filter(Boolean).join(" and ") || "Pillar Two";
    return [{ company: e.code, date: `${d.fiscalYear.year}-12-31`, currency: e.currency, reference, description: `${parts} Top-up Tax ${d.fiscalYear.year}${booked ? ", difference from the amount booked" : ""}`,
      lines: [{ account: account("5930"), amount }, { account: account("2210"), amount: -amount }] }];
  });
}

/** What arose this year and what is left, for the ERP to store. The engine itself remembers nothing. */
function nextYear(d: YearData, p: Pillar2, made: Return, stopped: boolean): Next {
  const balances: Kept[] = [], movements: Kept[] = [], keep = (list: Kept[], item: string, name: string, jurisdiction: string, company: string, amount: number) => { if (Math.round(amount)) list.push({ item, name, jurisdiction, company, amount: Math.round(amount) }); };
  // The main calculation of a jurisdiction needs no company; a subgroup is named by its first member.
  const place = (key: string): [string, string] => [key.split("|")[0], key.endsWith("|main|-") ? "" : d.entities[p.structure.groupKey.indexOf(key)].code];
  for (const g of p.groups) {
    const at = place(g.key);
    keep(balances, "C01", "Excess Negative Tax Expense Carry-forward", ...at, g.enteNext);
    keep(movements, "C01", "Excess Negative Tax Expense arisen this year", ...at, g.enteGenerated);
    keep(movements, "C01", "Excess Negative Tax Expense used this year", ...at, -g.enteUsed);
    keep(movements, "–", "Top-up Tax", ...at, g.topup); keep(movements, "–", "QDMTT payable", ...at, g.qdmtt);
  }
  for (const [key, x] of Object.entries(p.loss)) {
    keep(balances, "C02", "GloBE Loss Deferred Tax Asset", ...place(key), x.closing);
    keep(movements, "C02", "GloBE Loss Deferred Tax Asset arisen this year", ...place(key), x.created);
    keep(movements, "C02", "GloBE Loss Deferred Tax Asset used this year", ...place(key), -x.used);
  }
  for (const a of p.utpr.attribution) {
    keep(balances, "C03", "UTPR Top-up Tax not yet collected", a.jurisdiction, "", a.after);
    keep(movements, "C03", "UTPR Top-up Tax attributed this year", a.jurisdiction, "", a.tax);
  }
  const countries = p.tests.filter((t) => t.jv === null).map((t): KeptCountry => ({
    jurisdiction: t.jurisdiction, revenue1: Math.round(t.now.revenue), income1: Math.round(t.now.income), fanil1: Math.round(t.now.fanil ?? 0),
    revenue2: t.prior[0]?.revenue ?? null, income2: t.prior[0]?.income ?? null, fanil2: t.prior[0]?.fanil ?? null, onceOut: t.onceOut || !t.tcsh.applied,
  }));
  return { balances, movements, countries, records: stopped ? [] : made.records, messageRefId: stopped ? null : made.messageRefId };
}

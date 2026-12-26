/**
 * Turns the rows of the sheets into the figures of a year, and lists everything that does not fit. A trial balance that
 * cannot be read as a whole stays out with its reasons; an amount that only lacks a tag stays in and is listed.
 */
import { type Account, ACCOUNTS, accountOf } from "./accounts.ts";
import { codesOf, isKnown, p2Code, type Treatment, treat } from "./erp/codes.ts";
import { connectionOf, plain, tagOf } from "./erp/connection.ts";
import { type Entry, entryOf } from "./erp/entries.ts";
import { type Setting, settingOf, SETTINGS } from "./erp/info.ts";
import { told } from "./erp/overlaps.ts";
import { type Book, type Cell, type Row, toDay, toKey, toNumber, toYes } from "./erp/read.ts";
import { ARTICLES, KINDS, OUTSIDE, type Section, SECTIONS, type SheetKind, sheetOf } from "./erp/spec.ts";
import { type Adjustment, type Entity, type Interest, type Line, recalculated, type Rule, type YearData } from "./pillar2/calculate.ts";
import { definition, ELECTION_KEYS, type ElectionKey, type ElectionRecord, refusal, sameTarget, tooSoon } from "./pillar2/elections.ts";
import { isItem } from "./pillar2/items.ts";
import type { JurisdictionInputs } from "./pillar2/safe-harbours.ts";

/** stop: no return can be made before it is settled. */
export interface Fault { stops: boolean; sheet: SheetKind; row: number | null; text: string }
/** A trial balance that is not in the calculation. */
export interface Held { company: string; name: string | null; reasons: string[]; /** Accounts nobody has mapped. */ unmapped: { chart: string; account: string; name: string }[] }
/** An amount of the trial balance that somebody has to look at, or whose tags the engine settled by a rule. */
export interface Amount { row: number; company: string; name: string; account: string; accountName: string; target: Account; partner: string | null; amount: number; currency: string; code: string | null; issue: string | null; notes: string[] }
/** An account where the tagged trial balance and the plain one differ. */
export interface Difference { company: string; account: string; name: string; tagged: number; plain: number }
export interface Managed { code: string; entry: Entry; entityId: number | null; jurisdiction: string | null; year: number | null; partner: string | null; partnerId: number | null; value: string | number | boolean; row: number }
export interface Correction { section: Section; jurisdiction: string | null; entityId: number | null; type: string | null; original: string; row: number }
export type Info = Record<string, string | number | boolean | null>;

export interface Reading {
  info: Info;
  faults: Fault[];
  held: Held[];
  open: Amount[];
  settled: Amount[];
  differences: Difference[];
  /** null: the group itself cannot be made out. */
  data: YearData | null;
  managed: Managed[];
  corrections: Correction[];
  /** Pillar Two tax already in the books of each company, in its currency. */
  booked: Map<number, number>;
  /** The account of the ERP to post to, by company and account of the engine. */
  accountFor: (entityId: number, target: string) => string | null;
}

const text = (x: Cell | undefined) => String(x ?? "").trim();
const cents = (x: number) => Math.round(x * 100) / 100 || 0;
const few = (xs: string[]) => { const u = [...new Set(xs)]; return u.slice(0, 5).join(", ") + (u.length > 5 ? ` and ${u.length - 5} more` : ""); };
const show = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
const COUNTRY = /^[A-Z]{2}$/, CURRENCY = /^[A-Z]{3}$/;

export function readBook(book: Book): Reading {
  const faults: Fault[] = [], fault = (sheet: SheetKind, row: number | null, what: string, stops = true) => { faults.push({ stops, sheet, row, text: what }); };
  const rows = (kind: SheetKind) => book[kind] ?? [];
  /** A number of a column. What is not one is listed and read as missing. */
  const figure = (kind: SheetKind, r: Row, key: string): number | null => {
    const x = toNumber(r.cells[key] ?? null);
    if (x === undefined) fault(kind, r.row, `${sheetOf(kind).columns.find((c) => c.key === key)!.label} is not a number: ${text(r.cells[key])}`);
    return x ?? null;
  };
  const day = (kind: SheetKind, r: Row, key: string): string | null => {
    const x = toDay(r.cells[key] ?? null);
    if (x === undefined) fault(kind, r.row, `${sheetOf(kind).columns.find((c) => c.key === key)!.label} is not a date such as 2025-06-30: ${text(r.cells[key])}`);
    return x ?? null;
  };
  const wanted = (kind: SheetKind, r: Row, key: string): string => {
    const v = text(r.cells[key]);
    if (!v) fault(kind, r.row, `${sheetOf(kind).columns.find((c) => c.key === key)!.label} is missing`);
    return v;
  };

  // ---------------------------------------------------------------- settings
  const info: Info = Object.fromEntries(SETTINGS.map((s) => [s.field, null]));
  for (const r of rows("settings")) {
    const field = text(r.cells.field), s = settingOf(field);
    if (!s) { fault("settings", r.row, `There is no field ${field || "without a name"}`, false); continue; }
    if (r.cells.value === null || r.cells.value === undefined) continue;
    const v = setting(s, r.cells.value);
    if (v === undefined) fault("settings", r.row, `${s.label}: ${text(r.cells.value)} does not fit`); else info[field] = v;
  }
  for (const s of SETTINGS) if (s.required && info[s.field] === null && s.part === "Group and year") fault("settings", null, `${s.label} (${s.field}) is missing`);
  const { connection, faults: unconnected } = connectionOf(book.names, info.names_preset as string | null);
  for (const x of unconnected) fault("names", null, x);
  const year = Number(info.year), currency = String(info.currency ?? "");
  const blank: Reading = { info, faults, held: [], open: [], settled: [], differences: [], data: null, managed: [], corrections: [], booked: new Map(), accountFor: () => null };
  if (!info.year || !currency) return blank;

  // ---------------------------------------------------------------- control and ownership
  const entities: Entity[] = [], charts = new Map<number, string>(), partners = new Map<string, number>(), byCode = new Map<string, number>(), at = (id: number) => entities[id - 1];
  for (const r of rows("companies")) {
    const code = wanted("companies", r, "company"), key = toKey(code);
    if (!key) continue;
    if (byCode.has(key)) { fault("companies", r.row, `${code} is there twice. Interests belong in the sheet Ownership`); continue; }
    const jurisdiction = wanted("companies", r, "country").toUpperCase(), unit = wanted("companies", r, "currency").toUpperCase(), kinds = text(r.cells.kind).toUpperCase().split(/[\s,;+/]+/).filter(Boolean), method = text(r.cells.method).toUpperCase();
    if (jurisdiction && !COUNTRY.test(jurisdiction)) fault("companies", r.row, `The jurisdiction must have two letters, such as KR: ${jurisdiction}`);
    if (unit && !CURRENCY.test(unit)) fault("companies", r.row, `The currency must have three letters, such as KRW: ${unit}`);
    const odd = kinds.filter((k) => k !== "EQUITY" && !KINDS.some(([v]) => v === k));
    if (odd.length) fault("companies", r.row, `Unknown kind: ${odd.join(", ")}. Known are ${KINDS.map(([v]) => v).join(", ")}`);
    if (!["", "EQUITY", "FULL"].includes(method)) fault("companies", r.row, `Consolidation is empty or EQUITY: ${method}`);
    const excludedType = text(r.cells.excludedType).toUpperCase() || null, tinType = text(r.cells.tinType).toUpperCase() || "GIR3001", before = text(r.cells.before).toUpperCase().split(/[\s,;]+/).filter(Boolean);
    if (excludedType && !/^GIR100[1-8]$/.test(excludedType)) fault("companies", r.row, `Unknown kind of Excluded Entity: ${excludedType}`);
    if (!/^GIR300[1235]$/.test(tinType)) fault("companies", r.row, `Unknown kind of TIN: ${tinType}`);
    if (before.some((x) => !/^GIR7(0[1-9]|1\d|2[01])$/.test(x))) fault("companies", r.row, `The status before is a code from GIR701 to GIR721: ${before.join(" ")}`);
    const has = (k: string) => kinds.includes(k), id = entities.length + 1;
    entities.push({
      id, code, name: wanted("companies", r, "name") || code, jurisdiction, currency: unit, controllerId: null, isUpe: has("UPE"), equityMethod: method === "EQUITY" || has("EQUITY"), notJv: has("NOT_JV"), excluded: has("EXCLUDED"), investment: has("INVESTMENT"),
      insurance: has("INSURANCE"), securitisation: has("SECURITISATION"), flowThrough: has("FLOWTHROUGH"), hybrid: has("HYBRID"), pe: has("PE"), peStateless: has("PE_STATELESS"), employees: figure("companies", r, "employees") ?? 0,
      tin: text(r.cells.tin) || null, tinType, excludedType, changed: day("companies", r, "changed"), before,
    });
    byCode.set(key, id);
    partners.set(toKey(r.cells.partner) || key, id);
    charts.set(id, text(r.cells.chart).toUpperCase());
  }
  const company = (kind: SheetKind, r: Row, key: string): number | null => {
    const k = toKey(r.cells[key]);
    if (!k) return null;
    const id = byCode.get(k) ?? partners.get(k) ?? null;
    if (id === null) fault(kind, r.row, `${text(r.cells[key])} is not a company of the sheet Control`);
    return id;
  };
  for (const r of rows("companies")) {
    const id = byCode.get(toKey(r.cells.company)), controller = company("companies", r, "controller");
    if (id && controller) { if (controller === id) fault("companies", r.row, `${at(id).name} cannot control itself`); else at(id).controllerId ??= controller; }
  }
  const upes = entities.filter((e) => e.isUpe);
  if (!entities.length) fault("companies", null, "There are no companies");
  else if (!upes.length) fault("companies", null, "No company is marked UPE");
  for (const e of entities) if (!e.isUpe && e.controllerId === null && !e.equityMethod) fault("companies", null, `${e.name}: nobody controls it. Name the controlling company, or mark it EQUITY`);

  const interests: Interest[] = [], start = `${year}-01-01`, end = `${year}-12-31`;
  for (const r of rows("holdings")) {
    const outside = plain(r.cells.holder) === OUTSIDE, holderId = outside ? null : company("holdings", r, "holder"), investeeId = company("holdings", r, "company"), ratio = figure("holdings", r, "ratio"), profit = figure("holdings", r, "profit") ?? ratio;
    const from = day("holdings", r, "from"), until = day("holdings", r, "until");
    if (!outside && !text(r.cells.holder)) fault("holdings", r.row, "Holder is missing");
    if (ratio === null || !(ratio > 0 && ratio <= 100)) { fault("holdings", r.row, "The interest must be above 0 and at most 100"); continue; }
    if (profit === null || !(profit >= 0 && profit <= 100)) { fault("holdings", r.row, "The interest in the profits must be from 0 to 100"); continue; }
    if (investeeId === null || (!outside && holderId === null)) continue;
    if (from && until && from > until) { fault("holdings", r.row, "The interest ends before it starts"); continue; }
    if ((until && until < start) || (from && from > end)) { fault("holdings", r.row, `This interest was not held in ${year} and is left out`, false); continue; }
    interests.push({ holderId, investeeId, ratio: ratio / 100, profit: profit / 100, from, until });
  }
  const now = interests.filter((h) => (!h.from || h.from <= end) && (!h.until || h.until >= end));
  for (const e of entities) {
    const held = now.filter((h) => h.investeeId === e.id), sum = held.reduce((s, h) => s + h.ratio, 0), profits = held.reduce((s, h) => s + h.profit, 0);
    if (sum > 1 + 1e-8) fault("holdings", null, `${e.name}: the interests at the end of ${year} add up to ${show(sum * 100)}%`);
    else if (held.some((h) => h.holderId === null) && sum < 1 - 1e-8) fault("holdings", null, `${e.name}: the interests at the end of ${year}, outside owners included, add up to only ${show(sum * 100)}%`, false);
    if (profits > 1 + 1e-8) fault("holdings", null, `${e.name}: the interests in the profits at the end of ${year} add up to ${show(profits * 100)}%`);
    if (!e.isUpe && !e.excluded && !held.some((h) => h.holderId !== null && h.holderId !== e.id)) fault("holdings", null, `${e.name}: nobody in the group holds an interest in it at the end of ${year}`, false);
  }

  // ---------------------------------------------------------------- jurisdictions, rates, elections
  const rules: Rule[] = [], inputs: JurisdictionInputs[] = [];
  for (const r of rows("countries")) {
    const jurisdiction = wanted("countries", r, "country").toUpperCase();
    if (!jurisdiction) continue;
    if (rules.some((x) => x.jurisdiction === jurisdiction)) { fault("countries", r.row, `${jurisdiction} is there twice`); continue; }
    const on = (key: string): boolean | null => {
      const v = toYes(r.cells[key] ?? null);
      if (v === undefined) fault("countries", r.row, `${sheetOf("countries").columns.find((c) => c.key === key)!.label} is yes or no: ${text(r.cells[key])}`);
      return v ?? null;
    };
    const iir = on("iir") ?? false;
    rules.push({ jurisdiction, name: text(r.cells.name) || jurisdiction, iir, qiir: on("qiir") ?? iir, domesticIir: on("domesticIir") ?? false, selfIir: on("selfIir") ?? false, qutpr: on("qutpr") ?? false, qdmtt: on("qdmtt") ?? false });
    const n = (key: string) => figure("countries", r, key), x: JurisdictionInputs = {
      jurisdiction, onceOut: on("onceOut") ?? false, cbcrRevenue: n("cbcrRevenue"), cbcrProfit: n("cbcrProfit"), cbcrTax: n("cbcrTax"),
      revenue1: n("revenue1"), income1: n("income1"), fanil1: n("fanil1"), revenue2: n("revenue2"), income2: n("income2"), fanil2: n("fanil2"),
    };
    if ((x.revenue1 === null) !== (x.income1 === null) || (x.revenue2 === null) !== (x.income2 === null)) fault("countries", r.row, "GloBE Revenue and GloBE Income of an earlier year belong together");
    inputs.push(x);
  }
  const ruleless = [...new Set(entities.map((e) => e.jurisdiction))].filter((j) => j && !rules.some((x) => x.jurisdiction === j));
  if (ruleless.length) fault("countries", null, `Taken to have none of the rules, because they are not listed: ${ruleless.join(", ")}`, false);
  for (const j of ruleless) rules.push({ jurisdiction: j, name: j });
  rules.sort((a, b) => a.jurisdiction.localeCompare(b.jurisdiction));

  const rates: YearData["rates"] = [];
  for (const r of rows("rates")) {
    const of = figure("rates", r, "year"), unit = wanted("rates", r, "currency").toUpperCase(), average = figure("rates", r, "average");
    if (of !== year) { fault("rates", r.row, `The rate is for ${of ?? "no year"} and not for ${year}`, false); continue; }
    if (!(Number(average) > 0)) { fault("rates", r.row, "The average rate must be above 0"); continue; }
    rates.push({ currency: unit, average: average! });
  }
  const euro = currency === "EUR" ? 1 : rates.find((r) => r.currency === "EUR")?.average, given = info.eur_rate;
  if (euro && typeof given === "number" && Math.abs(given / euro - 1) > 0.5) fault("settings", null, `Group currency for one euro is ${given}, but ${currency === "EUR" ? "the group currency is the euro" : `Exchange rates has ${euro} for EUR`}. Check it, because the euro thresholds depend on it`, false);
  const unrated = [...new Set(entities.map((e) => e.currency))].filter((c) => c && c !== currency && !rates.some((r) => r.currency === c));
  if (unrated.length) fault("rates", null, `Exchange rates are missing: ${unrated.join(", ")}`);

  const listed: { r: Row; e: ElectionRecord }[] = [];
  for (const r of rows("elections")) {
    const code = text(r.cells.election), key = ELECTION_KEYS.find((k) => k.toLowerCase() === code.toLowerCase()), jurisdiction = text(r.cells.country).toUpperCase() || null, entityId = company("elections", r, "company");
    const from = figure("elections", r, "from"), until = figure("elections", r, "until");
    if (!key) { fault("elections", r.row, `Unknown election: ${code || "none"}`); continue; }
    const { scope } = definition(key);
    if (scope === "jurisdiction" ? !jurisdiction : scope === "entity" ? entityId === null : false) { fault("elections", r.row, `${key} is made for a ${scope === "entity" ? "company" : "jurisdiction"}, which is missing`); continue; }
    if (scope === "jurisdiction" && !entities.some((e) => e.jurisdiction === jurisdiction)) { fault("elections", r.row, `There is no company in ${jurisdiction}`, false); continue; }
    const e = entityId === null ? null : at(entityId);
    if (scope === "entity" && ((key === "1.5.3" && !e!.excluded) || ((key === "7.5" || key === "7.6") && !(e!.investment || e!.insurance)))) { fault("elections", r.row, `${key} can only be elected for ${key === "1.5.3" ? "an Excluded Entity" : "an Investment Entity"}`); continue; }
    if (!from || from < 2023) { fault("elections", r.row, "The Election Year is missing or before 2023"); continue; }
    listed.push({ r, e: { id: listed.length + 1, election: key, jurisdiction: scope === "jurisdiction" ? jurisdiction : null, entityId: scope === "entity" ? entityId : null, electionYear: from, revocationYear: until } });
  }
  const elections = listed.filter(({ r, e }, i) => {
    const why = refusal(e, year), again = tooSoon(listed.map((x) => x.e), e), twice = listed.findIndex((x) => x.e.election === e.election && sameTarget(x.e, e) && x.e.electionYear === e.electionYear) < i;
    const what = why ?? (again ? `After the revocation it can be elected again from ${again} on` : twice ? "The same election is there twice" : null);
    if (what) fault("elections", r.row, `${e.election}: ${what}. The election is left out`);
    return !what;
  }).map((x) => x.e);

  // ---------------------------------------------------------------- accounts
  const mapping = new Map<string, { account: Account | null; code: string | null }>(), nameOf = new Map<string, string>();
  for (const r of rows("accounts")) {
    const key = `${text(r.cells.chart).toUpperCase()}|${toKey(wanted("accounts", r, "account"))}`, target = toKey(r.cells.target), account = accountOf(target) ?? null, code = tagOf(text(r.cells.code) || null, connection);
    if (target && !account) fault("accounts", r.row, `The engine has no account ${target}`);
    if (code && !isKnown(code)) fault("accounts", r.row, `Unknown tag: ${code}`);
    if (text(r.cells.name)) nameOf.set(key, text(r.cells.name));
    mapping.set(key, { account, code: code && isKnown(code) ? code : null });
  }
  const accountFor = (entityId: number, target: string) => {
    for (const r of rows("accounts")) if (text(r.cells.chart).toUpperCase() === charts.get(entityId) && toKey(r.cells.target) === target) return text(r.cells.account);
    return null;
  };

  // ---------------------------------------------------------------- the trial balances
  const lines: Line[] = [], adjustments: Adjustment[] = [], held: Held[] = [], open: Amount[] = [], settled: Amount[] = [], booked = new Map<number, number>(), tagged = new Map<string, number>(), seen = new Set<number>();
  const sheets = new Map<string, Row[]>();
  for (const r of rows("balances")) { const k = toKey(r.cells.company); if (!sheets.has(k)) sheets.set(k, []); sheets.get(k)!.push(r); }
  for (const [code, list] of sheets) {
    const id = byCode.get(code) ?? null, e = id === null ? null : at(id), reasons: string[] = [], unmapped: Held["unmapped"] = [], chart = id === null ? "" : charts.get(id)!, strangers: string[] = [];
    if (!e) reasons.push(code ? `${code} is not in the sheet Control` : "Rows without a company code");
    const read = (r: Row, key: string) => {
      const x = toNumber(r.cells[key] ?? null);
      if (x === undefined) reasons.push(`Row ${r.row}: ${sheetOf("balances").columns.find((c) => c.key === key)!.label} is not a number: ${text(r.cells[key])}`);
      return x ?? null;
    };
    const parsed = list.map((r) => {
      const account = toKey(r.cells.account), key = `${chart}|${account}`, map = mapping.get(key), partner = toKey(r.cells.partner), name = text(r.cells.name) || nameOf.get(key) || "";
      const of = read(r, "year"), opening = read(r, "opening") ?? 0, closing = read(r, "closing"), base = read(r, "base"), rate = read(r, "rate"), movement = cents((closing ?? 0) - opening);
      if (of !== null && of !== year) reasons.push(`Row ${r.row}: the year is ${of} and not ${year}`);
      else if (of === null && !text(r.cells.year)) reasons.push(`Row ${r.row}: no fiscal year`);
      if (closing === null && !text(r.cells.closing)) reasons.push(`Row ${r.row}: no closing balance`);
      if (movement === 0 && base) reasons.push(`Row ${r.row}: there is a tag amount, but the movement of the year is 0. Put debits and credits in rows of their own`);
      if (!map?.account && !unmapped.some((x) => x.account === account)) unmapped.push({ chart, account: text(r.cells.account) || "no account", name });
      if (partner && !partners.has(partner) && !byCode.has(partner)) strangers.push(text(r.cells.partner));
      const partnerId = partner ? partners.get(partner) ?? byCode.get(partner) ?? null : null;
      if (partnerId !== null && partnerId === id) reasons.push(`Row ${r.row}: the counterparty is the company itself`);
      return { r, account, name, map, partnerId, opening: cents(opening), movement, base: base === null ? null : cents(base), rate, tag: tagOf(text(r.cells.code) || null, connection) };
    });
    if (unmapped.length && e) reasons.push(`Accounts without a mapping: ${few(unmapped.map((x) => x.account))}`);
    if (strangers.length) reasons.push(`Counterparties that are not in the group: ${few(strangers)}`);
    for (const k of ["opening", "movement"] as const) {
      const sum = cents(parsed.reduce((s, x) => s + x[k], 0));
      if (sum !== 0) reasons.push(`Debits and credits of ${k === "opening" ? "the opening balances" : "the year"} differ by ${show(Math.abs(sum))}. Check whether an account is missing`);
    }
    if (reasons.length || !e || id === null) { held.push({ company: code || "–", name: e?.name ?? null, reasons: [...new Set(reasons)], unmapped }); continue; }
    seen.add(id);
    // What is possible, but more often a mistake.
    const first = new Map<string, number>(), twice: string[] = [];
    for (const x of parsed) {
      if (!x.opening && !x.movement) continue;
      const k = JSON.stringify([x.account, x.partnerId, x.tag, x.opening, x.movement, x.base, x.rate]), before = first.get(k);
      if (before === undefined) first.set(k, x.r.row); else twice.push(`${before} and ${x.r.row}`);
      if (x.base !== null && Math.abs(x.base) > 10 * Math.abs(x.movement)) fault("balances", x.r.row, `The tag amount ${show(x.base)} is more than ten times the movement of the year, ${show(x.movement)}`, false);
    }
    if (twice.length) fault("balances", null, `${e.name}: ${twice.length > 1 ? `${twice.length} pairs of rows are` : "two rows are"} the same and count twice, such as rows ${twice[0]}`, false);
    for (const x of parsed) {
      const target = x.map!.account!, role = target.role, tag = x.tag ?? x.map!.code, partner = x.partnerId;
      tagged.set(`${id}|${x.account}`, cents((tagged.get(`${id}|${x.account}`) ?? 0) + x.opening + x.movement));
      // An opening balance has no treatment but the one of its account.
      if (x.opening !== 0) lines.push({ entityId: id, account: target.code, partnerId: partner, amount: x.opening, opening: true, p2Amount: null, p2Tag: role === "tangible" ? treat({ code: tag, base: null, rate: null, role, amount: x.opening, partner: partner !== null }).tag : null });
      if (x.movement === 0) continue;
      if (role === "p2_tax") booked.set(id, cents((booked.get(id) ?? 0) + x.movement));
      const t: Treatment = treat({ code: tag, base: x.base, rate: x.rate, role, amount: x.movement, partner: partner !== null });
      lines.push({ entityId: id, account: target.code, partnerId: partner, amount: x.movement, opening: false, p2Tag: t.tag, p2Amount: t.amount });
      for (const a of t.adjustments) adjustments.push({ entityId: a.partner ? partner! : id, sourceId: id, item: a.item, amount: a.amount, election: a.election ?? null, assumed: a.assumed ?? null, other: a.partner ? id : partner });
      const amount: Amount = { row: x.r.row, company: e.code, name: e.name, account: text(x.r.cells.account), accountName: x.name || target.name, target, partner: partner === null ? null : at(partner).name, amount: x.movement, currency: e.currency, code: tag, issue: t.issue, notes: t.notes.map(told) };
      if (t.issue) open.push(amount); else if (t.notes.length) settled.push(amount);
    }
  }
  for (const h of held) fault("balances", null, `The trial balance of ${h.name ?? h.company} is not in the calculation: ${h.reasons[0]}${h.reasons.length > 1 ? `, and ${h.reasons.length - 1} more` : ""}`);
  const absent = entities.filter((e) => !seen.has(e.id) && !e.excluded && !e.equityMethod && !held.some((h) => h.name === e.name));
  if (absent.length) fault("balances", null, `There is no trial balance of ${few(absent.map((e) => e.name))}. A company without any amounts needs one row with 0`);

  // ---------------------------------------------------------------- compared with the plain trial balance
  const differences: Difference[] = [], plainSums = new Map<string, number>(), compared = new Set<number>();
  for (const r of rows("check")) {
    const id = company("check", r, "company"), closing = figure("check", r, "closing"), of = figure("check", r, "year");
    if (id === null || closing === null || of !== year) continue;
    compared.add(id);
    const k = `${id}|${toKey(r.cells.account)}`;
    plainSums.set(k, cents((plainSums.get(k) ?? 0) + closing));
    if (text(r.cells.name)) nameOf.set(`${charts.get(id)}|${toKey(r.cells.account)}`, text(r.cells.name));
  }
  for (const k of new Set([...plainSums.keys(), ...tagged.keys()])) {
    const [id, account] = [Number(k.split("|")[0]), k.split("|")[1]], a = tagged.get(k) ?? 0, b = plainSums.get(k) ?? 0;
    if (!compared.has(id) || !seen.has(id) || a === b) continue;
    differences.push({ company: at(id).name, account, name: nameOf.get(`${charts.get(id)}|${account}`) ?? "", tagged: a, plain: b });
  }
  if (differences.length) fault("check", null, `The tagged trial balance and the plain one differ in ${differences.length} account${differences.length > 1 ? "s" : ""}`, false);

  // ---------------------------------------------------------------- brought forward, typed in, managed
  const brought: YearData["brought"] = [], undistributed: YearData["undistributed"] = [], carrying: YearData["carrying"] = [], managed: Managed[] = [], utprCash: Record<string, number> = {};
  for (const r of rows("entries")) {
    const code = text(r.cells.item).toUpperCase(), entry = entryOf(code), entityId = company("entries", r, "company"), typed = text(r.cells.country).toUpperCase(), of = figure("entries", r, "year");
    if (!entry) { fault("entries", r.row, `Unknown item: ${code || "none"}`); continue; }
    if (text(r.cells.company) && entityId === null) continue;
    if (entry.of === "company" && entityId === null) { fault("entries", r.row, `${code} is given for a company, which is missing`); continue; }
    const jurisdiction = typed || (entityId === null ? "" : at(entityId).jurisdiction);
    if (entry.of === "country" && !jurisdiction) { fault("entries", r.row, `${code} is given for a jurisdiction, which is missing`); continue; }
    if (typed && entityId !== null && typed !== at(entityId).jurisdiction) { fault("entries", r.row, `${at(entityId).name} is not in ${typed}`); continue; }
    if (entry.year && !of) { fault("entries", r.row, `${code} needs a year: ${entry.year}`); continue; }
    const v = value(entry, r.cells.value ?? null);
    if (v === undefined || v === null) { fault("entries", r.row, v === null ? `${code} has no value` : `${code}: ${text(r.cells.value)} does not fit. ${{ amount: "It must be a number", percent: "It must be a percentage from 0 to 100", yes: "It must be yes or no", text: "", code: entry.note ?? "" }[entry.value]}`); continue; }
    const partner = text(r.cells.partner) || null, known = partner === null ? null : partners.get(toKey(partner)) ?? byCode.get(toKey(partner)) ?? null, countryPartner = entry.partner?.startsWith("Jurisdiction");
    if (entry.partner && !partner && entry.effect === "return") { fault("entries", r.row, `${code} needs a counterparty: ${entry.partner}`); continue; }
    if (partner && (countryPartner ? !COUNTRY.test(partner.toUpperCase()) : known === null)) { fault("entries", r.row, countryPartner ? `The counterparty of ${code} is a jurisdiction of two letters: ${partner}` : `${partner} is not a company of the sheet Control`); continue; }
    if (entry.effect === "return") {
      const same = managed.some((m) => m.code === code && m.entityId === entityId && m.jurisdiction === (jurisdiction || null) && m.year === of && m.partner === partner);
      if (same) { fault("entries", r.row, `${code} is there twice for the same ${entry.of === "company" ? "company" : "jurisdiction"}`); continue; }
      managed.push({ code, entry, entityId, jurisdiction: jurisdiction || null, year: of, partner, partnerId: known, value: v, row: r.row });
      if (code === "M61") utprCash[jurisdiction] = Number(v);
      continue;
    }
    const amount = Number(v);
    if (code === "C01" || code === "C02" || code === "C03") {
      if (amount < 0) fault("entries", r.row, `${code} is a balance and cannot be negative`); else brought.push({ item: code, entityId, jurisdiction, amount });
    } else if (code === "C05") undistributed.push({ entityId: entityId!, amount });
    else if (code === "C06") carrying.push({ entityId: entityId!, accounting: amount, globe: 0 });
    else if (code === "C07") carrying.push({ entityId: entityId!, accounting: 0, globe: amount });
    else if (isItem(code)) adjustments.push({ entityId: entityId!, sourceId: entityId!, item: code, amount, election: null, assumed: null, other: known });
  }

  const recalculations: YearData["recalculations"] = [];
  for (const r of rows("recalculations")) {
    const jurisdiction = wanted("recalculations", r, "country").toUpperCase(), entityId = company("recalculations", r, "company"), of = figure("recalculations", r, "year"), n = (key: string) => figure("recalculations", r, key);
    const articles = wanted("recalculations", r, "articles").toUpperCase().split(/[\s,;]+/).filter(Boolean).map((x) => ARTICLES.find(([c, a]) => c === x || a === x)?.[0] ?? x), odd = articles.filter((x) => !ARTICLES.some(([c]) => c === x));
    if (odd.length) { fault("recalculations", r.row, `Unknown article: ${odd.join(", ")}`); continue; }
    if (!of || of >= year) { fault("recalculations", r.row, `The year must be before ${year}`); continue; }
    if (articles.includes("GIR2602") && of !== year - 5) fault("recalculations", r.row, `Article 4.4.4 concerns the fifth preceding year, ${year - 5}`, false);
    if (articles.includes("GIR2605") && of !== year - 4) fault("recalculations", r.row, `Article 7.3.5 concerns the fourth preceding year, ${year - 4}`, false);
    const income0 = n("income0"), tax0 = n("tax0"), sbie = n("sbie") ?? 0, topup0 = n("topup0"), income1 = n("income1") ?? income0, tax1 = n("tax1");
    if (income0 === null || tax0 === null || tax1 === null || income1 === null) { fault("recalculations", r.row, "Income and taxes as reported, and the recalculated taxes, are all needed"); continue; }
    const before = recalculated(income0, tax0, sbie);
    recalculations.push({ jurisdiction, entityId, articles, year: of, before: { ...before, topup: topup0 ?? before.topup }, after: recalculated(income1, tax1, sbie) });
  }

  const corrections: Correction[] = [];
  for (const r of rows("corrections")) {
    const section = SECTIONS.find((x) => x.toLowerCase() === text(r.cells.section).toLowerCase()), type = text(r.cells.type).toUpperCase() || null, original = wanted("corrections", r, "original");
    if (!section) { fault("corrections", r.row, `The section is one of ${SECTIONS.join(", ")}`); continue; }
    if (type && !/^OECD1?[0-3]$/.test(type)) { fault("corrections", r.row, `Unknown document type: ${type}`); continue; }
    const entityId = company("corrections", r, "company"), jurisdiction = text(r.cells.country).toUpperCase() || (entityId === null ? null : at(entityId).jurisdiction);
    if (((section === "Summary" && info.schema_version !== "2.0") || section === "JurisdictionSection") && !jurisdiction) { fault("corrections", r.row, `${section} needs a jurisdiction`); continue; }
    if (original) corrections.push({ section, jurisdiction, entityId, type, original, row: r.row });
  }

  const data: YearData = {
    settings: { name: String(info.group_name ?? ""), currency }, fiscalYear: { year, initialPhase: info.phase_start !== null },
    yearInputs: { eurRate: info.eur_rate as number | null, upeTaxRate: info.upe_tax_rate === null ? null : Number(info.upe_tax_rate) / 100, inScope: info.in_scope !== false },
    entities, accounts: ACCOUNTS, holdings: now.filter((h): h is Interest & { holderId: number } => h.holderId !== null).map(({ holderId, investeeId, ratio, profit }) => ({ holderId, investeeId, ratio, profit })), interests,
    rules, rates, lines, adjustments, elections, jurisdictionInputs: inputs, brought, undistributed, carrying, recalculations, utprCash,
  };
  // Without these there is no group to calculate.
  const usable = entities.length > 0 && upes.length > 0 && !unrated.length && entities.every((e) => COUNTRY.test(e.jurisdiction) && CURRENCY.test(e.currency));
  return { info, faults, held, open, settled, differences, data: usable ? data : null, managed, corrections, booked, accountFor };
}

/** undefined: the value does not fit the setting. */
function setting(s: Setting, x: Cell): string | number | boolean | null | undefined {
  const v = text(x);
  switch (s.type) {
    case "number": case "percent": { const n = toNumber(x); return s.field === "year" && n !== undefined && n !== null && !(Number.isInteger(n) && n >= 2023 && n < 2100) ? undefined : n; }
    case "yes": return toYes(x);
    case "date": return toDay(x);
    case "country": return COUNTRY.test(v.toUpperCase()) ? v.toUpperCase() : undefined;
    case "choice": return s.options!.find(([c]) => c.toLowerCase() === v.toLowerCase() || (/^\d/.test(c) && v !== "" && Number(c) === Number(v)))?.[0];
    default: return s.field === "currency" ? (CURRENCY.test(v.toUpperCase()) ? v.toUpperCase() : undefined) : v;
  }
}
function value(e: Entry, x: Cell): string | number | boolean | null | undefined {
  switch (e.value) {
    case "amount": return toNumber(x);
    case "percent": { const n = toNumber(x); return typeof n === "number" && (n < 0 || n > 100) ? undefined : n; }
    case "yes": return toYes(x);
    default: return text(x) || null;
  }
}
/** The tags an amount may carry on an account, for the screens. */
export const tagsFor = <T extends { roles: string[] }>(a: Account, codes: T[]) => codes.filter((c) => c.roles.includes(a.role));
export const namesOf = (code: string | null) => codesOf(code).map((c) => p2Code(c)?.name ?? c).join(", ");

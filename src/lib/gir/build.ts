/**
 * The GloBE Information Return as XML, schema GLOBEXML v1.0 (January 2025) or v2.0 (October 2026), from a calculated year.
 * It selects and adds up what the calculation holds and calculates no tax itself. Sources: the OECD's user guide to the
 * schema and the Link Model of github.com/matricist/oecd-pillar2-dx-model. Which jurisdiction receives which section follows
 * section 1(f) of the multilateral agreement on the exchange of GloBE information.
 */
import type { Correction, Info, Managed } from "../book.ts";
import { toKey } from "../erp/read.ts";
import type { Section, SheetKind } from "../erp/spec.ts";
import { EPS, leontief, zeros } from "../matrix.ts";
import { electedIn, type Interest, type Pillar2, type Recalculated, structureOf, type YearData } from "../pillar2/calculate.ts";
import { definition, type ElectionKey, inForce, sameTarget, type Target } from "../pillar2/elections.ts";
import type { GlobeResult } from "../pillar2/globe.ts";
import { ADJUSTMENTS, type ItemCode, type ItemGroup } from "../pillar2/items.ts";
import type { Amounts, UnitTest } from "../pillar2/safe-harbours.ts";
import type { Structure } from "../pillar2/structure.ts";
import { MINIMUM_RATE, sbieRates } from "../pillar2/topup.ts";
import { type Version, VERSIONS } from "./schema.ts";
import { amount, document, type Element, fraction, group, ratio, text, value, whole } from "./xml.ts";

export interface Problem {
  /** true: no return can be made before it is settled. */
  stops: boolean;
  text: string;
  /** The sheet where it is settled. */
  sheet?: SheetKind;
}
/** A record of the message with its reference, which the ERP keeps: a later correction names it. */
export interface RecordId { section: Section; jurisdiction: string | null; subgroup: string | null; type: string; docRefId: string; corrDocRefId: string | null }
export interface Return { version: Version; xml: string | null; /** What the file says, for the workbook. */ tree: Element | null; messageRefId: string; records: RecordId[]; problems: Problem[]; units: ReportedUnit[] }
/** One separately calculated part of a jurisdiction, as the screen lists it. */
export interface ReportedUnit { jurisdiction: string; subgroup: string | null; receivers: string[]; taxedBy: string[]; safeHarbour: boolean; etr: number | null; topup: number; qdmtt: number }

type Kind = "ce" | "moc" | "moce" | "ie" | "jv" | "stateless";
const SUMMARY_KIND: Record<Kind, string> = { ce: "GIR1101", moc: "GIR1102", moce: "GIR1103", ie: "GIR1104", jv: "GIR1105", stateless: "GIR1106" };
interface Unit {
  jurisdiction: string;
  members: number[];
  /** A subgroup is named by its kinds and the company at its top. */
  kinds: Kind[];
  top: number | null;
  calculated: Pillar2["groups"][number] | null;
  test: UnitTest | null;
}
const STATELESS = "X5";
const BANDS = [1, 5, 25, 50, 75, 100, 250];
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
/** The version of the schema a return follows, 1.0 where the setting is empty. */
export const versionOf = (info: Info): Version => VERSIONS.find((v) => Number(v) === Number(info.schema_version)) ?? "1.0";

export function informationReturn(d: YearData, p: Pillar2, input: { info: Info; managed: Managed[]; corrections: Correction[] }, options: { now: Date }): Return {
  const { info, managed, corrections } = input, setting = (field: string) => (info[field] === null || info[field] === undefined ? "" : String(info[field]).trim());
  const version = versionOf(info), v2 = version === "2.0", share = v2 ? ratio : fraction;
  const year = d.fiscalYear.year, opening = `${year}-01-01`;
  /** How a year is written: version 2.0 asks for the last day of the Fiscal Year. */
  const day = (y: number) => (v2 ? `${y}-12-31` : `${y}-01-01`);
  const s = p.structure, problems: Problem[] = [];
  const stop = (what: string, sheet?: SheetKind) => problems.push({ stops: true, text: what, sheet });
  const warn = (what: string, sheet?: SheetKind) => problems.push({ stops: false, text: what, sheet });
  const N = d.entities.map((_, i) => i), at = new Map(d.entities.map((e, i) => [e.id, i]));
  const base = (i: number): GlobeResult => p.base.get(d.entities[i].id)!;
  const member = (i: number) => s.ce[i] || s.jvmember[i];
  const jurOf = (i: number) => s.jur[i] ?? STATELESS;
  const law = new Map(d.rules.map((r) => [r.jurisdiction, r]));
  const upe = N.find((i) => s.groupUpe[i]) ?? null;
  const named = N.find((i) => toKey(d.entities[i].code) === toKey(setting("filer")));
  const filer = setting("filer") ? named ?? null : upe;
  const standard = setting("accounting_standard"), phaseStart = setting("phase_start") || null;

  // What keeps a return from being made, and what it cannot show.
  if (!d.yearInputs.inScope) stop(`The GloBE Rules do not apply to ${year} according to the setting in_scope, so there is no return.`, "settings");
  if (upe === null) stop("There is no Ultimate Parent Entity.", "companies");
  if (setting("filer") && named === undefined) stop(`The filer ${setting("filer")} is not in the sheet Control.`, "settings");
  if (!d.settings.name) stop("The name of the MNE Group is missing (group_name).", "settings");
  if (!standard) stop("The accounting standard of the consolidated statements is missing (accounting_standard).", "settings");
  const sbs = p.groupHarbours.sbs.applied;
  if (sbs && !v2) stop("The Side-by-Side Safe Harbour exists only in version 2.0 of the return. Choose 2.0 as the schema version (schema_version).", "settings");
  if (!v2 && d.entities.some((e) => e.tinType === "GIR3005")) stop("The kind of TIN GIR3005 exists only in version 2.0 of the return.", "companies");
  for (const i of N) if (s.ee[i] && !d.entities[i].excludedType) stop(`${d.entities[i].name}: the kind of Excluded Entity is missing.`, "companies");
  const numberless = N.filter((i) => !s.ee[i] && !d.entities[i].tin?.trim());
  if (numberless.length) warn(`Reported as NOTIN, because the TIN is missing: ${numberless.map((i) => d.entities[i].name).join(", ")}`, "companies");
  const undecided = d.entities.filter((e) => p.base.get(e.id)!.open.length > 0);
  if (undecided.length) warn(`Amounts without a tag are included on an assumption: ${undecided.map((e) => e.name).join(", ")}`, "balances");
  const elections = (key: ElectionKey) => d.elections.some((r) => r.election === key && inForce(r, year));
  if (elections("nmce")) warn("Simplified calculations for Non-Material Constituent Entities are not carried out. The return only states the election.", "elections");

  for (const m of managed) if (v2 && m.code === "M77" && !/^\d{4}$/.test(String(m.value).trim())) stop(`Entries, row ${m.row}: M77 is a year of four digits.`, "entries");

  // Managed items: each is placed once, and what finds no place is listed at the end.
  const placed = new Set<Managed>();
  const take = (list: Managed[]) => { for (const m of list) placed.add(m); return list; };
  const ofCompany = (i: number, code: string) => take(managed.filter((m) => m.code === code && m.entityId === d.entities[i].id));

  // Identification
  const reported = (i: number) => d.entities[i].tin?.trim() || null;
  const none = (name = "TIN") => value(name, "NOTIN", { unknown: "true", TypeOfTIN: "GIR3004" });
  const tin = (i: number, name = "TIN") => {
    const number = reported(i);
    return number ? value(name, number, { issuedBy: s.stateless[i] ? undefined : d.entities[i].jurisdiction, TypeOfTIN: d.entities[i].tinType }) : none(name);
  };
  const rules = (i: number) => {
    const r = s.jur[i] ? law.get(s.jur[i]) : undefined;
    const codes = [r?.qiir && !r.domesticIir && "GIR201", r?.qiir && r.domesticIir && "GIR202", r?.qutpr && "GIR203", r?.qdmtt && "GIR204"].filter(Boolean) as string[];
    // Only the UPE is asked for a Qualified Side-by-Side Regime.
    if (v2 && s.groupUpe[i] && p.groupHarbours.sbs.blocked === null) codes.push("GIR206");
    return codes.length ? codes : ["GIR205"];
  };
  const statuses = (i: number, s: Structure = p.structure) => {
    const e = d.entities[i], single = s.mocec[i] && s.size[s.mocId[i]] === 1;
    return ([
      [s.ce[i], "GIR301"],
      // One without a location keeps its income, as a Reverse Hybrid does (Article 3.5.1(c)).
      [e.flowThrough && !s.stateless[i], "GIR302"], [e.flowThrough && s.stateless[i], "GIR303"],
      [e.hybrid, "GIR304"], [e.pe || e.peStateless, "GIR305"], [d.entities.some((x) => (x.pe || x.peStateless) && x.controllerId === e.id), "GIR306"],
      [s.mope[i], "GIR307"], [s.mocId[i] >= 0 && !s.mope[i] && !single, "GIR308"], [single, "GIR309"],
      [s.ie[i] && !e.insurance, "GIR310"], [e.insurance, "GIR311"], [e.securitisation, "GIR312"], [s.jv[i], "GIR313"], [s.jvsub[i], "GIR314"], [electedIn(d, "nmce", { entityId: e.id }), "GIR315"], [s.ee[i], "GIR316"], [s.groupUpe[i] && setting("article_10_3_5") !== "", "GIR317"],
    ] as [boolean, string][]).flatMap(([on, code]) => (on ? [code] : []));
  };
  /** Under the Side-by-Side Safe Harbour a status counts only for a QDMTT: that of the company, or of an owner it is transparent to. */
  const underQdmtt = (i: number) => Boolean(law.get(d.entities[i].jurisdiction)?.qdmtt);
  const ownedUnderQdmtt = (i: number, seen: number[] = []): boolean => N.some((k) => k !== i && !seen.includes(k) && !s.ee[k] && holds(k, i)
    && (underQdmtt(k) || ((d.entities[k].hybrid || d.entities[k].flowThrough) && ownedUnderQdmtt(k, [...seen, i]))));
  const reportedStatus = (i: number, codes: string[], series: "GIR3" | "GIR7") => {
    if (!sbs || underQdmtt(i)) return codes;
    const kept = ownedUnderQdmtt(i) ? codes.filter((c) => ["02", "03", "04"].includes(c.slice(4))) : [];
    return kept.length ? kept : [series === "GIR3" ? "GIR319" : "GIR722"];
  };
  const identity = (i: number, excluded = false) => group("ID",
    text("Name", d.entities[i].name), !excluded && value("ResCountryCode", jurOf(i)), tin(i),
    !excluded && rules(i).map((c) => value("Rules", c)), (s.groupUpe[i] ? statuses(i) : reportedStatus(i, statuses(i), "GIR3")).map((c) => value("GlobeStatus", c)));
  /** In version 2.0 an Excluded Entity is named in the same place as any other UPE. */
  const ultimate = (i: number) => {
    const needed = !s.ee[i] || sbs;
    return group("ID", text("Name", d.entities[i].name), needed && value("ResCountryCode", jurOf(i)), tin(i), s.ee[i] && value("ExcludedUPE", excludedUpe(i)),
      value("SbSElection", p.groupHarbours.sbs.blocked === null ? sbs : null), (needed ? rules(i) : ["GIR208"]).map((c) => value("Rules", c)), statuses(i).map((c) => value("GlobeStatus", c)), value("Art10.3.5", setting("article_10_3_5")));
  };
  const excludedUpe = (i: number) => ({ GIR1001: "GIR601", GIR1002: "GIR602", GIR1003: "GIR603", GIR1004: "GIR604", GIR1005: "GIR605", GIR1006: "GIR606" } as Record<string, string>)[d.entities[i].excludedType ?? ""];

  // The units of the calculation: groups with an effective tax rate, and those a safe harbour spares one.
  const units: Unit[] = [
    ...p.tests.filter((t) => t.tcsh.applied || t.deMinimis.applied).map((t): Unit => ({ jurisdiction: t.jurisdiction, members: t.members, kinds: t.jv === null ? [] : ["jv"], top: t.jv, calculated: null, test: t })),
    ...p.groups.map((g): Unit => {
      const i = g.members[0], moc = s.mocId[i], single = moc >= 0 && s.size[moc] === 1, kinds: Kind[] = [];
      const top = s.stateless[i] ? i : moc >= 0 && !(single && s.ie[i]) ? moc : s.jvId[i];
      if (s.stateless[i]) kinds.push("stateless");
      else if (moc >= 0 && !(single && s.ie[i])) kinds.push(single ? "moce" : "moc");
      else if (s.jvmember[i]) kinds.push("jv");
      if (s.ie[i] && !s.stateless[i]) kinds.push("ie");
      return { jurisdiction: g.jurisdiction === "none" ? STATELESS : g.jurisdiction, members: g.members, kinds, top: top < 0 ? null : top, calculated: g, test: null };
    }),
  ];
  const jurisdictions = [...new Set(N.filter(member).map(jurOf))].sort();
  const unitsIn = (j: string) => units.filter((u) => u.jurisdiction === j);
  const subgroup = (u: Unit, name: string, code: (k: Kind) => string) =>
    u.kinds.length > 0 && group(name, u.top === null ? none() : tin(u.top), u.kinds.map((k) => value("TypeofSubGroup", code(k))));

  /** Version 2.0 names every unit by its kind and by a company at its top, the main calculation of a jurisdiction too. */
  const sheltered = (u: Unit) => Boolean(u.calculated && p.groupHarbours.utprsh.applied && upe !== null && u.jurisdiction === s.jur[upe]);
  const part = (u: Unit) => {
    const top = u.top ?? u.members.find((i) => !u.members.some((k) => k !== i && s.C[k][i])) ?? u.members[0], tested = u.test?.tcsh.applied;
    const kinds = u.kinds.length ? u.kinds.map((k) => (tested && k === "jv" ? "GIR1608" : SUMMARY_KIND[k].replace("GIR11", "GIR16"))) : [tested ? "GIR1607" : "GIR1601"];
    return group("Subgroup", tin(top), [...kinds, ...(!u.kinds.length && sheltered(u) ? ["GIR1609"] : [])].map((k) => value("TypeofSubGroup", k)));
  };

  // Who may tax a unit, and who receives which section.
  const undertaxed = (members: number[]) => sum(members.map((j) => p.utpr.byEntity[j]));
  const taxedBy = (u: Unit): string[] => {
    const by = new Set<string>();
    if (!sbs) for (const j of u.members) for (const i of N) if (s.Payable[i][j]) by.add(jurOf(i));
    if (law.get(u.jurisdiction)?.qdmtt) by.add(u.jurisdiction);
    if (undertaxed(u.members) > 0) for (const a of p.utpr.attribution) if (a.share > 0) by.add(a.jurisdiction);
    return [...by].sort();
  };
  const rightsIn = (j: string) => [...new Set(unitsIn(j).flatMap(taxedBy))].sort();
  const located = jurisdictions.filter((j) => j !== STATELESS && N.some((i) => s.ce[i] && s.jur[i] === j));
  const implementing = located.filter((j) => law.get(j)?.iir || law.get(j)?.qutpr);
  const home = filer === null ? [] : [d.entities[filer].jurisdiction];
  const upeHome = upe !== null && s.jur[upe] && implementing.includes(s.jur[upe]) ? [s.jur[upe]] : [];
  const receivers = (...lists: string[][]) => [...new Set([...home, ...lists.flat()])].sort();
  const forGeneral = receivers(implementing, located.filter((j) => law.get(j)?.qdmtt)), forSummary = receivers(implementing);
  const forSection = (j: string, u?: Unit) => receivers(upeHome, u ? taxedBy(u) : rightsIn(j));
  const receive = (list: string[]) => list.map((j) => value("RecJurCode", j));

  // ---------------------------------------------------------------- the message and its records
  const origin = filer === null ? "XX" : d.entities[filer].jurisdiction, stamp = options.now.toISOString().replace(/\D/g, "");
  const transmitting = setting("transmitting_country") || origin, receiving = setting("receiving_country") || transmitting;
  const kind = setting("message_type_indic") || "GIR101", correcting = kind === "GIR102", docType = setting("doc_type_indic") || (correcting ? "OECD2" : "OECD1");
  const messageRefId = setting("message_ref_id") || `${transmitting}${year}${receiving}${stamp}`, prefix = setting("doc_ref_prefix") || `${transmitting}${year}${stamp}`, timestamp = setting("timestamp") || options.now.toISOString().slice(0, 19);
  const isTest = (type: string) => type.length === 6;
  if (!messageRefId.startsWith(`${transmitting}${year}${receiving}`) || messageRefId.length > 170) stop(`The message reference ID must start with ${transmitting}${year}${receiving} and have at most 170 characters.`, "settings");
  if (!prefix.startsWith(`${transmitting}${year}`) || prefix.length > 190) stop(`The document reference IDs must start with ${transmitting}${year}, and doc_ref_prefix can have at most 190 characters.`, "settings");
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)?$/.test(timestamp)) stop("The time stamp must look like 2026-06-30T09:00:00.", "settings");
  if (receiving !== transmitting) warn(`The message goes from ${transmitting} to ${receiving}, as between tax administrations, but holds every record of the return. In an exchange, ${receiving} receives only the records that name it as RecJurCode.`, "settings");
  if (!correcting) {
    if (!/^OECD1?1$/.test(docType)) stop(`${docType} is only for a message with corrections. Set message_type_indic to GIR102, or doc_type_indic to OECD1 or OECD11.`, "settings");
    if (corrections.length) stop(`The sheet Corrections has rows, but the message type is ${kind}. A message holds either new records or corrections.`, "corrections");
  } else {
    if (!/^OECD1?[23]$/.test(docType)) stop(`In a message with corrections doc_type_indic is OECD2, OECD3, OECD12 or OECD13, and not ${docType}.`, "settings");
    if (!corrections.some((c) => c.section === "FilingInfo")) stop("A message with corrections needs a row for FilingInfo in the sheet Corrections: OECD0 with its last reference ID" + (v2 ? "." : " where it has not changed, or OECD2."), "corrections");
    if (v2 && corrections.filter((c) => c.section === "Summary").length > 1) stop("Version 2.0 has one Summary for the whole group, so Corrections can hold one row for it.", "corrections");
    for (const [i, c] of corrections.entries()) {
      const type = c.type ?? docType;
      if (/^OECD1?1$/.test(type)) stop(`Corrections, row ${c.row}: new records (${type}) cannot stand in a message with corrections.`, "corrections");
      if (/^OECD1?0$/.test(type) && c.section !== "FilingInfo") stop(`Corrections, row ${c.row}: only FilingInfo can be resent (${type}).`, "corrections");
      if (isTest(type) !== isTest(corrections[0].type ?? docType)) stop(`Corrections, row ${c.row}: test records and live records cannot stand in one message.`, "corrections");
      if (corrections.findIndex((x) => x.original === c.original) < i) stop(`Corrections, row ${c.row}: the reference ID ${c.original} is there twice.`, "corrections");
    }
    if (v2 && corrections.some((c) => c.section === "FilingInfo" && /2$/.test(c.type ?? docType))) stop("In version 2.0 FilingInfo cannot be corrected. Resend it as OECD0 with the corrected records, or delete the whole return (OECD3) and file a new one.", "corrections");
    if (corrections.some((c) => c.section === "FilingInfo" && /3$/.test(c.type ?? docType)) && corrections.some((c) => !/3$/.test(c.type ?? docType))) stop("FilingInfo can only be deleted together with every other record of the message.", "corrections");
  }
  const records: RecordId[] = [], met = new Set<Correction>();
  /** A record with its DocSpec, or nothing where a correction does not name it. */
  const recorded = (section: Section, about: { jurisdiction?: string; subgroup?: string | null; members?: number[] | null }, make: (docSpec: Element | null) => Element | null): Element | null => {
    if (kind === "GIR103" && section !== "FilingInfo") return null;
    let type = docType, original: string | null = null, docRefId = `${prefix}-${records.length + 1}`;
    if (correcting) {
      const c = corrections.find((x) => !met.has(x) && x.section === section && (about.jurisdiction === undefined || x.jurisdiction === about.jurisdiction)
        && (!about.members || (x.entityId === null ? !about.subgroup || unitsIn(about.jurisdiction!).length === 1 : about.members.includes(at.get(x.entityId)!))));
      if (!c) return null;
      met.add(c);
      type = c.type ?? docType;
      // Resent data keep the reference they had.
      if (/0$/.test(type)) docRefId = c.original; else original = c.original;
    }
    records.push({ section, jurisdiction: about.jurisdiction ?? null, subgroup: about.subgroup ?? null, type, docRefId, corrDocRefId: original });
    return make(group("DocSpec", value("stf:DocTypeIndic", type), value("stf:DocRefId", docRefId), value("stf:CorrDocRefId", original)));
  };

  const band = (prefix: "GIR14" | "GIR15" | "GIR32", x: number) => {
    if (whole(x) <= 0) return `${prefix}01`;
    if (d.yearInputs.eurRate === null) return null;
    const millions = x / d.yearInputs.eurRate / 1e6, k = BANDS.findIndex((b) => millions < b);
    return `${prefix}0${k < 0 ? 9 : k + 2}`;
  };
  if (d.yearInputs.eurRate === null && p.groups.some((g) => whole(g.topup) > 0 || whole(g.qdmtt) > 0)) stop("The euro rate is missing (eur_rate). The return states Top-up Tax in ranges of euros.", "settings");

  // ---------------------------------------------------------------- 1.3 corporate structure
  type Owner = { type: string; who: number | null; ratio: number };
  /** Who holds each company, given the direct interests. An interest held through Excluded Entities is reported for the company that holds it. */
  const ownersOf = (interests: { holderId: number | null; investeeId: number; ratio: number }[]) => {
    const X = zeros(N.length);
    for (const h of interests) if (h.holderId !== null) X[at.get(h.holderId)!][at.get(h.investeeId)!] += h.ratio;
    const through = leontief(X.map((row, i) => row.map((x) => (s.ee[i] ? x : 0))));
    const looked = X.map((row, i) => N.map((j) => (s.ee[i] ? 0 : sum(N.map((k) => row[k] * through[k][j])))));
    return (j: number): Owner[] => {
      const known = N.filter((i) => member(i) && i !== j && looked[i][j] > EPS);
      const excluded = sum(N.filter((i) => s.ee[i]).map((i) => X[i][j])) - sum(known.map((i) => looked[i][j] - X[i][j]));
      const outside = 1 - sum(known.map((i) => looked[i][j])) - excluded - X[j][j];
      return [...known.map((i) => ({ type: s.groupUpe[i] ? "GIR801" : s.jv[i] ? "GIR803" : s.jvsub[i] ? "GIR804" : "GIR802", who: i, ratio: looked[i][j] })),
        { type: "GIR805", who: null, ratio: excluded }, { type: "GIR806", who: null, ratio: outside }].filter((o) => o.ratio > 5e-5);
    };
  };
  const ownership = (name: string, percentage: string, owners: Owner[]) => owners.map((o) => group(name, value("OwnershipType", o.type), o.who === null ? none() : tin(o.who), share(percentage, o.ratio)));
  const owners = ownersOf(d.holdings), holds = (i: number, k: number) => d.holdings.some((h) => h.holderId === d.entities[i].id && h.investeeId === d.entities[k].id && h.ratio > EPS);
  /** The days in the year on which the owners or the status of a company changed. */
  const next = (date: string) => new Date(Date.parse(date) + 864e5).toISOString().slice(0, 10), before = (date: string) => new Date(Date.parse(date) - 864e5).toISOString().slice(0, 10);
  const heldOn = (date: string) => d.interests.filter((h: Interest) => (!h.from || h.from <= date) && (!h.until || h.until >= date));
  const changesOf = (j: number) => {
    const e = d.entities[j], own = d.interests.filter((h) => h.investeeId === e.id), key = (o: Owner[]) => o.map((x) => `${x.type}${x.who}${Math.round(x.ratio * 1e4)}`).join();
    const dates = new Set([...own.map((h) => h.from), ...own.map((h) => h.until && next(h.until)), e.changed].filter((x): x is string => Boolean(x) && x! >= opening && x! <= `${year}-12-31`));
    return [...dates].sort().flatMap((date) => {
      const held = heldOn(before(date)), then = ownersOf(held)(j);
      if (date !== e.changed && key(then) === key(ownersOf(heldOn(date))(j))) return [];
      // The status that follows from the interests of the day before; who controls whom is only known for the end of the year.
      const was = structureOf({ ...d, holdings: held.flatMap(({ holderId, ...h }) => (holderId === null ? [] : [{ holderId, ...h }])) });
      const joined = !s.groupUpe[j] && !then.some((o) => o.type !== "GIR806");
      const status = e.before.length && (date === e.changed || !e.changed) ? e.before : joined ? ["GIR721"]
        : [...statuses(j, was).flatMap((c) => (c < "GIR316" ? [`GIR7${c.slice(4)}`] : c === "GIR316" ? ["GIR719"] : c === "GIR317" ? ["GIR720"] : [])), ...(was.pope[j] ? ["GIR716"] : was.ipe[j] ? ["GIR717"] : [])];
      const asked = reportedStatus(j, status, "GIR7");
      if (sbs) {
        // Only what changed the status, or brought the company under a QDMTT.
        const now = statuses(j).flatMap((c) => (c < "GIR316" ? [`GIR7${c.slice(4)}`] : [])), same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
        if (same(asked.filter((c) => c !== "GIR716" && c !== "GIR717"), reportedStatus(j, now, "GIR7"))) return [];
      }
      return [{ date, status: asked, owners: status.includes("GIR719") ? [] : then }];
    });
  };
  const changed = new Map(N.map((i) => [i, changesOf(i)]));
  const change = (j: number) => changed.get(j)!.map((c) => group("OwnershipChange", value("ChangeDate", c.date), c.status.map((x) => value("PreGlobeStatus", x)), ownership("PreOwnership", "PreOwnershipPercentage", c.owners)));
  const charging = (i: number, j: number) => s.qiir[i] && s.Payable[i][j];
  const parent = (i: number) => {
    if (sbs || !(s.pope[i] || s.ipe[i]) || !s.qiir[i]) return null;
    // A Parent Entity higher up that applies the rule in its place, for at least one company below.
    const above = N.filter((k) => k !== i && s.qiir[k] && (s.ipe[i] ? (s.upe[k] || s.ipe[k]) && s.C[k][i] : s.pope[k] && Math.abs(s.Y[k][i] - 1) < EPS)
      && N.some((j) => s.Candidate[i][j] && !s.Payable[i][j] && s.Candidate[k][j]));
    const highest = above.find((k) => !above.some((x) => s.C[x][k]));
    return group("QIIR", value("POPE-IPE", s.pope[i] ? "GIR901" : "GIR902"), highest !== undefined && group("Exception",
      group("ExceptionRule", value(s.pope[i] ? "Art2.1.5" : "Art2.1.3", true)), tin(highest)));
  };
  const anyUtpr = located.some((j) => law.get(j)?.qutpr);
  const backstop = (j: number) => {
    if (sbs || !anyUtpr || (p.groupHarbours.utprsh.applied && upe !== null && s.jur[j] === s.jur[upe])) return null;
    const phase = d.fiscalYear.initialPhase, needless = phase || N.some((i) => s.groupUpe[i] && charging(i, j));
    return group("QUTPR", value("Art9.3", phase), !needless && [share("AggOwnership", sum(N.map((i) => s.Charged[i][j]))), value("UPEOwnership", s.residual[j] <= EPS)]);
  };
  const structure = group("CorporateStructure",
    upe !== null && group("UPE", v2 ? ultimate(upe) : s.ee[upe]
      ? group("ExcludedUPE", value("ExcludedUPEStatus", excludedUpe(upe)), value("Art10.3.5", setting("article_10_3_5")), identity(upe, true))
      : group("OtherUPE", identity(upe), value("Art10.3.5", setting("article_10_3_5")))),
    N.filter((i) => member(i) && !s.groupUpe[i]).map((i) => group("CE", identity(i), change(i), ownership("Ownership", "OwnershipPercentage", owners(i)), parent(i), backstop(i))),
    N.filter((i) => s.ee[i] && !s.groupUpe[i]).map((i) => group("ExcludedEntity", text("Name", d.entities[i].name), value("Type", d.entities[i].excludedType), value("Change", changed.get(i)!.length > 0))),
    value("UnreportChangeCorpStr", info.unreported_change ?? false), v2 && value("NoPreviousRFYChanges", info.structure_unchanged ?? false));
  if (upe !== null && s.ee[upe] && /GIR100[78]/.test(d.entities[upe].excludedType ?? "")) stop(`${d.entities[upe].name}: this kind of Excluded Entity is not possible for an Ultimate Parent Entity.`, "companies");

  // ---------------------------------------------------------------- 1.4 summary
  const nameOf = (u: Unit) => (u.kinds.length ? (u.top === null ? "" : d.entities[u.top].name) || "Stateless" : null);
  const harboursOf = (u: Unit): (string | null | false)[] => {
    const t = u.test;
    return t ? (t.tcsh.applied ? [t.tcsh.deMinimis && "GIR1203", t.tcsh.simplifiedEtr && "GIR1204", t.tcsh.routine && "GIR1205"] : ["GIR1201"]) : p.groupHarbours.utprsh.applied && upe !== null && u.jurisdiction === s.jur[upe] ? ["GIR1206"] : [];
  };
  const summary = (u: Unit) => {
    const by = taxedBy(u), g = u.calculated, harbours = harboursOf(u);
    // Without a jurisdiction that may tax it, only its name is reported.
    return recorded("Summary", { jurisdiction: u.jurisdiction, subgroup: nameOf(u), members: u.members }, (docSpec) => group("Summary", receive(forSummary), group("Jurisdiction", value("JurisdictionName", u.jurisdiction), by.length > 0 && subgroup(u, "Subgroup", (k) => SUMMARY_KIND[k])),
      by.length > 0 && [
        by.map((j) => group("JurWithTaxingRights", value("JurisdictionName", j))),
        harbours.map((c) => value("SafeHarbour", c || null)),
        value("ETRRange", g ? etrRange(g) : "GIR1314"), ...results(g),
      ], docSpec));
  };
  type Calculated = Pillar2["groups"][number];
  const etrRange = (g: Calculated) => (g.etr === null ? null : `GIR13${String(Math.min(Math.floor(Math.max(g.etr, 0) / 0.025 + 1e-9), 12) + 1).padStart(2, "0")}`);
  const results = (g: Calculated | null) => [
    g && group("SBIE", value("NotApplicable", whole(g.sbie) === 0), value("NoTut", g.sbie > 0 && g.rate > 0 && g.excessProfit === 0)),
    value("QDMTTut", band("GIR14", g?.qdmtt ?? 0)), value("GLoBETut", band("GIR15", g?.topup ?? 0))];
  /** Version 2.0 has one Summary for the whole group. Under the Side-by-Side Safe Harbour there is none. */
  const summaryOfAll = (list: Unit[]) => !sbs && list.length > 0 && recorded("Summary", {}, (docSpec) => group("Summary", receive(forSummary), list.map((u) => {
    const by = taxedBy(u), g = u.calculated;
    return group("SummaryInformation", group("Jurisdiction", value("JurisdictionName", u.jurisdiction), by.length > 0 && u.kinds.length > 0 && part(u)), by.length > 0 && [
      by.map((j) => value("JurWithTaxingRights", j)), harboursOf(u).map((c) => value("SafeHarbour", c || null)), g && g.netIncome > 0 && value("ETRRange", etrRange(g)), ...results(g),
      value("BenefitsAmount", band("GIR32", figure(u, "M35"))), law.get(u.jurisdiction)?.qdmtt && value("QDMTTNeutralisation", held(u, "M60"))]);
  }), docSpec));

  // ---------------------------------------------------------------- elections
  /** The record to report: in force, or revoked not longer than four years ago. */
  const record = (key: ElectionKey, target: Partial<Target>) => d.elections
    .filter((r) => r.election === key && sameTarget(r, { jurisdiction: null, entityId: null, ...target }) && r.electionYear <= year
      && (inForce(r, year) || (r.revocationYear !== null && r.revocationYear <= year && (definition(key).term === "once" || year <= r.revocationYear + 4))))
    .sort((a, b) => b.electionYear - a.electionYear)[0];
  /** Managed items of a jurisdiction: those that name a member of the unit, and for its main part those that name nobody. */
  const ofUnit = (u: Unit, code: string) => managed.filter((m) => m.code === code && m.jurisdiction === u.jurisdiction
    && (m.entityId !== null ? u.members.includes(at.get(m.entityId)!) : !u.kinds.length || unitsIn(u.jurisdiction).length === 1));
  const has = (u: Unit, codes: string[]) => codes.some((c) => ofUnit(u, c).length > 0);
  const held = (u: Unit, code: string, when?: (m: Managed) => boolean) => take(ofUnit(u, code).filter((m) => !when || when(m)))[0]?.value;
  const figure = (u: Unit, code: string, when?: (m: Managed) => boolean) => Number(held(u, code, when) ?? 0);
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, k) => `M${from + k}`);
  const yearsOf = (u: Unit, codes: string[]) => [...new Set(codes.flatMap((c) => ofUnit(u, c)).map((m) => m.year!))].sort();
  const lasting = (name: string, key: ElectionKey, target: Partial<Target>, more?: () => (Element | null | false)[]) => {
    const r = record(key, target);
    return r ? group(name, value("Status", inForce(r, year)), value("ElectionYear", day(r.electionYear)), r.revocationYear !== null && r.revocationYear <= year && value("RevocationYear", day(r.revocationYear)), more?.() ?? []) : null;
  };
  /** An annual election. Version 2.0 also says that it was not made. */
  const yearly = (name: string, key: ElectionKey, target: Partial<Target>, silent = false) => { const made = electedIn(d, key, target); return (made || (v2 && !silent)) && value(name, made); };
  const ofJurisdiction = (u: Unit) => {
    const j = { jurisdiction: u.jurisdiction }, silent = !u.calculated;
    const investor = u.members.find((i) => record("3.2.1c", { entityId: d.entities[i].id }));
    return group("Election",
      yearly("Art3.2.6", "3.2.6", j, silent), yearly("Art4.1.5", "4.1.5", j, silent), yearly("Art4.6.1", "4.6.1", j, silent), yearly("Art5.3.1", "5.3.1", j, silent),
      lasting("Art3.2.2", "3.2.2", j), lasting("Art3.2.5", "3.2.5", j), lasting("Art3.2.8", "3.2.8", j), lasting("NoDefTaxAllocation", "4.3.2", j), lasting("Art4.5", "4.5", j),
      investor !== undefined && lasting("Art3.2.1.c", "3.2.1c", { entityId: d.entities[investor].id }, () => [v2 ? amount("InclusionEquityGainLoss", figure(u, "M05")) : null, ...["QualOwnerIntentBalance", "Additions", "Reductions", "OutstandingBalance"].map((n, k) => amount(n, figure(u, `M0${k + 1}`)))]),
      yearly("SimplifiedReporting", "8.1.4", j, silent));
  };
  const distributors = N.filter((k) => record("7.6", { entityId: d.entities[k].id }));
  const received = (i: number, k: number, code: string) => managed.filter((m) => m.code === code && m.entityId === d.entities[i].id && m.partnerId === d.entities[k].id);
  const ofEntity = (i: number) => {
    const e = { entityId: d.entities[i].id };
    return group("Elections", lasting("Art1.5.3", "1.5.3", e), yearly("SimplCalculations", "nmce", e), v2 ? value("Art3.2.1", ofCompany(i, "M72")[0]?.value ?? false) : ofCompany(i, "M72").map((m) => value("Art3.2.1", m.value)), lasting("Art3.2.1b", "3.2.1b", e), lasting("Art3.2.1c", "3.2.1c-fx", e),
      ofCompany(i, "M73").map((m) => group("Art6.3.4", value("FYTriggerEvent", day(m.year!)), v2 && value("ElectionYear", day(Number(ofCompany(i, "M77").find((x) => x.year === m.year)?.value ?? m.year))), group("Inclusion", value(`Art6.3.4.c.${m.value}`, true)))),
      v2 ? yearly("Art4.4.7OneYear", "4.4.7", e) : lasting("Art4.4.7", "4.4.7", e), lasting("Art4.5.6", "4.5.6", e),
      lasting("Art7.5", "7.5", e, () => N.filter((k) => member(k) && k !== i && holds(k, i)).map((k) => tin(k, "CEOwnerTIN"))),
      // The owner reports what it received from each Investment Entity under the method.
      distributors.filter((k) => ["M74", "M75", "M76"].some((c) => received(i, k, c).length)).map((k) => lasting("Art7.6", "7.6", { entityId: d.entities[k].id }, () => {
        const x = (c: string) => Number(take(received(i, k, c))[0]?.value ?? 0);
        return [amount("ActualDeemedDist", x("M74")), amount("LocalCreditableTaxGross", x("M75")), share("ShareOfUndistNetGlobeInc", x("M76") / 100), tin(k, "InvestmentEntityTIN"), v2 && tin(i, "CEOwnerTIN")];
      })));
  };

  // ---------------------------------------------------------------- 3.2 effective tax rate
  const codes = (g: ItemGroup): ItemCode[] => ADJUSTMENTS.filter((a) => a.group === g).map((a) => a.code);
  const lossElected = (u: Unit) => Boolean(u.calculated && p.loss[u.calculated.key]);
  /** Additions and reductions of an item. With the GloBE Loss Election no deferred tax counts (Article 4.5). */
  const sides = (g: GlobeResult, code: ItemCode, noDeferred: boolean): [number, number] => {
    if (code !== "GIR2416") return [g.additions[code] ?? 0, g.reductions[code] ?? 0];
    return noDeferred ? [0, 0] : [Math.max(g.deferred, 0), Math.min(g.deferred, 0)];
  };
  /** One element for each company and item, with one amount for each side. */
  const paired = (name: string, g: GlobeResult, of: ItemGroup, noDeferred: boolean) => codes(of).map((code) => {
    const both = sides(g, code, noDeferred).filter((x) => whole(x) !== 0);
    return both.length > 0 && group(name, both.map((x) => amount("Amount", x)), value("AdjustmentItem", code));
  });
  /** One element for each item and side of a group. */
  const totals = (name: string, u: Unit, of: ItemGroup, rename = (c: ItemCode): string => c, more?: (code: ItemCode) => Element | null) => codes(of).flatMap((code) =>
    [0, 1].map((k) => sum(u.members.map((i) => sides(base(i), code, lossElected(u))[k] * (of === "income" ? 1 : s.alpha[i])))).map((x) => whole(x) !== 0 && group(name, amount("Amount", x), value("AdjustmentItem", rename(code)), more?.(code))));
  /** International shipping (Article 3.3) of a company, in group currency. */
  const shipping = (i: number) => {
    if (!range(81, 89).some((c) => managed.some((m) => m.code === c && m.entityId === d.entities[i].id))) return null;
    const x = (c: string) => Number(ofCompany(i, c)[0]?.value ?? 0) * p.payable[i].rate, words = (c: string) => String(ofCompany(i, c)[0]?.value ?? "").toUpperCase().split(/[\s,;]+/).filter(Boolean);
    const main = words("M81"), ancillary = words("M84");
    if (!main.length || main.some((c) => !/^GIR210[1-6]$/.test(c))) stop(`${d.entities[i].name}: International Shipping Income needs its category, GIR2101 to GIR2106 (M81).`, "entries");
    if (ancillary.length > 1 || ancillary.some((c) => !/^GIR220[1-5]$/.test(c)) || (!ancillary.length && (x("M85") || x("M86")))) stop(`${d.entities[i].name}: Qualified Ancillary International Shipping Income needs one category, GIR2201 to GIR2205 (M84).`, "entries");
    const income = x("M82") - x("M83"), more = x("M85") - x("M86");
    return { income, more, element: group("IntShippingIncome",
      group("InternationalShipIncome", amount("Total", income), main.map((c) => value("Category", c)), amount("Revenue", x("M82")), amount("Costs", x("M83"))),
      group("QualifiedAncShipIncome", amount("Total", more), value("Category", ancillary[0] ?? "GIR2201"), amount("Revenue", x("M85")), amount("Costs", x("M86"))),
      group("SubstanceExclusion", amount("PayrollCosts", x("M87")), amount("TangibleAssets", x("M88"))), amount("CoveredTaxes", x("M89"))) };
  };
  const shippingOf = (u: Unit) => {
    const list = u.members.flatMap((i) => shipping(i) ?? []);
    if (!list.length) return null;
    // Article 3.3.4: ancillary income counts up to half of the International Shipping Income of the jurisdiction.
    const income = sum(list.map((x) => x.income)), more = sum(list.map((x) => x.more)), cap = Math.max(income, 0) / 2;
    return group("IntShippingIncome", !v2 && amount("Total", income + Math.min(more, cap)), amount("TotalIntShipIncome", income), amount("FiftyPercentCap", cap), amount("TotalQualifiedAncIncome", more), more > cap && amount("ExcessOfCap", more - cap));
  };
  /** GIR2702 is the loss asset of Article 4.5, which only a group has, so the codes after GIR2401 move by one. */
  const final = (c: ItemCode) => { const k = Number(c.slice(5)); return `GIR27${String(k === 1 ? 1 : k + 1).padStart(2, "0")}`; };

  const companyPart = (i: number, u: Unit) => {
    const g = base(i), off = lossElected(u), moves = g.transfers.filter((m) => whole(m.amount) !== 0);
    // Transactions within one jurisdiction are no cross-border adjustments; their amounts stay among the adjustments below.
    const cross = g.cross.filter((c) => jurOf(at.get(c.other)!) !== jurOf(i) && (whole(c.additions) !== 0 || whole(c.reductions) !== 0));
    return group("CEComputation",
      group("AdjustedFANIL", v2 ? amount("Post3.4and3.5FANIL", g.fanil + g.transferred) : [amount("Total", g.fanil + g.transferred), amount("FANIL", g.fanil)], group("Adjustment", moves.map((m) => {
        const k = at.get(m.other)!;
        return group("MainEntityPEandFTE", v2 && amount("FANIL", g.fanil), value("Basis", m.basis), tin(k, "OtherTIN"), value("ResCountryCode", jurOf(k)), amount("Additions", Math.max(m.amount, 0)), amount("Reductions", Math.max(-m.amount, 0)));
      }), cross.map((c) => {
        const k = at.get(c.other)!;
        return group("CrossBorderAdjustments", value("Basis", c.basis), tin(k, "OtherTIN"), value("ResCountryCode", jurOf(k)), amount("Additions", c.additions), amount("Reductions", c.reductions));
      }))),
      group("NetGlobeIncome", amount("Total", g.income), paired("Adjustments", g, "income", off), shipping(i)?.element),
      group("AdjustedIncomeTax", amount("Total", g.currentTax + g.allocated), amount("IncomeTax", g.currentTax), g.allocations.map(({ other, basis, amount: x }) => {
        const k = at.get(other)!;
        return whole(x) !== 0 && group("CrossAllocation", value("Basis", basis), tin(k, "OtherTIN"), value("ResCountryCode", jurOf(k)), amount(x > 0 ? "Additions" : "Reductions", Math.abs(x)));
      })),
      // Of an Investment Entity, the amount under Article 7.4.3: the group's share, and in full what is allocated to it.
      group("AdjustedCoveredTax", amount("Total", p.distributing[i] ? 0 : (g.covered - g.allocated - (off ? g.deferred : 0)) * s.alpha[i] + g.allocated), v2 && amount("CurrentTaxExpense", g.currentTax + g.allocated), paired("Adjustments", g, "tax", off),
        // Version 1.0 has no place for the effect of recasting here, only in the figures of the group.
        group("DeferTaxAdjustAmt", amount("Total", off ? 0 : g.deferred), amount("DeferTaxExpense", off ? 0 : g.deferredExpense), !off && paired("Adjustment", g, "deferred", off),
          v2 && !off && group("Recast", whole(g.recastHigher) !== 0 && amount("Higher", g.recastHigher), whole(g.recastLower) !== 0 && amount("Lower", g.recastLower)))),
      tin(i), ofEntity(i), ofCompany(i, "M71").map((m) => text("OtherFAS", String(m.value))));
  };
  /** The recapture accounts of Article 4.4.4, which belong to one adjustment of the unit. */
  const recapture = (u: Unit, mine: boolean) => {
    const x = (code: string) => (mine ? figure(u, code) : 0), balances = (first: number) => ["AmountPreTransition", "AmountOutBalance", "AmountUnjustified"].map((n, k) => amount(n, x(`M${first + k}`)));
    return group("RecaptureDeferred", amount("DTLRFYMinus5", x("M11")), amount("RecapDTLRFYMinus5", x("M12")), amount("DTLRFY", x("M13")),
      group("AggregateDTL", group("ReportingFiscalYear", balances(14)), group("PriorFiscalYear", balances(17))))!;
  };
  const transition = (u: Unit) => yearsOf(u, range(20, 30)).flatMap((y) => {
    const of = (m: Managed) => m.year === y, x = (code: string, name: string) => ofUnit(u, code).some(of) && amount(name, figure(u, code, of));
    if (y > year) stop(`The Transition Year of ${u.jurisdiction} is after ${year}.`, "entries");
    held(u, "M20", of);
    const disposers = [...new Set(range(27, 30).flatMap((c) => ofUnit(u, c).filter(of)).map((m) => m.partner!.toUpperCase()))];
    const disposal = (from: string) => group("Disposal", value("ResCountryCode", from), ["NetDTADTL", "CarryingValue", "TaxPaid", "DTADTL"].map((n, k) => amount(n, figure(u, `M${27 + k}`, (m) => of(m) && m.partner!.toUpperCase() === from))));
    return [group("Transition", value("Year", day(y)), x("M21", "DeferredTaxLiabilityStart"), x("M22", "DeferredTaxLiabilityRecast"),
      range(23, 26).some((c) => ofUnit(u, c).some(of)) && group("DeferredTaxAssets", ["Total", "DeferredTaxAssetStart", "DeferredTaxAssetRecast", "DeferredTaxAssetExcluded"].map((n, k) => amount(n, figure(u, `M${23 + k}`, of)))),
      disposers.length > 0 && disposal(disposers[0])), ...disposers.slice(1).map((from) => group("Transition", value("Year", day(y)), disposal(from)))];
  });
  /** Version 2.0 has one Transition Year for a unit, with every disposal in it. */
  const transitionOnce = (u: Unit) => {
    const years = yearsOf(u, [...range(20, 30), "M35"]), y = years[0];
    if (y === undefined) return null;
    if (years.length > 1) stop(`${u.jurisdiction}: version 2.0 of the return holds one Transition Year (M20 to M30, M35), and there are ${years.join(", ")}.`, "entries");
    if (y > year) stop(`The Transition Year of ${u.jurisdiction} is after ${year}.`, "entries");
    held(u, "M20");
    const x = (code: string, name: string) => ofUnit(u, code).length > 0 && amount(name, figure(u, code));
    const disposers = [...new Set(range(27, 30).flatMap((c) => ofUnit(u, c)).map((m) => m.partner!.toUpperCase()))];
    return group("Transition", value("Year", day(y)), x("M21", "DeferredTaxLiabilityStart"), x("M22", "DeferredTaxLiabilityRecast"),
      has(u, [...range(23, 26), "M35"]) && group("DeferredTaxAssets", ["Total", "DeferredTaxAssetStart", "DeferredTaxAssetRecast", "DeferredTaxAssetExcluded"].map((n, k) => amount(n, figure(u, `M${23 + k}`))), amount("Post2021BenefitsDTA", figure(u, "M35"))),
      disposers.map((from) => group("Disposal", value("ResCountryCode", from), ["NetDTADTL", "CarryingValue", "TaxPaid", "DTADTL"].map((n, k) => amount(n, figure(u, `M${27 + k}`, (m) => m.partner!.toUpperCase() === from))))));
  };
  const postFiling = (u: Unit) => {
    const side = (name: string, code: string) => {
      const list = take(ofUnit(u, code)).toSorted((a, b) => a.year! - b.year!);
      return group(name, amount("Total", sum(list.map((m) => Number(m.value)))), list.map((m) => group("AmountAttributed", value("Year", day(m.year!)), amount("Amount", Number(m.value)))));
    };
    return has(u, ["M31", "M32"]) && group(v2 ? "LossCarryBacks" : "PostFilingAdjust", side("DeferTaxAsset", "M31"), side("CoveredTaxRefund", "M32"));
  };
  const distributed = (u: Unit) => {
    const total = sum(u.members.map((i) => base(i).items.GIR2414 * s.alpha[i])), years = yearsOf(u, range(41, 46));
    if (electedIn(d, "7.3.1", { jurisdiction: u.jurisdiction }) && !years.length) warn(`${u.jurisdiction}: the Deemed Distribution Tax Recapture Account is not in the input (M41 to M46), so the return only holds the total.`, "entries");
    return (whole(total) !== 0 || years.length > 0) && group("DeemedDistTax", amount("Total", total), years.length > 0 && group("Election", years.map((y) => {
      const x = (code: string) => figure(u, code, (m) => m.year === y), paid = [42, 43, 44, 45].map((c) => x(`M${c}`));
      return group("Recapture", value("Year", day(y)), amount("StartAmount", x("M41")), paid.map((v, k) => amount(`DDTYear-${k}`, v)), amount("TotalDDT", sum(paid)), amount("EndAmount", x("M46")));
    }), amount("Reduction", figure(u, "M47")), amount("IncrementalTopUpTax", figure(u, "M48")), share("Ratio", figure(u, "M49") / 100)));
  };
  const domestic = (u: Unit, x: number) => {
    const words = (code: string) => { const v = held(u, code); return v === undefined ? "" : String(v); }, choice = ofUnit(u, "M57")[0];
    const currency = words("M56").toUpperCase(), elected = words("M57").toUpperCase();
    if (currency && !/^[A-Z]{3}$/.test(currency)) stop(`${u.jurisdiction}: the currency of the QDMTT must have three letters (M56).`, "entries");
    if (elected && !/^GIR310[12]$/.test(elected)) stop(`${u.jurisdiction}: the currency election of the QDMTT is GIR3101 or GIR3102 (M57).`, "entries");
    const available = [value("SBIEAvailable", held(u, "M54") ?? true), value("DeMinAvailable", held(u, "M55") ?? true)];
    return group("QDMTT", text("FAS", words("M51") || standard), amount("Amount", x), v2 && value("QDMTTNeutralisation", held(u, "M60")), has(u, ["M52"]) && share("MinRate", figure(u, "M52") / 100), text("BasisforBlending", words("M53"), 4000),
      !v2 && available, value("Currency", currency || d.settings.currency),
      elected !== "" && group("CurrencyElection", value("Status", true), value("ElectionYear", day(choice.year!)), value("Currency", elected)), v2 && available);
  };
  const overall = (u: Unit, g: Pillar2["groups"][number]) => {
    const of = (f: (r: GlobeResult) => number) => sum(u.members.map((i) => f(base(i)))), loss = p.loss[g.key];
    // Taxes count with the group's share of an Investment Entity, those allocated to it in full, as in Article 7.4.3.
    const taxed = (f: (r: GlobeResult) => number) => sum(u.members.map((i) => f(base(i)) * s.alpha[i]));
    const deferred = taxed((r) => r.deferred), expense = taxed((r) => r.deferredExpense), adjusted = taxed((r) => sum(codes("deferred").map((c) => r.items[c])));
    const higher = taxed((r) => r.recastHigher), lower = taxed((r) => r.recastLower), accounting = taxed((r) => r.carrying.accounting), globe = taxed((r) => r.carrying.globe), carried = expense - accounting + globe;
    const weighted = (f: (r: GlobeResult) => number) => sum(u.members.map((i) => Math.max(f(base(i)), 0) * s.alpha[i])), [payrollRate, tangibleRate] = sbieRates(year);
    const extra = (code: string, x: number) => whole(x) !== 0 && group("Adjustments", amount("Amount", x), value("AdjustmentItem", code));
    const covered = [...totals("Adjustments", u, "tax", final), extra("GIR2702", loss?.used ?? 0), extra("GIR2719", g.enteAdded), extra("GIR2720", -g.enteUsed)]
      .filter((x): x is Element => Boolean(x)).sort((a, b) => a.children[1].text!.localeCompare(b.children[1].text!));
    const recaptured = has(u, range(11, 19)), shown = codes("deferred").filter((c) => [0, 1].some((k) => whole(sum(u.members.map((i) => sides(base(i), c, false)[k] * s.alpha[i]))) !== 0));
    // The account stands under the item of Article 4.4.4 where there is one.
    const holder = shown.includes("GIR2509") || !shown.length ? "GIR2509" : shown[0];
    let first = true;
    const mine = (code: ItemCode) => { const yes = first && code === holder; if (yes) first = false; return recapture(u, yes); };
    const phase = loss ? [] : v2 ? [transitionOnce(u)].filter((x) => x !== null) : transition(u), recalculated = p.recalculations.filter((r) => r.key === g.key);
    const was = (name: string, x: Recalculated) => group(name, amount("NetGlobeIncome", x.income), amount("AdjustedCoveredTax", x.tax), share("ETRRate", x.etr), amount("ExcessProfits", x.excess), share("TopUpTaxPercentage", x.rate), amount("TopUpTax", x.topup));
    return group("OverallComputation",
      amount("FANIL", of((r) => r.fanil)), amount("AdjustedFANIL", of((r) => r.fanil + r.transferred)),
      group("NetGlobeIncome", amount("Total", g.netIncome), totals("Adjustments", u, "income"), shippingOf(u)),
      amount("IncomeTaxExpense", of((r) => r.currentTax + r.deferredExpense)), share("ETRRate", g.etr ?? 0), share("TopUpTaxPercentage", g.rate),
      group("AdjustedCoveredTax", amount("Total", g.tax), amount(v2 ? "AggregateCurrentTax" : "AggregrateCurrentTax", taxed((r) => r.currentTax) + of((r) => r.allocated)), covered, postFiling(u), distributed(u),
        !loss && (recaptured || phase.length > 0 || [deferred, expense, adjusted, accounting, globe].some((x) => whole(x) !== 0)) && group("DeferTaxAdjustAmt",
          amount("Total", deferred), amount("DefTaxAmt", expense), amount("DiffCarryValue", accounting), amount("GLoBEValue", globe), amount("BefRecastAdjust", carried),
          amount("TotalAdjust", adjusted), amount("PreRecast", carried + adjusted),
          group("Recast", whole(higher) !== 0 && amount("Higher", higher), whole(lower) !== 0 && amount("Lower", lower)),
          v2 ? [totals("Adjustments", u, "deferred"), recaptured && recapture(u, true)] : totals("Adjustments", u, "deferred", (c) => c, mine), !v2 && recaptured && !shown.length && group("Adjustments", amount("Amount", 0), value("AdjustmentItem", "GIR2509"), mine("GIR2509")), phase)),
      g.sbie > 0 && group("SubstanceExclusion", amount("Total", g.sbie), amount("PayrollCost", weighted((r) => r.payroll)), share("PayrollMarkUp", payrollRate),
        amount("TangibleAssetValue", weighted((r) => r.tangible)), share("TangibleAssetMarkup", tangibleRate)),
      amount("ExcessProfits", g.excessProfit),
      group("AdditionalTopUpTax", recalculated.map((r) => group("NONArt4.1.5", r.articles.map((c) => value("Articles", c)), value("Year", day(r.year)), was("Previous", r.before), was("Recalculated", r.after), amount("AdditionalTopUpTax", r.additional))),
        g.actt415 > 0 && group("Art4.1.5", amount("AdjustedCoveredTax", g.tax), amount("GlobeLoss", g.netIncome), amount("ExpectedAdjustedCoveredTax", g.expected), amount("AdditionalTopUpTax", g.actt415))),
      whole(g.qdmtt) > 0 && domestic(u, g.qdmtt),
      // The Side-by-Side Safe Harbour deems the tax to be zero for the IIR and the UTPR.
      amount("TopUpTax", sbs ? 0 : g.topup),
      group("ExcessNegTaxExpense", amount("PriorYearBalance", g.entePrior), amount("GeneratedInRFY", g.enteGenerated), amount(v2 ? "UtilisedInRFY" : "UtilizedInRFY", g.enteUsed), amount("Remaining", g.enteNext)));
  };
  const small = (t: UnitTest) => {
    const known = [t.now, ...t.prior].flatMap((x, k) => (x ? [{ ...x, year: year - k }] : []));
    for (const x of known) if (x.fanil === undefined) stop(`${law.get(t.jurisdiction)?.name ?? t.jurisdiction}: the de minimis exclusion needs the FANIL of ${x.year}.`, "countries");
    const rows = (x: Amounts) => [amount("GlobeRevenue", x.revenue), amount("NetGlobeIncome", x.income), amount("FANIL", x.fanil ?? 0)];
    const mean = (f: (x: Amounts) => number) => sum(known.map(f)) / known.length;
    return group("Deminimis-SimplifiedNMCECalc", value("Basis", "GIR2901"), known.map((x) => group("FinancialData", value("Year", day(x.year)), rows(x))),
      group("Average", rows({ revenue: mean((x) => x.revenue), income: mean((x) => x.income), fanil: mean((x) => x.fanil ?? 0) })));
  };
  const calculation = (u: Unit) => {
    const t = u.test;
    return group("ETR", !v2 && subgroup(u, "SubGroup", (k) => (t?.tcsh.applied && k === "jv" ? "GIR1608" : SUMMARY_KIND[k].replace("GIR11", "GIR16"))),
      group("ETRStatus",
        group("ETRException", t && !t.tcsh.applied && small(t),
          // Revenue and tax belong to the tests that need them.
          t?.tcsh.applied && group("TransitionalCbCRSafeHarbour", t.tcsh.deMinimis === true && amount("Revenue", t.tcsh.revenue), amount("Profit", t.tcsh.profit), t.tcsh.simplifiedEtr && amount("IncomeTax", t.tcsh.tax)),
          sheltered(u) && group("UTPRSafeHarbour", share("CITRate", d.yearInputs.upeTaxRate ?? 0))),
        u.calculated && group("ETRComputation", u.members.map((i) => companyPart(i, u)), overall(u, u.calculated))),
      ofJurisdiction(u));
  };

  // ---------------------------------------------------------------- 2.3 initial phase, 3.4 allocation
  const initialPhase = () => {
    if (!d.fiscalYear.initialPhase) return null;
    const assets = new Map<string, number>();
    for (const i of N) if (s.ce[i] && !s.ie[i]) assets.set(jurOf(i), (assets.get(jurOf(i)) ?? 0) + base(i).netBook);
    const [first, ...others] = [...assets].sort((a, b) => Number(a[0] === STATELESS) - Number(b[0] === STATELESS) || b[1] - a[1]), began = phaseStart?.startsWith(String(year));
    const row = ([j, x]: [string, number]) => [value("ResCountryCode", j), amount("TangibleAssetValue", x)];
    return group("InitialIntActivity", value("StartDate", phaseStart), group("ReferenceJurisdiction", row(first)), (v2 ? others.slice(0, 5) : others).map((o) => group("OtherJurisdiction", row(o))),
      !began && [amount("RFYNumberOfJurisdictions", assets.size), amount("RFYSumTangibleAssetValue", sum(others.map(([, x]) => x)))]);
  };
  /**
   * The GloBE Income that Article 2.2.2 shares out. Additional Current Top-up Tax in a year without Net GloBE Income creates
   * its own: the tax divided by the Minimum Rate, and the loss is disregarded (5.4.2, 5.4.3; Commentary, para. 71).
   */
  const shared = (i: number, u: Unit) => (u.calculated!.netIncome > 0 ? base(i).income : p.topupTax[i] / MINIMUM_RATE);
  /** The Inclusion Ratio. The tax of an Investment Entity is already that on the group's share (Commentary to 7.4.5, para. 86). */
  const inclusion = (k: number, i: number) => (s.ie[i] && s.alpha[i] > 0 ? Math.min(s.Gross[k][i] / s.alpha[i], 1) : s.Gross[k][i]);
  const iir = (i: number, u: Unit) => group("IIR", amount("NetGlobeIncome", shared(i, u)), amount("TopUpTax", p.topupTax[i]), N.filter((k) => charging(k, i)).map((k) => group("ParentEntity", tin(k), value("ResCountryCode", jurOf(k)),
        amount("OtherOwnershipAllocation", (1 - inclusion(k, i)) * shared(i, u)), share("InclusionRatio", inclusion(k, i)),
        amount("TopUpTaxShare", p.iirGross[k][i]), amount("IIROffSet", p.iirGross[k][i] - p.iir[k][i]), amount("TopUpTax", p.iir[k][i]))));
  const allocation = (j: string) => {
    const calculated = unitsIn(j).filter((u) => u.calculated), topup = sum(calculated.map((u) => u.calculated!.topup)), members = calculated.flatMap((u) => u.members), left = undertaxed(members);
    if (whole(topup) <= 0) return null;
    return group("LowTaxJurisdiction", amount("TopUpTaxAmount", topup), calculated.flatMap((u) => u.members.filter((i) => p.topupTax[i] > 0).map((i) => group("LTCE", tin(i), iir(i, u)))),
      group("UTPR", p.groupHarbours.utprsh.applied && upe !== null && j === s.jur[upe] ? group("UTPRSafeHarbour", share("CITRate", d.yearInputs.upeTaxRate ?? 0))
        : whole(left) > 0 && group("UTPRCalculation", amount("TotalUTPRTopUpTax", left), amount("Article2.5.1TopUpTax", left))));
  };
  /** The same for one unit in version 2.0, which gives the amount for Article 2.5.1 by company. */
  const allocationOf = (u: Unit) => {
    const g = u.calculated, left = undertaxed(u.members);
    if (sbs || !g || whole(g.topup) <= 0) return null;
    return group("LowTaxJurisdiction", amount("TopUpTaxAmount", g.topup), u.members.filter((i) => p.topupTax[i] > 0).map((i) => group("LTCE", tin(i), iir(i, u), whole(p.utpr.byEntity[i]) > 0 && amount("Article2.5.1TopUpTax", p.utpr.byEntity[i]))),
      whole(left) > 0 && amount("UTPR", left));
  };
  const localCurrency = (j: string) => take(managed.filter((m) => m.code === "M58" && m.jurisdiction === j)).slice(0, 1).map((m) => {
    if (!/^[A-Z]{3}$/i.test(String(m.value))) stop(`${j}: the local currency must have three letters (M58).`, "entries");
    return value("LocalCurrency", String(m.value).toUpperCase());
  });
  const section = (j: string) => recorded("JurisdictionSection", { jurisdiction: j }, (docSpec) => group("JurisdictionSection", receive(forSection(j)), value("Jurisdiction", j),
    rightsIn(j).map((by) => group("JurWithTaxingRights", value("JurisdictionName", by), unitsIn(j).filter((u) => taxedBy(u).includes(by)).map((u) => subgroup(u, "Subgroup", (k) => SUMMARY_KIND[k])))),
    localCurrency(j), group("GLoBETax", unitsIn(j).map(calculation), initialPhase()), allocation(j), docSpec));
  /** In version 2.0 every unit has a section of its own. */
  const sectionOf = (u: Unit) => recorded("JurisdictionSection", { jurisdiction: u.jurisdiction, subgroup: nameOf(u), members: u.members }, (docSpec) => group("JurisdictionSection", receive(forSection(u.jurisdiction, u)),
    group("Jurisdiction", value("JurisdictionName", u.jurisdiction), part(u)), taxedBy(u).map((by) => group("JurWithTaxingRights", value("JurisdictionName", by))), harboursOf(u).map((c) => value("SafeHarbour", c || null)),
    group("GLoBETax", calculation(u), initialPhase()), allocationOf(u), docSpec));
  take(managed.filter((m) => m.code === "M61" && p.utpr.attribution.some((a) => a.jurisdiction === m.jurisdiction)));
  const attribution = () => p.utpr.attribution.some((a) => whole(a.tax) > 0 || whole(a.before) > 0) && recorded("UTPRAttribution", {}, (docSpec) => group("UTPRAttribution", receive(receivers(upeHome, p.utpr.attribution.map((a) => a.jurisdiction))),
    p.utpr.attribution.map((a) => group("Attribution", value("ResCountryCode", a.jurisdiction), amount("UTPRTopUpTaxCarryForward", a.before), amount("Employees", a.employees), amount("TangibleAssetValue", a.tangible),
      share("UTPRPercentage", a.share), amount("UTPRTopUpTaxAttributed", a.tax), amount("AddCashTaxExpense", a.cash), amount("UTPRTopUpTaxCarriedForward", a.after))), docSpec));

  const ordered = units.toSorted((a, b) => a.jurisdiction.localeCompare(b.jurisdiction));
  const listed = units.map((u): ReportedUnit => ({
    jurisdiction: u.jurisdiction, subgroup: nameOf(u), receivers: forSection(u.jurisdiction, v2 ? u : undefined), taxedBy: taxedBy(u),
    safeHarbour: u.test !== null, etr: u.calculated?.etr ?? null, topup: sbs ? 0 : u.calculated?.topup ?? 0, qdmtt: u.calculated?.qdmtt ?? 0,
  })).sort((a, b) => a.jurisdiction.localeCompare(b.jurisdiction));
  if (upe === null || filer === null) return { version, xml: null, tree: null, messageRefId, records, problems, units: listed };

  const root = group("GLOBE_OECD",
    group("MessageSpec", text("SendingEntityIN", setting("sending_entity") || (reported(filer) ?? "")), value("TransmittingCountry", transmitting), value("ReceivingCountry", receiving), value("MessageType", "GIR"),
      text("Warning", setting("warning"), 4000), text("Contact", setting("contact"), 4000), value("MessageRefId", messageRefId), value("MessageTypeIndic", kind), value("ReportingPeriod", `${year}-12-31`), value("Timestamp", timestamp)),
    group("GLOBEBody",
      recorded("FilingInfo", {}, (docSpec) => group("FilingInfo", group("FilingCE", value("ResCountryCode", d.entities[filer].jurisdiction), text("Name", d.entities[filer].name), tin(filer), value("Role", setting("role") || "GIR401")),
        group("AccountingInfo", value("CFSofUPE", setting("statements") || "GIR501"), text("FAS", standard), value("Currency", d.settings.currency)),
        group("Period", value("Start", opening), value("End", `${year}-12-31`)), text("NameMNE", d.settings.name), text("AdditionalInfo", setting("additional_info"), 4000), docSpec)),
      recorded("GeneralSection", {}, (docSpec) => group("GeneralSection", receive(forGeneral), structure, docSpec)),
      v2 ? [summaryOfAll(ordered), ordered.filter((u) => !sbs || law.get(u.jurisdiction)?.qdmtt).map(sectionOf)] : [ordered.map(summary), jurisdictions.map(section)], attribution()))!;
  root.attributes.version = version;
  if (setting("filer") && filer !== upe && !setting("role")) stop("The filer is not the Ultimate Parent Entity, so its role is needed (role).", "settings");
  for (const c of corrections) if (correcting && !met.has(c)) stop(`Corrections, row ${c.row}: this return has no ${c.section}${c.jurisdiction ? ` of ${c.jurisdiction}` : ""} of its own that fits. To delete a record that has gone, use the input it was made from; for a subgroup, name one of its companies.`, "corrections");
  if (v2) {
    // What version 2.0 asks for and the calculation cannot know.
    const silent = ordered.filter((u) => u.calculated && law.get(u.jurisdiction)?.qdmtt && !has(u, ["M60"])), shares = ordered.filter((u) => u.members.some((i) => record("3.2.1c", { entityId: d.entities[i].id })) && !has(u, ["M05"]));
    const names = (list: Unit[]) => [...new Set(list.map((u) => law.get(u.jurisdiction)?.name ?? u.jurisdiction))].join(", ");
    if (silent.length) warn(`Not reported whether the QDMTT jurisdiction fully neutralises benefits: ${names(silent)}. Enter it as M60.`, "entries");
    if (shares.length) warn(`Reported as zero, because M05 is missing: gains and losses included under the Equity Investment Inclusion Election in ${names(shares)}.`, "entries");
    if (!sbs) warn("Benefits of a General Government (Article 4.1.3(c), QDMTT) are not calculated. The return states the range from M35 alone.", "entries");
    if (info.structure_unchanged === null) warn("The return says that the corporate structure has changed since the previous return. If it has not, answer yes in the settings (structure_unchanged).", "settings");
  }
  if (kind === "GIR101") {
    const homeless = managed.filter((m) => !placed.has(m) && (v2 || !m.entry.since)), later = managed.filter((m) => !v2 && m.entry.since);
    if (later.length) warn(`Only version 2.0 of the return holds ${[...new Set(later.map((m) => m.code))].join(", ")}.`, "entries");
    if (homeless.length) warn(`Managed items without a place in this return: ${homeless.map((m) => `${m.code} (${m.entityId === null ? m.jurisdiction : d.entities[at.get(m.entityId)!].name})`).join(", ")}. The jurisdiction may be under a safe harbour, or the election or the amounts they belong to are missing.`, "entries");
  }
  const xml = document(root), stopped = problems.some((x) => x.stops);
  return { version, xml: stopped ? null : xml, tree: stopped ? null : root, messageRefId, records, problems, units: listed };
}

/**
 * The GloBE Information Return as XML, schema GLOBEXML v1.0 (January 2025), from a calculated year.
 * It selects and adds up what the calculation holds and calculates no tax itself. Sources: the OECD's user guide to the
 * schema and the Link Model of github.com/matricist/oecd-pillar2-dx-model. Which jurisdiction receives which section follows
 * section 1(f) of the multilateral agreement on the exchange of GloBE information.
 */
import { electedIn, type Pillar2, type YearData } from "../../db/queries.ts";
import { EPS, leontief, zeros } from "../matrix.ts";
import { definition, type ElectionKey, inForce, sameTarget, type Target } from "../pillar2/elections.ts";
import type { GlobeResult } from "../pillar2/globe.ts";
import { ADJUSTMENTS, type ItemCode, type ItemGroup } from "../pillar2/items.ts";
import type { Amounts, UnitTest } from "../pillar2/safe-harbours.ts";
import { sbieRates } from "../pillar2/topup.ts";
import { amount, document, type Element, group, share, text, value, whole } from "./xml.ts";

export interface Filing {
  /** null: the UPE files. */
  filerId: number | null;
  role: string;
  accountingStandard: string;
  statements: string;
  contact: string;
  note: string;
  testData: boolean;
  phaseStart: string | null;
}
export interface Problem {
  /** true: no return can be made before it is settled. */
  stops: boolean;
  text: string;
  /** The screen where it is settled. */
  href?: string;
}
export interface Return { xml: string | null; /** What the file says, for the workbook. */ tree: Element | null; reference: string; problems: Problem[]; units: ReportedUnit[] }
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
const day = (year: number) => `${year}-01-01`;

export function informationReturn(d: YearData, p: Pillar2, filing: Filing, options: { now: Date; /** Whether companies or interests changed from the year before; null: not known. */ changed: boolean | null }): Return {
  const year = d.fiscalYear.year, s = p.structure, problems: Problem[] = [];
  const stop = (what: string, href?: string) => problems.push({ stops: true, text: what, href });
  const warn = (what: string, href?: string) => problems.push({ stops: false, text: what, href });
  const N = d.entities.map((_, i) => i), at = new Map(d.entities.map((e, i) => [e.id, i]));
  const base = (i: number): GlobeResult => p.base.get(d.entities[i].id)!;
  const member = (i: number) => s.ce[i] || s.jvmember[i];
  const jurOf = (i: number) => s.jur[i] ?? STATELESS;
  const law = new Map(d.rules.map((r) => [r.jurisdiction, r]));
  const upe = N.find((i) => s.groupUpe[i]) ?? null;
  const filer = filing.filerId === null ? upe : at.get(filing.filerId) ?? null;
  const reference = `${filer === null ? "XX" : d.entities[filer].jurisdiction}${year}${options.now.toISOString().replace(/\D/g, "")}`;

  // What keeps a return from being made, and what it cannot show.
  if (!d.yearInputs.inScope) stop(`${year}년은 필라2 적용 대상이 아닌 해로 표시되어 있어 신고서가 없습니다.`, "/group/decisions");
  if (upe === null) stop("최종모기업이 없습니다. 기준정보에서 최종모기업을 정해 주세요.", "/group/settings");
  if (filer === null && upe !== null) stop("신고하는 회사를 골라 주세요.");
  if (!filing.accountingStandard.trim()) stop("연결재무제표에 쓴 회계기준을 입력해 주세요.");
  if (d.fiscalYear.initialPhase && !filing.phaseStart) stop("국제적 활동의 초기 단계가 시작된 날을 입력해 주세요 (9.3).");
  if (p.groupHarbours.sbs.applied) stop("병행체계 세이프하버는 신고서 2.0 서식에만 있어 1.0 서식으로 신고할 수 없습니다.", "/group/decisions");
  for (const i of N) if (s.ee[i] && !d.entities[i].excludedType) stop(`${d.entities[i].name}: 제외기업의 종류를 골라 주세요.`);
  if (d.unknownYear) warn(`${d.unknownYear}년 환율이 없어 그 전에서 넘어온 금액이 빠져 있습니다.`);
  const numberless = N.filter((i) => !s.ee[i] && !d.entities[i].tin?.trim());
  if (numberless.length) warn(`납세자번호가 없어 NOTIN으로 신고하는 회사: ${numberless.map((i) => d.entities[i].name).join(", ")}`);
  const undecided = d.entities.filter((e) => p.base.get(e.id)!.open.length > 0);
  if (undecided.length) warn(`필라2 처리를 정하지 않아 임시로 계산한 금액이 들어 있습니다: ${undecided.map((e) => e.name).join(", ")}`, "/group/judgements");
  if (options.changed) warn("작년과 회사나 지분율이 다릅니다. 바뀐 날짜를 기록하지 않아 지분 변동(OwnershipChange)은 신고서에 넣지 못했습니다.", "/group/settings");
  const elections = (key: ElectionKey) => d.elections.some((r) => r.election === key && inForce(r, year));
  if (elections("7.6")) warn("투자기업의 과세분배 방법(7.6)은 분배액을 계산하지 않아 신고서에 넣지 못했습니다.", "/group/decisions");
  if (elections("7.3.1")) warn("간주배당세(7.3.1)는 총액만 넣고 연도별 환입 계정은 넣지 못했습니다.", "/group/decisions");
  if (elections("nmce")) warn("중요하지 않은 구성기업의 간이 계산은 하지 않으므로 선택 여부만 넣었습니다.", "/group/decisions");
  if (N.some((i) => base(i).items.GIR2404)) warn("적격투과 세제혜택의 투자 잔액은 0으로 넣었습니다.");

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
    return codes.length ? codes : ["GIR205"];
  };
  const statuses = (i: number) => {
    const e = d.entities[i], single = s.mocec[i] && s.size[s.mocId[i]] === 1;
    return ([
      [s.ce[i], "GIR301"],
      // One without a location keeps its income, as a Reverse Hybrid does (Article 3.5.1(c)).
      [e.flowThrough && !s.stateless[i], "GIR302"], [e.flowThrough && s.stateless[i], "GIR303"],
      [e.pe, "GIR305"], [d.entities.some((x) => x.pe && x.controllerId === e.id), "GIR306"],
      [s.mope[i], "GIR307"], [s.mocId[i] >= 0 && !s.mope[i] && !single, "GIR308"], [single, "GIR309"],
      [s.ie[i], "GIR310"], [s.jv[i], "GIR313"], [s.jvsub[i], "GIR314"], [electedIn(d, "nmce", { entityId: e.id }), "GIR315"], [s.ee[i], "GIR316"],
    ] as [boolean, string][]).flatMap(([on, code]) => (on ? [code] : []));
  };
  const identity = (i: number, excluded = false) => group("ID",
    text("Name", d.entities[i].name), !excluded && value("ResCountryCode", jurOf(i)), tin(i),
    !excluded && rules(i).map((c) => value("Rules", c)), statuses(i).map((c) => value("GlobeStatus", c)));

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

  // Who may tax a unit, and who receives which section.
  const undertaxed = (members: number[]) => sum(members.map((j) => p.utpr.byEntity[j]));
  const taxedBy = (u: Unit): string[] => {
    const by = new Set<string>();
    for (const j of u.members) for (const i of N) if (s.Payable[i][j]) by.add(jurOf(i));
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
  const forSection = (j: string) => receivers(upeHome, rightsIn(j));
  const receive = (list: string[]) => list.map((j) => value("RecJurCode", j));
  let records = 0;
  const docSpec = () => group("DocSpec", value("stf:DocTypeIndic", filing.testData ? "OECD11" : "OECD1"), value("stf:DocRefId", `${reference}-${++records}`));

  const band = (prefix: "GIR14" | "GIR15", x: number) => {
    if (whole(x) <= 0) return `${prefix}01`;
    if (d.yearInputs.eurRate === null) return null;
    const millions = x / d.yearInputs.eurRate / 1e6, k = BANDS.findIndex((b) => millions < b);
    return `${prefix}0${k < 0 ? 9 : k + 2}`;
  };
  if (d.yearInputs.eurRate === null && p.groups.some((g) => whole(g.topup) > 0 || whole(g.qdmtt) > 0)) stop("추가세액 구간은 유로로 나눕니다. 유로 환율을 입력해 주세요.", "/group/decisions");

  // ---------------------------------------------------------------- 1.3 corporate structure
  const X0 = zeros(N.length);
  for (const h of d.holdings) X0[at.get(h.holderId)!][at.get(h.investeeId)!] = h.ratio;
  // An interest held through Excluded Entities is reported for the company that holds it.
  const through = leontief(X0.map((row, i) => row.map((x) => (s.ee[i] ? x : 0))));
  const looked = X0.map((row, i) => N.map((j) => (s.ee[i] ? 0 : sum(N.map((k) => row[k] * through[k][j])))));
  const owners = (j: number) => {
    const named = N.filter((i) => member(i) && i !== j && looked[i][j] > EPS);
    const excluded = sum(N.filter((i) => s.ee[i]).map((i) => X0[i][j])) - sum(named.map((i) => looked[i][j] - X0[i][j]));
    const outside = 1 - sum(named.map((i) => looked[i][j])) - excluded - X0[j][j];
    const row = (type: string, who: Element | null, ratio: number) => ratio > 5e-5 && group("Ownership", value("OwnershipType", type), who, share("OwnershipPercentage", ratio));
    return [
      ...named.map((i) => row(s.groupUpe[i] ? "GIR801" : s.jv[i] ? "GIR803" : s.jvsub[i] ? "GIR804" : "GIR802", tin(i), looked[i][j])),
      row("GIR805", none(), excluded), row("GIR806", none(), outside),
    ];
  };
  const charging = (i: number, j: number) => s.qiir[i] && s.Payable[i][j];
  const parent = (i: number) => {
    if (!(s.pope[i] || s.ipe[i]) || !s.qiir[i]) return null;
    // A Parent Entity higher up that applies the rule in its place, for at least one company below.
    const above = N.filter((k) => k !== i && s.qiir[k] && (s.ipe[i] ? (s.upe[k] || s.ipe[k]) && s.C[k][i] : s.pope[k] && Math.abs(s.Y[k][i] - 1) < EPS)
      && N.some((j) => s.Candidate[i][j] && !s.Payable[i][j] && s.Candidate[k][j]));
    const highest = above.find((k) => !above.some((x) => s.C[x][k]));
    return group("QIIR", value("POPE-IPE", s.pope[i] ? "GIR901" : "GIR902"), highest !== undefined && group("Exception",
      group("ExceptionRule", value(s.pope[i] ? "Art2.1.5" : "Art2.1.3", true)), tin(highest)));
  };
  const anyUtpr = located.some((j) => law.get(j)?.qutpr);
  const backstop = (j: number) => {
    if (!anyUtpr || (p.groupHarbours.utprsh.applied && upe !== null && s.jur[j] === s.jur[upe])) return null;
    const phase = d.fiscalYear.initialPhase, needless = phase || N.some((i) => s.groupUpe[i] && charging(i, j));
    return group("QUTPR", value("Art9.3", phase), !needless && [share("AggOwnership", sum(N.map((i) => s.Charged[i][j]))), value("UPEOwnership", s.residual[j] <= EPS)]);
  };
  const structure = group("CorporateStructure",
    upe !== null && group("UPE", s.ee[upe]
      ? group("ExcludedUPE", value("ExcludedUPEStatus", ({ GIR1001: "GIR601", GIR1002: "GIR602", GIR1003: "GIR603", GIR1004: "GIR604", GIR1005: "GIR605", GIR1006: "GIR606" } as Record<string, string>)[d.entities[upe].excludedType ?? ""]), identity(upe, true))
      : group("OtherUPE", identity(upe))),
    N.filter((i) => member(i) && !s.groupUpe[i]).map((i) => group("CE", identity(i), owners(i), parent(i), backstop(i))),
    N.filter((i) => s.ee[i] && !s.groupUpe[i]).map((i) => group("ExcludedEntity", text("Name", d.entities[i].name), value("Type", d.entities[i].excludedType), value("Change", Boolean(options.changed)))),
    options.changed === false && value("UnreportChangeCorpStr", false));
  if (upe !== null && s.ee[upe] && /GIR100[78]/.test(d.entities[upe].excludedType ?? "")) stop(`${d.entities[upe].name}: 제외기업인 최종모기업에는 고를 수 없는 종류입니다.`);

  // ---------------------------------------------------------------- 1.4 summary
  const summary = (u: Unit) => {
    const by = taxedBy(u), g = u.calculated, t = u.test;
    const harbours = t ? (t.tcsh.applied ? [t.tcsh.deMinimis && "GIR1203", t.tcsh.simplifiedEtr && "GIR1204", t.tcsh.routine && "GIR1205"] : ["GIR1201"]) : p.groupHarbours.utprsh.applied && upe !== null && u.jurisdiction === s.jur[upe] ? ["GIR1206"] : [];
    // Without a jurisdiction that may tax it, only its name is reported.
    return group("Summary", receive(forSummary), group("Jurisdiction", value("JurisdictionName", u.jurisdiction), by.length > 0 && subgroup(u, "Subgroup", (k) => SUMMARY_KIND[k])),
      by.length > 0 && [
        by.map((j) => group("JurWithTaxingRights", value("JurisdictionName", j))),
        harbours.map((c) => value("SafeHarbour", c || null)),
        value("ETRRange", !g ? "GIR1314" : g.etr === null ? null : `GIR13${String(Math.min(Math.floor(Math.max(g.etr, 0) / 0.025 + 1e-9), 12) + 1).padStart(2, "0")}`),
        g && group("SBIE", value("NotApplicable", whole(g.sbie) === 0), value("NoTut", g.sbie > 0 && g.rate > 0 && g.excessProfit === 0)),
        value("QDMTTut", band("GIR14", g?.qdmtt ?? 0)), value("GLoBETut", band("GIR15", g?.topup ?? 0)),
      ], docSpec());
  };

  // ---------------------------------------------------------------- elections
  /** The record to report: in force, or revoked not longer than four years ago. */
  const record = (key: ElectionKey, target: Partial<Target>) => d.elections
    .filter((r) => r.election === key && sameTarget(r, { jurisdiction: null, entityId: null, ...target }) && r.electionYear <= year
      && (inForce(r, year) || (r.revocationYear !== null && r.revocationYear <= year && (definition(key).term === "once" || year <= r.revocationYear + 4))))
    .sort((a, b) => b.electionYear - a.electionYear)[0];
  const lasting = (name: string, key: ElectionKey, target: Partial<Target>, more?: () => (Element | null)[]) => {
    const r = record(key, target);
    return r ? group(name, value("Status", inForce(r, year)), value("ElectionYear", day(r.electionYear)), r.revocationYear !== null && r.revocationYear <= year && value("RevocationYear", day(r.revocationYear)), more?.() ?? []) : null;
  };
  const yearly = (name: string, key: ElectionKey, target: Partial<Target>) => electedIn(d, key, target) && value(name, true);
  const ofJurisdiction = (u: Unit) => {
    const j = { jurisdiction: u.jurisdiction };
    const investor = u.members.find((i) => record("3.2.1c", { entityId: d.entities[i].id }));
    return group("Election",
      yearly("Art3.2.6", "3.2.6", j), yearly("Art4.1.5", "4.1.5", j), yearly("Art4.6.1", "4.6.1", j), yearly("Art5.3.1", "5.3.1", j),
      lasting("Art3.2.2", "3.2.2", j), lasting("Art3.2.5", "3.2.5", j), lasting("Art3.2.8", "3.2.8", j), lasting("NoDefTaxAllocation", "4.3.2", j), lasting("Art4.5", "4.5", j),
      investor !== undefined && lasting("Art3.2.1.c", "3.2.1c", { entityId: d.entities[investor].id }, () => ["QualOwnerIntentBalance", "Additions", "Reductions", "OutstandingBalance"].map((n) => amount(n, 0))),
      yearly("SimplifiedReporting", "8.1.4", j));
  };
  const ofEntity = (i: number) => {
    const e = { entityId: d.entities[i].id };
    return group("Elections", lasting("Art1.5.3", "1.5.3", e), yearly("SimplCalculations", "nmce", e), lasting("Art3.2.1b", "3.2.1b", e), lasting("Art3.2.1c", "3.2.1c-fx", e),
      lasting("Art4.4.7", "4.4.7", e), lasting("Art4.5.6", "4.5.6", e),
      lasting("Art7.5", "7.5", e, () => N.filter((k) => member(k) && k !== i && X0[k][i] > EPS).map((k) => tin(k, "CEOwnerTIN"))));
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
  const totals = (name: string, u: Unit, of: ItemGroup, rename = (c: ItemCode): string => c, more?: Element) => codes(of).flatMap((code) =>
    [0, 1].map((k) => sum(u.members.map((i) => sides(base(i), code, lossElected(u))[k]))).map((x) => whole(x) !== 0 && group(name, amount("Amount", x), value("AdjustmentItem", rename(code)), more)));
  /** GIR2702 is the loss asset of Article 4.5, which only a group has, so the codes after GIR2401 move by one. */
  const final = (c: ItemCode) => { const k = Number(c.slice(5)); return `GIR27${String(k === 1 ? 1 : k + 1).padStart(2, "0")}`; };

  const companyPart = (i: number, u: Unit) => {
    const g = base(i), off = lossElected(u), moves = g.transfers.filter((m) => whole(m.amount) !== 0);
    return group("CEComputation",
      group("AdjustedFANIL", amount("Total", g.fanil + g.transferred), amount("FANIL", g.fanil), moves.length > 0 && group("Adjustment", moves.map((m) => {
        const k = at.get(m.other)!;
        return group("MainEntityPEandFTE", value("Basis", m.basis), tin(k, "OtherTIN"), value("ResCountryCode", jurOf(k)), amount("Additions", Math.max(m.amount, 0)), amount("Reductions", Math.max(-m.amount, 0)));
      }))),
      group("NetGlobeIncome", amount("Total", g.income), paired("Adjustments", g, "income", off)),
      group("AdjustedIncomeTax", amount("Total", g.currentTax + g.allocated), amount("IncomeTax", g.currentTax), g.allocations.map(({ other, basis, amount: x }) => {
        const k = at.get(other)!;
        return whole(x) !== 0 && group("CrossAllocation", value("Basis", basis), tin(k, "OtherTIN"), value("ResCountryCode", jurOf(k)), amount(x > 0 ? "Additions" : "Reductions", Math.abs(x)));
      })),
      group("AdjustedCoveredTax", amount("Total", g.covered - (off ? g.deferred : 0)), paired("Adjustments", g, "tax", off),
        // The effect of recasting is reported for the group: here it would need an adjustment item of its own.
        group("DeferTaxAdjustAmt", amount("Total", off ? 0 : g.deferred), amount("DeferTaxExpense", off ? 0 : g.deferredExpense), !off && paired("Adjustment", g, "deferred", off))),
      tin(i), ofEntity(i));
  };
  /** The recapture account of Article 4.4.4 is not kept: a liability of 2024 is first recaptured after five years. */
  const recapture = () => {
    const balances = () => ["AmountPreTransition", "AmountOutBalance", "AmountUnjustified"].map((n) => amount(n, 0));
    return group("RecaptureDeferred", amount("DTLRFYMinus5", 0), amount("RecapDTLRFYMinus5", 0), amount("DTLRFY", 0),
      group("AggregateDTL", group("ReportingFiscalYear", balances()), group("PriorFiscalYear", balances())))!;
  };
  const overall = (u: Unit, g: Pillar2["groups"][number]) => {
    const of = (f: (r: GlobeResult) => number) => sum(u.members.map((i) => f(base(i)))), loss = p.loss[g.key];
    const deferred = of((r) => r.deferred), expense = of((r) => r.deferredExpense), adjusted = of((r) => sum(codes("deferred").map((c) => r.items[c])));
    const higher = of((r) => r.recastHigher), lower = of((r) => r.recastLower);
    const weighted = (f: (r: GlobeResult) => number) => sum(u.members.map((i) => Math.max(f(base(i)), 0) * s.alpha[i])), [payrollRate, tangibleRate] = sbieRates(year);
    const extra = (code: string, x: number) => whole(x) !== 0 && group("Adjustments", amount("Amount", x), value("AdjustmentItem", code));
    const covered = [...totals("Adjustments", u, "tax", final), extra("GIR2702", loss?.used ?? 0), extra("GIR2719", g.enteAdded), extra("GIR2720", -g.enteUsed)]
      .filter((x): x is Element => Boolean(x)).sort((a, b) => a.children[1].text!.localeCompare(b.children[1].text!));
    return group("OverallComputation",
      amount("FANIL", of((r) => r.fanil)), amount("AdjustedFANIL", of((r) => r.fanil + r.transferred)),
      group("NetGlobeIncome", amount("Total", g.netIncome), totals("Adjustments", u, "income")),
      amount("IncomeTaxExpense", of((r) => r.currentTax + r.deferredExpense)), share("ETRRate", g.etr ?? 0), share("TopUpTaxPercentage", g.rate),
      group("AdjustedCoveredTax", amount("Total", g.tax), amount("AggregrateCurrentTax", of((r) => r.currentTax + r.allocated)), covered,
        whole(of((r) => r.items.GIR2414)) !== 0 && group("DeemedDistTax", amount("Total", of((r) => r.items.GIR2414))),
        !loss && [deferred, expense, adjusted].some((x) => whole(x) !== 0) && group("DeferTaxAdjustAmt",
          amount("Total", deferred), amount("DefTaxAmt", expense), amount("DiffCarryValue", 0), amount("GLoBEValue", 0), amount("BefRecastAdjust", expense),
          amount("TotalAdjust", adjusted), amount("PreRecast", expense + adjusted),
          group("Recast", whole(higher) !== 0 && amount("Higher", higher), whole(lower) !== 0 && amount("Lower", lower)),
          totals("Adjustments", u, "deferred", (c) => c, recapture()))),
      g.sbie > 0 && group("SubstanceExclusion", amount("Total", g.sbie), amount("PayrollCost", weighted((r) => r.payroll)), share("PayrollMarkUp", payrollRate),
        amount("TangibleAssetValue", weighted((r) => r.tangible)), share("TangibleAssetMarkup", tangibleRate)),
      amount("ExcessProfits", g.excessProfit),
      g.actt415 > 0 && group("AdditionalTopUpTax", group("Art4.1.5", amount("AdjustedCoveredTax", g.tax), amount("GlobeLoss", g.netIncome), amount("ExpectedAdjustedCoveredTax", g.expected), amount("AdditionalTopUpTax", g.actt415))),
      whole(g.qdmtt) > 0 && group("QDMTT", text("FAS", filing.accountingStandard), amount("Amount", g.qdmtt), value("SBIEAvailable", true), value("DeMinAvailable", true), value("Currency", d.settings.currency)),
      amount("TopUpTax", g.topup),
      group("ExcessNegTaxExpense", amount("PriorYearBalance", g.entePrior), amount("GeneratedInRFY", g.enteGenerated), amount("UtilizedInRFY", g.enteUsed), amount("Remaining", g.enteNext)));
  };
  const small = (t: UnitTest) => {
    const known = [t.now, ...t.prior].flatMap((x, k) => (x ? [{ ...x, year: year - k }] : []));
    for (const x of known) if (x.fanil === undefined) stop(`${law.get(t.jurisdiction)?.name ?? t.jurisdiction}: 소액 제외를 신고하려면 ${x.year}년 회계상 순이익이 필요합니다.`, "/group/decisions");
    const rows = (x: Amounts) => [amount("GlobeRevenue", x.revenue), amount("NetGlobeIncome", x.income), amount("FANIL", x.fanil ?? 0)];
    const mean = (f: (x: Amounts) => number) => sum(known.map(f)) / known.length;
    return group("Deminimis-SimplifiedNMCECalc", value("Basis", "GIR2901"), known.map((x) => group("FinancialData", value("Year", day(x.year)), rows(x))),
      group("Average", rows({ revenue: mean((x) => x.revenue), income: mean((x) => x.income), fanil: mean((x) => x.fanil ?? 0) })));
  };
  const calculation = (u: Unit) => {
    const t = u.test, sheltered = u.calculated && p.groupHarbours.utprsh.applied && upe !== null && u.jurisdiction === s.jur[upe];
    return group("ETR", subgroup(u, "SubGroup", (k) => (t?.tcsh.applied && k === "jv" ? "GIR1608" : SUMMARY_KIND[k].replace("GIR11", "GIR16"))),
      group("ETRStatus",
        group("ETRException", t && !t.tcsh.applied && small(t),
          // Revenue and tax belong to the tests that need them.
          t?.tcsh.applied && group("TransitionalCbCRSafeHarbour", t.tcsh.deMinimis === true && amount("Revenue", t.tcsh.revenue), amount("Profit", t.tcsh.profit), t.tcsh.simplifiedEtr && amount("IncomeTax", t.tcsh.tax)),
          sheltered && group("UTPRSafeHarbour", share("CITRate", d.yearInputs.upeTaxRate ?? 0))),
        u.calculated && group("ETRComputation", u.members.map((i) => companyPart(i, u)), overall(u, u.calculated))),
      ofJurisdiction(u));
  };

  // ---------------------------------------------------------------- 2.3 initial phase, 3.4 allocation
  const initialPhase = () => {
    if (!d.fiscalYear.initialPhase) return null;
    const assets = new Map<string, number>();
    for (const i of N) if (s.ce[i] && !s.ie[i]) assets.set(jurOf(i), (assets.get(jurOf(i)) ?? 0) + base(i).tangible);
    const [first, ...others] = [...assets].sort((a, b) => Number(a[0] === STATELESS) - Number(b[0] === STATELESS) || b[1] - a[1]), began = filing.phaseStart?.startsWith(String(year));
    const row = ([j, x]: [string, number]) => [value("ResCountryCode", j), amount("TangibleAssetValue", x)];
    return group("InitialIntActivity", value("StartDate", filing.phaseStart), group("ReferenceJurisdiction", row(first)), others.map((o) => group("OtherJurisdiction", row(o))),
      !began && [amount("RFYNumberOfJurisdictions", assets.size), amount("RFYSumTangibleAssetValue", sum(others.map(([, x]) => x)))]);
  };
  const allocation = (j: string) => {
    const calculated = unitsIn(j).filter((u) => u.calculated), topup = sum(calculated.map((u) => u.calculated!.topup)), members = calculated.flatMap((u) => u.members), left = undertaxed(members);
    if (whole(topup) <= 0) return null;
    return group("LowTaxJurisdiction", amount("TopUpTaxAmount", topup), members.filter((i) => p.topupTax[i] > 0).map((i) => group("LTCE", tin(i),
      group("IIR", amount("NetGlobeIncome", base(i).income), amount("TopUpTax", p.topupTax[i]), N.filter((k) => charging(k, i)).map((k) => group("ParentEntity", tin(k), value("ResCountryCode", jurOf(k)),
        amount("OtherOwnershipAllocation", (1 - s.Gross[k][i]) * base(i).income), share("InclusionRatio", s.Gross[k][i]),
        amount("TopUpTaxShare", p.iirGross[k][i]), amount("IIROffSet", p.iirGross[k][i] - p.iir[k][i]), amount("TopUpTax", p.iir[k][i])))))),
      group("UTPR", p.groupHarbours.utprsh.applied && upe !== null && j === s.jur[upe] ? group("UTPRSafeHarbour", share("CITRate", d.yearInputs.upeTaxRate ?? 0))
        : whole(left) > 0 && group("UTPRCalculation", amount("TotalUTPRTopUpTax", left), amount("Article2.5.1TopUpTax", left))));
  };
  const section = (j: string) => group("JurisdictionSection", receive(forSection(j)), value("Jurisdiction", j),
    rightsIn(j).map((by) => group("JurWithTaxingRights", value("JurisdictionName", by), unitsIn(j).filter((u) => taxedBy(u).includes(by)).map((u) => subgroup(u, "Subgroup", (k) => SUMMARY_KIND[k])))),
    group("GLoBETax", unitsIn(j).map(calculation), initialPhase()), allocation(j), docSpec());
  // What is allotted is taken to be collected in the year, so nothing is carried forward.
  const attribution = whole(p.utpr.total) > 0 && p.utpr.attribution.length > 0 && group("UTPRAttribution", receive(receivers(upeHome, p.utpr.attribution.map((a) => a.jurisdiction))),
    p.utpr.attribution.map((a) => group("Attribution", value("ResCountryCode", a.jurisdiction), amount("UTPRTopUpTaxCarryForward", 0), amount("Employees", a.employees), amount("TangibleAssetValue", a.tangible),
      share("UTPRPercentage", a.share), amount("UTPRTopUpTaxAttributed", a.tax), amount("AddCashTaxExpense", a.tax), amount("UTPRTopUpTaxCarriedForward", 0))), docSpec());

  const listed = units.map((u): ReportedUnit => ({
    jurisdiction: u.jurisdiction, subgroup: u.kinds.length ? (u.top === null ? "" : d.entities[u.top].name) : null, receivers: forSection(u.jurisdiction), taxedBy: taxedBy(u),
    safeHarbour: u.test !== null, etr: u.calculated?.etr ?? null, topup: u.calculated?.topup ?? 0, qdmtt: u.calculated?.qdmtt ?? 0,
  })).sort((a, b) => a.jurisdiction.localeCompare(b.jurisdiction));
  if (upe === null || filer === null) return { xml: null, tree: null, reference, problems, units: listed };

  const from = d.entities[filer].jurisdiction;
  const root = group("GLOBE_OECD",
    group("MessageSpec", text("SendingEntityIN", reported(filer) ?? ""), value("TransmittingCountry", from), value("ReceivingCountry", from), value("MessageType", "GIR"), text("Contact", filing.contact, 4000),
      value("MessageRefId", `${from}${year}${from}${reference.slice(6)}`), value("MessageTypeIndic", "GIR101"), value("ReportingPeriod", `${year}-12-31`), value("Timestamp", options.now.toISOString().slice(0, 19))),
    group("GLOBEBody",
      group("FilingInfo", group("FilingCE", value("ResCountryCode", from), text("Name", d.entities[filer].name), tin(filer), value("Role", filing.role)),
        group("AccountingInfo", value("CFSofUPE", filing.statements), text("FAS", filing.accountingStandard), value("Currency", d.settings.currency)),
        group("Period", value("Start", day(year)), value("End", `${year}-12-31`)), text("NameMNE", d.settings.name), text("AdditionalInfo", filing.note, 4000), docSpec()),
      group("GeneralSection", receive(forGeneral), structure, docSpec()),
      units.toSorted((a, b) => a.jurisdiction.localeCompare(b.jurisdiction)).map(summary), jurisdictions.map(section), attribution))!;
  root.attributes.version = "1.0";
  const xml = document(root);
  const stopped = problems.some((x) => x.stops);
  return { xml: stopped ? null : xml, tree: stopped ? null : root, reference, problems, units: listed };
}

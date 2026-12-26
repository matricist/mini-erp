/**
 * The information return as a workbook to read and to check. It is written from the same tree as the XML, so the two
 * cannot differ: the first sheets follow the sections of the return, the last one lists every value of the file.
 */
import { isItem, itemName } from "../pillar2/items.ts";
import { type Line, type Page, type Value, workbook } from "../workbook.ts";
import { codeLabels, type Labels } from "./labels.ts";
import type { Element } from "./xml.ts";

const all = (e: Element | undefined, path: string): Element[] => path.split("/").reduce<Element[]>((at, name) => at.flatMap((x) => x.children.filter((c) => c.name === name)), e ? [e] : []);
const one = (e: Element | undefined, path: string) => all(e, path)[0] as Element | undefined;
const text = (e: Element | undefined, path: string): string | null => one(e, path)?.text ?? null;
const amount = (e: Element | undefined, path: string): number | null => { const t = text(e, path); return t === null ? null : Number(t); };
const total = (e: Element | undefined, path: string, code?: string) => all(e, path).filter((x) => !code || text(x, "AdjustmentItem") === code).flatMap((x) => (x.text === null ? all(x, "Amount") : [x])).reduce((s, x) => s + Number(x.text), 0);
/** Kinds of the main calculation: Constituent Entities, also under the Transitional CbCR or UTPR Safe Harbour. */
const MAIN = new Set(["GIR1601", "GIR1607", "GIR1609"]);
export function returnPages(root: Element, options: { country: (code: string) => string; codeLabel: Labels }): Page[] {
  const second = root.attributes.version === "2.0", placeOf = (s: Element) => text(s, "Jurisdiction/JurisdictionName") ?? text(s, "Jurisdiction");
  const { codeLabel } = options, label = (code: string | null) => (code === null ? null : codeLabel(code) ?? code);
  const item = (code: string) => (isItem(code) ? `${itemName(code)} (${code})` : `${label(code)} (${code})`);
  const body = one(root, "GLOBEBody")!, info = one(body, "FilingInfo")!, structure = one(body, "GeneralSection/CorporateStructure"), currency = text(info, "AccountingInfo/Currency")!;
  const country = (code: string | null) => (code === null ? null : options.country(code));
  const upe = one(structure, "UPE/OtherUPE") ?? one(structure, "UPE/ExcludedUPE") ?? one(structure, "UPE");
  const companies = [...(upe ? [{ e: upe, owners: [] as Element[], kind: "Ultimate Parent Entity" }] : []), ...all(structure, "CE").map((e) => ({ e, owners: all(e, "Ownership"), kind: "Constituent Entity or JV Group" }))];
  const names = new Map(companies.map(({ e }) => [text(e, "ID/TIN"), text(e, "ID/Name")]));
  const who = (tin: string | null) => (tin === null || tin === "NOTIN" ? "–" : names.get(tin) ?? tin);
  // Version 2.0 names the main calculation of a jurisdiction as well.
  const subgroup = (e: Element | undefined) => (e && !all(e, "TypeofSubGroup").every((t) => MAIN.has(t.text!)) ? [...new Set([who(text(e, "TIN")), ...all(e, "TypeofSubGroup").map((t) => label(t.text)!)])].filter((x) => x !== "–").join(", ") : "");
  const units = all(body, "JurisdictionSection").flatMap((s) => all(s, "GLoBETax/ETR").map((etr) => ({ s, etr, o: one(etr, "ETRStatus/ETRComputation/OverallComputation"), name: [country(placeOf(s)), subgroup(one(etr, "SubGroup") ?? one(s, "Jurisdiction/Subgroup"))].filter(Boolean).join(" · ") })));
  const calculated = units.filter((u) => u.o), codes = (path: string) => [...new Set(calculated.flatMap((u) => all(u.o, path)).map((x) => text(x, "AdjustmentItem")!))].sort();
  const unit = `Amounts in ${currency}`;

  const general: Page = { name: "1.1 Filing information", widths: [30, 60], lines: [
    { cells: ["GloBE Information Return (GIR)"], style: "title" },
    { cells: ["A copy for review with the same content as the XML. It is not an official form of the OECD or of a tax administration."], style: "note" }, { cells: [] },
    ...([["Filing Constituent Entity", text(info, "FilingCE/Name")], ["Jurisdiction", country(text(info, "FilingCE/ResCountryCode"))], ["TIN", text(info, "FilingCE/TIN")], ["Role of the filer", label(text(info, "FilingCE/Role"))],
      ["Name of the MNE Group", text(info, "NameMNE")], ["Reporting Fiscal Year", `${text(info, "Period/Start")} to ${text(info, "Period/End")}`], ["Kind of consolidated statements", label(text(info, "AccountingInfo/CFSofUPE"))], ["Accounting standard", text(info, "AccountingInfo/FAS")],
      ["Currency", currency], ["Document reference ID", text(info, "DocSpec/stf:DocRefId")], ["Document type", text(info, "DocSpec/stf:DocTypeIndic")], ["Additional information", text(info, "AdditionalInfo")]] as [string, Value][]).map((cells): Line => ({ cells })),
  ] };

  const shape: Page = { name: "1.3 Corporate structure", widths: [24, 16, 20, 16, 44, 34, 24, 12], sticky: 1, lines: [
    { cells: ["Company", "Jurisdiction", "TIN", "Kind", "GloBE status", "Rules in force", "Owner", "Interest"], style: "head" },
    ...companies.flatMap(({ e, owners, kind }): Line[] => (owners.length ? owners : [undefined]).map((o, i) => ({
      cells: [...(i ? [null, null, null, null, null, null] : [text(e, "ID/Name"), country(text(e, "ID/ResCountryCode")), text(e, "ID/TIN"), kind, all(e, "ID/GlobeStatus").map((x) => label(x.text)).join("; "), all(e, "ID/Rules").map((x) => label(x.text)).join("; ")]),
        o && (who(text(o, "TIN")) === "–" ? label(text(o, "OwnershipType")) : who(text(o, "TIN"))), o && amount(o, "OwnershipPercentage")], percent: [7],
    }))),
    ...all(structure, "ExcludedEntity").map((e): Line => ({ cells: [text(e, "Name"), null, null, "Excluded Entity", label(text(e, "Type"))] })),
  ] };

  const summary: Page = { name: "1.4 Summary", widths: [18, 34, 26, 34, 22, 26, 26], sticky: 1, lines: [
    { cells: ["Jurisdiction", "Subgroup", "Jurisdictions with taxing rights", "Safe harbour or exclusion", "ETR range", "QDMTT Top-up Tax range", "GloBE Top-up Tax range"], style: "head" },
    ...[...all(body, "Summary").filter((s) => one(s, "Jurisdiction")), ...all(body, "Summary/SummaryInformation")].map((s): Line => ({ cells: [country(text(s, "Jurisdiction/JurisdictionName")), subgroup(one(s, "Jurisdiction/Subgroup")), all(s, "JurWithTaxingRights").map((x) => country(x.text ?? text(x, "JurisdictionName"))).join(", "),
      all(s, "SafeHarbour").map((x) => label(x.text)).join("; "), label(text(s, "ETRRange")), label(text(s, "QDMTTut")), label(text(s, "GLoBETut"))] })),
  ] };

  const row = (name: string, path: string, more: Partial<Line> = {}): Line => ({ cells: [name, ...calculated.map((u) => amount(u.o, path))], ...more });
  const rate = (name: string, path: string): Line => row(name, path, { percent: calculated.map((_, i) => i + 1) });
  const section = (name: string): Line => ({ cells: [name], style: "section" });
  const items = (path: string) => codes(path).map((code): Line => ({ cells: [`  ${item(code)}`, ...calculated.map((u) => total(u.o, path, code))] }));
  const etr: Page = { name: "3 ETR and Top-up Tax", widths: [64, ...calculated.map(() => 24)], sticky: 1, lines: [
    { cells: [unit, ...calculated.map((u) => u.name)], style: "head" },
    section("3.2.1 Net GloBE Income"), row("Financial Accounting Net Income or Loss", "FANIL"), ...items("NetGlobeIncome/Adjustments"), row("Net GloBE Income or Loss", "NetGlobeIncome/Total", { style: "total" }),
    section("3.2.1 Adjusted Covered Taxes"), row("Aggregate current tax after allocation", second ? "AdjustedCoveredTax/AggregateCurrentTax" : "AdjustedCoveredTax/AggregrateCurrentTax"), ...items("AdjustedCoveredTax/Adjustments"), row("Adjusted Covered Taxes", "AdjustedCoveredTax/Total", { style: "total" }),
    section("3.2.2 Deferred tax"), row("Deferred tax expense", "AdjustedCoveredTax/DeferTaxAdjustAmt/DefTaxAmt"), ...items("AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments"),
    row("Recast down to 15%", "AdjustedCoveredTax/DeferTaxAdjustAmt/Recast/Higher"), row("Recast up to 15%", "AdjustedCoveredTax/DeferTaxAdjustAmt/Recast/Lower"), row("Total Deferred Tax Adjustment Amount", "AdjustedCoveredTax/DeferTaxAdjustAmt/Total", { style: "total" }),
    section("3.3 Top-up Tax"), rate("Effective Tax Rate", "ETRRate"), rate("Top-up Tax Percentage", "TopUpTaxPercentage"),
    row("Eligible Payroll Costs", "SubstanceExclusion/PayrollCost"), rate("Payroll percentage", "SubstanceExclusion/PayrollMarkUp"), row("Eligible Tangible Assets", "SubstanceExclusion/TangibleAssetValue"), rate("Tangible asset percentage", "SubstanceExclusion/TangibleAssetMarkup"),
    row("Substance-based Income Exclusion", "SubstanceExclusion/Total"), row("Excess Profits", "ExcessProfits"), row("Additional Current Top-up Tax (Article 4.1.5)", "AdditionalTopUpTax/Art4.1.5/AdditionalTopUpTax"), row("QDMTT", "QDMTT/Amount"), row("Top-up Tax", "TopUpTax", { style: "total" }),
    ...units.filter((u) => !u.o).map((u): Line => ({ cells: [`${u.name}: not calculated, because a safe harbour or the de minimis exclusion applies.`], style: "note" })),
  ] };

  const members = calculated.flatMap((u) => all(u.etr, "ETRStatus/ETRComputation/CEComputation").map((c) => ({ c, u })));
  const own = (path: string) => [...new Set(members.flatMap(({ c }) => all(c, path)).map((x) => text(x, "AdjustmentItem")!))].sort();
  const line = (name: string, path: string, style?: Line["style"]): Line => ({ cells: [name, ...members.map(({ c }) => amount(c, path))], style });
  const detail = (path: string) => own(path).map((code): Line => ({ cells: [`  ${item(code)}`, ...members.map(({ c }) => total(c, path, code))] }));
  const each: Page = { name: "3.2.4 Each company", widths: [64, ...members.map(() => 22)], sticky: 1, lines: [
    { cells: [unit, ...members.map(({ c }) => who(text(c, "TIN")))], style: "head" }, { cells: ["Jurisdiction", ...members.map(({ u }) => u.name)] },
    section("Income"), second ? line("Financial Accounting Net Income or Loss after Articles 3.4 and 3.5", "AdjustedFANIL/Post3.4and3.5FANIL") : line("Financial Accounting Net Income or Loss", "AdjustedFANIL/FANIL"), ...detail("NetGlobeIncome/Adjustments"), line("GloBE Income or Loss", "NetGlobeIncome/Total", "total"),
    section("Current tax"), line("Current tax expense", "AdjustedIncomeTax/IncomeTax"),
    { cells: ["Allocated from and to other companies", ...members.map(({ c }) => total(c, "AdjustedIncomeTax/CrossAllocation/Additions") - total(c, "AdjustedIncomeTax/CrossAllocation/Reductions"))] }, line("Current tax after allocation", "AdjustedIncomeTax/Total", "total"),
    section("Adjusted Covered Taxes"), ...detail("AdjustedCoveredTax/Adjustments"), line("Adjusted Covered Taxes", "AdjustedCoveredTax/Total", "total"),
    section("Deferred tax"), line("Deferred tax expense", "AdjustedCoveredTax/DeferTaxAdjustAmt/DeferTaxExpense"), ...detail("AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment"), line("Total Deferred Tax Adjustment Amount", "AdjustedCoveredTax/DeferTaxAdjustAmt/Total", "total"),
  ] };

  const taxed = all(body, "JurisdictionSection").flatMap((s) => all(s, "LowTaxJurisdiction/LTCE").map((c) => ({ s, c })));
  const allocation: Page = { name: "3.4 Allocation of Top-up Tax", widths: [18, 24, 22, 22, 24, 18, 14, 22, 22, 22], sticky: 1, lines: [
    { cells: ["Low-Taxed jurisdiction", "Low-Taxed Constituent Entity", "GloBE Income or Loss", "Top-up Tax", "Parent Entity that pays", "Jurisdiction of the parent", "Inclusion Ratio", "Allocable Share", "IIR offset", "Top-up Tax payable"], style: "head" },
    ...taxed.flatMap(({ s, c }): Line[] => {
      const parents = all(c, "IIR/ParentEntity");
      return (parents.length ? parents : [undefined]).map((p, i) => ({ cells: [...(i ? [null, null, null, null] : [country(placeOf(s)), who(text(c, "TIN")), amount(c, "IIR/NetGlobeIncome"), amount(c, "IIR/TopUpTax")]),
        p ? who(text(p, "TIN")) : "No parent pays under the IIR", p && country(text(p, "ResCountryCode")), p && amount(p, "InclusionRatio"), p && amount(p, "TopUpTaxShare"), p && amount(p, "IIROffSet"), p && amount(p, "TopUpTax")], percent: [6] }));
    }),
    ...(taxed.length ? [] : [{ cells: ["There is no Top-up Tax for other jurisdictions to collect."], style: "note" } satisfies Line]),
    ...(one(body, "UTPRAttribution") ? [{ cells: [] }, section("3.4.3 UTPR attribution"), { cells: ["Jurisdiction", "Employees", "Eligible Tangible Assets", "UTPR Percentage", "Top-up Tax attributed"], style: "head" } satisfies Line,
      ...all(body, "UTPRAttribution/Attribution").map((a): Line => ({ cells: [country(text(a, "ResCountryCode")), amount(a, "Employees"), amount(a, "TangibleAssetValue"), amount(a, "UTPRPercentage"), amount(a, "UTPRTopUpTaxAttributed")], percent: [3] }))] : []),
  ] };

  const every: Page = { name: "All XML elements", widths: [90, 34, 70], sticky: 1, lines: [{ cells: ["Element (path in the XML)", "Value", "Meaning of the code"], style: "head" }, ...leaves(root).map(([path, v]): Line => ({ cells: [path, v, codeLabel(v)] }))] };
  return [general, shape, summary, etr, each, allocation, every];
}

/** Every value of the return with its place, attributes included. */
export function leaves(e: Element, path = e.name): [path: string, value: string][] {
  const own = Object.entries(e.attributes).flatMap(([k, v]): [string, string][] => (v === undefined ? [] : [[`${path}/@${k}`, v]]));
  if (e.text !== null) return [[path, e.text], ...own];
  const seen = new Map<string, number>(), count = (name: string) => e.children.filter((c) => c.name === name).length;
  return [...own, ...e.children.flatMap((c) => {
    const k = (seen.get(c.name) ?? 0) + 1;
    seen.set(c.name, k);
    return leaves(c, `${path}/${c.name}${count(c.name) > 1 ? `[${k}]` : ""}`);
  })];
}
export const returnWorkbook = async (root: Element, options: { country: (code: string) => string }) => workbook(returnPages(root, { ...options, codeLabel: await codeLabels(root.attributes.version === "2.0" ? "2.0" : "1.0") }));

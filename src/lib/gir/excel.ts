/**
 * The information return as a workbook to read and to check. It is written from the same tree as the XML, so the two
 * cannot differ: the first sheets follow the sections of the return, the last one lists every value of the file.
 */
import { isItem, itemName } from "../pillar2/items.ts";
import { type Line, type Page, type Value, workbook } from "../workbook.ts";
import { codeLabel } from "./labels.ts";
import type { Element } from "./xml.ts";

const all = (e: Element | undefined, path: string): Element[] => path.split("/").reduce<Element[]>((at, name) => at.flatMap((x) => x.children.filter((c) => c.name === name)), e ? [e] : []);
const one = (e: Element | undefined, path: string) => all(e, path)[0] as Element | undefined;
const text = (e: Element | undefined, path: string): string | null => one(e, path)?.text ?? null;
const amount = (e: Element | undefined, path: string): number | null => { const t = text(e, path); return t === null ? null : Number(t); };
const total = (e: Element | undefined, path: string, code?: string) => all(e, path).filter((x) => !code || text(x, "AdjustmentItem") === code).flatMap((x) => (x.text === null ? all(x, "Amount") : [x])).reduce((s, x) => s + Number(x.text), 0);
const label = (code: string | null) => (code === null ? null : codeLabel(code) ?? code);
const item = (code: string) => (isItem(code) ? `${itemName(code)} (${label(code)})` : label(code)!);

export function returnPages(root: Element, options: { country: (code: string) => string }): Page[] {
  const body = one(root, "GLOBEBody")!, info = one(body, "FilingInfo")!, structure = one(body, "GeneralSection/CorporateStructure"), currency = text(info, "AccountingInfo/Currency")!;
  const country = (code: string | null) => (code === null ? null : options.country(code));
  const upe = one(structure, "UPE/OtherUPE") ?? one(structure, "UPE/ExcludedUPE");
  const companies = [...(upe ? [{ e: upe, owners: [] as Element[], kind: "최종모기업" }] : []), ...all(structure, "CE").map((e) => ({ e, owners: all(e, "Ownership"), kind: "구성기업·공동기업" }))];
  const names = new Map(companies.map(({ e }) => [text(e, "ID/TIN"), text(e, "ID/Name")]));
  const who = (tin: string | null) => (tin === null || tin === "NOTIN" ? "–" : names.get(tin) ?? tin);
  const subgroup = (e: Element | undefined) => (e ? [...new Set([who(text(e, "TIN")), ...all(e, "TypeofSubGroup").map((t) => label(t.text)!)])].filter((x) => x !== "–").join(", ") : "");
  const units = all(body, "JurisdictionSection").flatMap((s) => all(s, "GLoBETax/ETR").map((etr) => ({ s, etr, o: one(etr, "ETRStatus/ETRComputation/OverallComputation"), name: [country(text(s, "Jurisdiction")), subgroup(one(etr, "SubGroup"))].filter(Boolean).join(" · ") })));
  const calculated = units.filter((u) => u.o), codes = (path: string) => [...new Set(calculated.flatMap((u) => all(u.o, path)).map((x) => text(x, "AdjustmentItem")!))].sort();
  const unit = `단위: ${currency}`;

  const general: Page = { name: "1.1 신고 정보", widths: [30, 60], lines: [
    { cells: ["글로벌최저한세 정보신고서 (GIR)"], style: "title" },
    { cells: ["학습용으로 만든 검토 자료입니다. XML과 같은 내용이며 OECD나 세무당국의 공식 서식이 아닙니다."], style: "note" }, { cells: [] },
    ...([["신고하는 회사", text(info, "FilingCE/Name")], ["소재지국", country(text(info, "FilingCE/ResCountryCode"))], ["납세자번호", text(info, "FilingCE/TIN")], ["신고 자격", label(text(info, "FilingCE/Role"))],
      ["그룹 이름", text(info, "NameMNE")], ["회계연도", `${text(info, "Period/Start")} ~ ${text(info, "Period/End")}`], ["연결재무제표 종류", label(text(info, "AccountingInfo/CFSofUPE"))], ["회계기준", text(info, "AccountingInfo/FAS")],
      ["표시 통화", currency], ["XML 자료 번호", text(info, "DocSpec/stf:DocRefId")], ["자료 구분", text(info, "DocSpec/stf:DocTypeIndic") === "OECD11" ? "시험용 (OECD11)" : "신규 (OECD1)"], ["추가 설명", text(info, "AdditionalInfo")]] as [string, Value][]).map((cells): Line => ({ cells })),
  ] };

  const shape: Page = { name: "1.3 기업 구조", widths: [24, 16, 20, 16, 44, 34, 24, 12], sticky: 1, lines: [
    { cells: ["회사", "소재지국", "납세자번호", "구분", "지위", "적용하는 규칙", "소유자", "지분율"], style: "head" },
    ...companies.flatMap(({ e, owners, kind }): Line[] => (owners.length ? owners : [undefined]).map((o, i) => ({
      cells: [...(i ? [null, null, null, null, null, null] : [text(e, "ID/Name"), country(text(e, "ID/ResCountryCode")), text(e, "ID/TIN"), kind, all(e, "ID/GlobeStatus").map((x) => label(x.text)).join("; "), all(e, "ID/Rules").map((x) => label(x.text)).join("; ")]),
        o && (who(text(o, "TIN")) === "–" ? label(text(o, "OwnershipType")) : who(text(o, "TIN"))), o && amount(o, "OwnershipPercentage")], percent: [7],
    }))),
    ...all(structure, "ExcludedEntity").map((e): Line => ({ cells: [text(e, "Name"), null, null, "제외기업", label(text(e, "Type"))] })),
  ] };

  const summary: Page = { name: "1.4 요약", widths: [18, 34, 26, 34, 22, 26, 26], sticky: 1, lines: [
    { cells: ["국가", "하위그룹", "과세할 수 있는 나라", "세이프하버·제외", "실효세율 구간", "자국 추가세 (QDMTT) 구간", "추가세액 구간"], style: "head" },
    ...all(body, "Summary").map((s): Line => ({ cells: [country(text(s, "Jurisdiction/JurisdictionName")), subgroup(one(s, "Jurisdiction/Subgroup")), all(s, "JurWithTaxingRights").map((x) => country(text(x, "JurisdictionName"))).join(", "),
      all(s, "SafeHarbour").map((x) => label(x.text)).join("; "), label(text(s, "ETRRange")), label(text(s, "QDMTTut")), label(text(s, "GLoBETut"))] })),
  ] };

  const row = (name: string, path: string, more: Partial<Line> = {}): Line => ({ cells: [name, ...calculated.map((u) => amount(u.o, path))], ...more });
  const rate = (name: string, path: string): Line => row(name, path, { percent: calculated.map((_, i) => i + 1) });
  const section = (name: string): Line => ({ cells: [name], style: "section" });
  const items = (path: string) => codes(path).map((code): Line => ({ cells: [`  ${item(code)}`, ...calculated.map((u) => total(u.o, path, code))] }));
  const etr: Page = { name: "3 실효세율과 추가세액", widths: [64, ...calculated.map(() => 24)], sticky: 1, lines: [
    { cells: [unit, ...calculated.map((u) => u.name)], style: "head" },
    section("3.2.1 글로벌최저한세소득"), row("회계상 순이익", "FANIL"), ...items("NetGlobeIncome/Adjustments"), row("순글로벌최저한세소득", "NetGlobeIncome/Total", { style: "total" }),
    section("3.2.1 조정대상조세"), row("당기법인세 합계 (배분 후)", "AdjustedCoveredTax/AggregrateCurrentTax"), ...items("AdjustedCoveredTax/Adjustments"), row("조정대상조세", "AdjustedCoveredTax/Total", { style: "total" }),
    section("3.2.2 이연법인세"), row("이연법인세비용", "AdjustedCoveredTax/DeferTaxAdjustAmt/DefTaxAmt"), ...items("AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments"),
    row("15%로 낮춘 금액", "AdjustedCoveredTax/DeferTaxAdjustAmt/Recast/Higher"), row("15%로 높인 금액", "AdjustedCoveredTax/DeferTaxAdjustAmt/Recast/Lower"), row("총이연법인세조정금액", "AdjustedCoveredTax/DeferTaxAdjustAmt/Total", { style: "total" }),
    section("3.3 추가세액"), rate("실효세율", "ETRRate"), rate("추가세액 비율", "TopUpTaxPercentage"),
    row("인건비", "SubstanceExclusion/PayrollCost"), rate("인건비 비율", "SubstanceExclusion/PayrollMarkUp"), row("유형자산", "SubstanceExclusion/TangibleAssetValue"), rate("유형자산 비율", "SubstanceExclusion/TangibleAssetMarkup"),
    row("실질기반제외소득", "SubstanceExclusion/Total"), row("초과이익", "ExcessProfits"), row("추가 당기추가세액 (4.1.5)", "AdditionalTopUpTax/Art4.1.5/AdditionalTopUpTax"), row("자국 추가세 (QDMTT)", "QDMTT/Amount"), row("추가세액", "TopUpTax", { style: "total" }),
    ...units.filter((u) => !u.o).map((u): Line => ({ cells: [`${u.name}: 세이프하버나 소액 제외를 적용해 계산하지 않습니다.`], style: "note" })),
  ] };

  const members = calculated.flatMap((u) => all(u.etr, "ETRStatus/ETRComputation/CEComputation").map((c) => ({ c, u })));
  const own = (path: string) => [...new Set(members.flatMap(({ c }) => all(c, path)).map((x) => text(x, "AdjustmentItem")!))].sort();
  const line = (name: string, path: string, style?: Line["style"]): Line => ({ cells: [name, ...members.map(({ c }) => amount(c, path))], style });
  const detail = (path: string) => own(path).map((code): Line => ({ cells: [`  ${item(code)}`, ...members.map(({ c }) => total(c, path, code))] }));
  const each: Page = { name: "3.2.4 회사별 계산", widths: [64, ...members.map(() => 22)], sticky: 1, lines: [
    { cells: [unit, ...members.map(({ c }) => who(text(c, "TIN")))], style: "head" }, { cells: ["국가", ...members.map(({ u }) => u.name)] },
    section("소득"), line("회계상 순이익", "AdjustedFANIL/FANIL"), ...detail("NetGlobeIncome/Adjustments"), line("글로벌최저한세소득", "NetGlobeIncome/Total", "total"),
    section("당기법인세"), line("당기법인세비용", "AdjustedIncomeTax/IncomeTax"),
    { cells: ["다른 회사와의 배분", ...members.map(({ c }) => total(c, "AdjustedIncomeTax/CrossAllocation/Additions") - total(c, "AdjustedIncomeTax/CrossAllocation/Reductions"))] }, line("배분 후 당기법인세", "AdjustedIncomeTax/Total", "total"),
    section("조정대상조세"), ...detail("AdjustedCoveredTax/Adjustments"), line("조정대상조세", "AdjustedCoveredTax/Total", "total"),
    section("이연법인세"), line("이연법인세비용", "AdjustedCoveredTax/DeferTaxAdjustAmt/DeferTaxExpense"), ...detail("AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment"), line("총이연법인세조정금액", "AdjustedCoveredTax/DeferTaxAdjustAmt/Total", "total"),
  ] };

  const taxed = all(body, "JurisdictionSection").flatMap((s) => all(s, "LowTaxJurisdiction/LTCE").map((c) => ({ s, c })));
  const allocation: Page = { name: "3.4 추가세액 배분", widths: [18, 24, 22, 22, 24, 18, 14, 22, 22, 22], sticky: 1, lines: [
    { cells: ["저율과세국", "저율과세 회사", "글로벌최저한세소득", "추가세액", "내는 모기업", "모기업 소재지국", "소득산입비율", "모기업 몫", "차감액", "내는 추가세액"], style: "head" },
    ...taxed.flatMap(({ s, c }): Line[] => {
      const parents = all(c, "IIR/ParentEntity");
      return (parents.length ? parents : [undefined]).map((p, i) => ({ cells: [...(i ? [null, null, null, null] : [country(text(s, "Jurisdiction")), who(text(c, "TIN")), amount(c, "IIR/NetGlobeIncome"), amount(c, "IIR/TopUpTax")]),
        p ? who(text(p, "TIN")) : "소득산입규칙으로 내는 모기업 없음", p && country(text(p, "ResCountryCode")), p && amount(p, "InclusionRatio"), p && amount(p, "TopUpTaxShare"), p && amount(p, "IIROffSet"), p && amount(p, "TopUpTax")], percent: [6] }));
    }),
    ...(taxed.length ? [] : [{ cells: ["다른 나라에서 걷을 추가세액이 없습니다."], style: "note" } satisfies Line]),
    ...(one(body, "UTPRAttribution") ? [{ cells: [] }, section("3.4.3 소득산입보완규칙 배분"), { cells: ["국가", "종업원 수", "유형자산", "배분 비율", "배분액"], style: "head" } satisfies Line,
      ...all(body, "UTPRAttribution/Attribution").map((a): Line => ({ cells: [country(text(a, "ResCountryCode")), amount(a, "Employees"), amount(a, "TangibleAssetValue"), amount(a, "UTPRPercentage"), amount(a, "UTPRTopUpTaxAttributed")], percent: [3] }))] : []),
  ] };

  const every: Page = { name: "XML 전체 항목", widths: [90, 34, 70], sticky: 1, lines: [{ cells: ["항목 (XML 경로)", "값", "코드의 뜻"], style: "head" }, ...leaves(root).map(([path, v]): Line => ({ cells: [path, v, codeLabel(v)] }))] };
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
export const returnWorkbook = (...args: Parameters<typeof returnPages>) => workbook(returnPages(...args));

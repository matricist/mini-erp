/** The return: what the schema, the calculation and the user guide of the OECD ask of it. */
import { describe, expect, it } from "vitest";
import type { Book } from "../src/lib/erp/read.ts";
import { returnPages } from "../src/lib/gir/excel.ts";
import { codeLabels } from "../src/lib/gir/labels.ts";
import { sample } from "../scripts/sample-data.ts";
import { run, schemaErrors } from "../src/node.ts";
import { add, change, pair, set, without, year } from "./pair.ts";

const now = new Date("2026-12-22T01:02:03.004Z");
/** A plain reading of the file, apart from the code that wrote it. */
class Node {
  children: Node[] = []; text = "";
  constructor(readonly name: string, readonly attributes: string) {}
  all(path: string): Node[] { return path.split("/").reduce<Node[]>((at, name) => at.flatMap((n) => n.children.filter((c) => c.name === name)), [this]); }
  one(path: string): Node { const found = this.all(path); if (found.length !== 1) throw new Error(`${found.length} × ${path} in ${this.name}`); return found[0]; }
  value(path: string): string { return this.one(path).text; }
  n(path: string): number { return Number(this.value(path)); }
  deep(name: string): Node[] { return this.children.flatMap((c) => [...(c.name === name ? [c] : []), ...c.deep(name)]); }
  sum(path: string): number { return this.all(path).reduce((s, x) => s + Number(x.text), 0); }
}
function parse(xml: string): Node {
  const root = new Node("", ""), stack = [root];
  for (const [, end, name, attributes, text] of xml.replace(/<\?.*?\?>/, "").matchAll(/<(\/?)(?:\w+:)?([\w.\-]+)([^>]*)>([^<]*)/g)) {
    if (end) { stack.pop(); continue; }
    const node = new Node(name, attributes);
    node.text = text.trim();
    stack[stack.length - 1].children.push(node); stack.push(node);
  }
  return root.children[0];
}
const file = (b: Book) => {
  const r = run(b, { now });
  return { ...r, d: r.data!, p: r.result!, xml: r.gir?.xml ?? null, stops: r.problems.filter((x) => x.stops).map((x) => x.text), said: r.problems.map((x) => x.text).join("\n") };
};
/** The names of version 2.0 that differ from those of 1.0, and what only one of them holds in the computation of a unit. */
const RENAMED: Record<string, string> = { AggregrateCurrentTax: "AggregateCurrentTax", PostFilingAdjust: "LossCarryBacks", UtilizedInRFY: "UtilisedInRFY" };
const figures = (n: Node, at = ""): string[] => (n.children.length ? n.children.flatMap((c) => figures(c, `${at}/${RENAMED[c.name] ?? c.name}`)) : [`${at} ${n.text}`]);
const years = (x: string) => x.replace(/(\d{4})-(01-01|12-31)$/, "$1");
/** The same input in version 2.0: valid by its own schema, and with the same figures as version 1.0 in the computation of every unit. */
async function second(b: Book, first: string) {
  const made = file(set(b, { schema_version: "2.0" }));
  expect(made.stops).toEqual([]);
  expect(await schemaErrors(made.xml!)).toEqual([]);
  returnPages(made.gir!.tree!, { country: (c) => c, codeLabel: await codeLabels("2.0") });
  const o = "ETRStatus/ETRComputation/OverallComputation", one = parse(first).one("GLOBEBody"), two = parse(made.xml!).one("GLOBEBody");
  const kept = (n: Node) => figures(n).map(years).filter((x) => !/RecaptureDeferred|Transition|IntShippingIncome\/Total |ETRRate|MarkUp|Markup|Percentage|Ratio|MinRate|Adjustments\/Amount 0$|Item GIR2509|SBIEAvailable|DeMinAvailable|QDMTTNeutralisation/.test(x)).sort();
  const pick = (body: Node) => body.all("JurisdictionSection/GLoBETax/ETR").flatMap((e) => e.all(o)).map(kept);
  expect(pick(two)).toEqual(pick(one));
  expect(two.all("JurisdictionSection")).toHaveLength(one.all("JurisdictionSection/GLoBETax/ETR").length);
  const iir = (body: Node) => body.all("JurisdictionSection/LowTaxJurisdiction/LTCE/IIR").map((x) => x.children.filter((c) => c.text).map((c) => c.text)).sort();
  expect(iir(two)).toEqual(iir(one));
  expect(two.sum("JurisdictionSection/LowTaxJurisdiction/UTPR")).toBe(one.sum("JurisdictionSection/LowTaxJurisdiction/UTPR/UTPRCalculation/TotalUTPRTopUpTax"));
}
/** The return, checked against the schema and against itself: every total is the sum of what is reported below it. */
async function valid(b: Book, both = true) {
  const made = file(b);
  expect(made.problems.filter((x) => x.stops)).toEqual([]);
  expect(await schemaErrors(made.xml!)).toEqual([]);
  if (both) await second(b, made.xml!);
  const root = parse(made.xml!), body = root.one("GLOBEBody"), near = (a: number, b: number, what: string) => expect(Math.abs(a - b), `${what}: ${a} / ${b}`).toBeLessThanOrEqual(12);
  for (const section of body.all("JurisdictionSection")) {
    const where = section.value("Jurisdiction");
    for (const etr of section.all("GLoBETax/ETR/ETRStatus/ETRComputation")) {
      const o = etr.one("OverallComputation"), companies = etr.all("CEComputation");
      // Investment Entities count with the group's share (Article 7.4), while each company is reported in full.
      const wholly = !made.p.groups.some((g) => Math.round(g.netIncome) === o.n("NetGlobeIncome/Total") && g.key.endsWith("|ie"));
      for (const c of companies) {
        near(c.n("AdjustedFANIL/Total") + c.sum("NetGlobeIncome/Adjustments/Amount"), c.n("NetGlobeIncome/Total"), `${where} company income`);
        near(c.n("AdjustedIncomeTax/IncomeTax") + c.sum("AdjustedIncomeTax/CrossAllocation/Additions") - c.sum("AdjustedIncomeTax/CrossAllocation/Reductions"), c.n("AdjustedIncomeTax/Total"), `${where} current tax`);
        if (wholly) near(c.n("AdjustedIncomeTax/Total") + c.sum("AdjustedCoveredTax/Adjustments/Amount"), c.n("AdjustedCoveredTax/Total"), `${where} covered tax`);
        for (const x of c.all("NetGlobeIncome/Adjustments")) if (x.value("AdjustmentItem") === "GIR2001") expect(x.all("Amount")).toHaveLength(1);
      }
      near(o.n("AdjustedCoveredTax/AggregrateCurrentTax") + o.sum("AdjustedCoveredTax/Adjustments/Amount"), o.n("AdjustedCoveredTax/Total"), `${where} numerator`);
      near(companies.reduce((s, c) => s + c.n("AdjustedCoveredTax/Total"), 0) + o.all("AdjustedCoveredTax/Adjustments").filter((x) => ["GIR2702", "GIR2719", "GIR2720"].includes(x.value("AdjustmentItem"))).reduce((s, x) => s + x.n("Amount"), 0), o.n("AdjustedCoveredTax/Total"), `${where} covered taxes of the companies`);
      if (!wholly) continue;
      near(o.n("AdjustedFANIL") + o.sum("NetGlobeIncome/Adjustments/Amount"), o.n("NetGlobeIncome/Total"), `${where} income`);
      near(companies.reduce((s, c) => s + c.n("NetGlobeIncome/Total"), 0), o.n("NetGlobeIncome/Total"), `${where} income of the companies`);
      for (const x of o.all("AdjustedCoveredTax/DeferTaxAdjustAmt")) {
        near(x.n("DefTaxAmt") - x.n("DiffCarryValue") + x.n("GLoBEValue"), x.n("BefRecastAdjust"), `${where} carrying values`);
        near(x.n("BefRecastAdjust") + x.sum("Adjustments/Amount"), x.n("PreRecast"), `${where} deferred tax`);
        near(x.n("PreRecast") + x.sum("Recast/Higher") + x.sum("Recast/Lower"), x.n("Total"), `${where} recast`);
        near(companies.reduce((s, c) => s + c.n("AdjustedCoveredTax/DeferTaxAdjustAmt/Total"), 0), x.n("Total"), `${where} deferred tax of the companies`);
      }
      const e = o.one("ExcessNegTaxExpense");
      near(e.n("PriorYearBalance") + e.n("GeneratedInRFY") - e.n("UtilizedInRFY"), e.n("Remaining"), `${where} negative tax expense`);
    }
    const topup = section.all("GLoBETax/ETR/ETRStatus/ETRComputation/OverallComputation/TopUpTax").reduce((s, x) => s + Number(x.text), 0);
    near(section.sum("LowTaxJurisdiction/TopUpTaxAmount"), topup, `${where} top-up tax`);
    near(section.sum("LowTaxJurisdiction/LTCE/IIR/TopUpTax"), topup, `${where} top-up tax of the companies`);
    for (const x of section.all("LowTaxJurisdiction/LTCE/IIR/ParentEntity")) near(x.n("TopUpTaxShare") - x.n("IIROffSet"), x.n("TopUpTax"), `${where} offset`);
  }
  for (const c of body.all("GeneralSection/CorporateStructure/CE")) expect(c.sum("Ownership/OwnershipPercentage"), c.value("ID/Name")).toBeCloseTo(1, 3);
  const references = root.deep("DocRefId").map((x) => x.text);
  expect(new Set(references).size).toBe(references.length);
  const section = (j: string) => body.all("JurisdictionSection").find((x) => x.value("Jurisdiction") === j)!;
  return { ...made, root, body, section, ce: (name: string) => body.all("GeneralSection/CorporateStructure/CE").find((x) => x.value("ID/Name") === name)! };
}
const texts = (list: Node[]) => list.map((x) => x.text);
const law = (b: Book, cells: Record<string, string>, country?: string) => change(b, "countries", (c) => !country || c.country === country, cells);
const company = (b: Book, code: string, cells: Record<string, string | number | null>) => change(b, "companies", (c) => c.company === code, cells);
const elect = (b: Book, election: string, o: { country?: string; company?: string; from?: number; until?: number } = {}) => add(b, "elections", { election, country: o.country ?? null, company: o.company ?? null, from: o.from ?? 2025, until: o.until ?? null });
/** Parent in Korea and a branch in Viet Nam with income of 1000 and tax of 50 there, no Korean tax. */
const simple = (more: Parameters<typeof year>[0] = []) => pair([...year([["65", 7]]), ...year([["41", -1000e6], ["91", 50e6], ...more], "3000")]);
const overall = (made: { section: (j: string) => Node }, j: string) => made.section(j).all("GLoBETax/ETR")[0].one("ETRStatus/ETRComputation/OverallComputation");

describe("the return of the sample group", () => {
  it("is valid and carries the calculation over unchanged", async () => {
    const { p, body, section, root, ce, gir } = await valid(sample());
    for (const g of p.groups) {
      const j = g.key.split("|")[0], jv = !g.key.includes("|main|");
      const o = section(j).all("GLoBETax/ETR").find((x) => (x.all("SubGroup").length > 0) === jv)!.one("ETRStatus/ETRComputation/OverallComputation");
      expect(o.n("NetGlobeIncome/Total")).toBe(Math.round(g.netIncome));
      expect(o.n("AdjustedCoveredTax/Total")).toBe(Math.round(g.tax));
      expect(o.n("ETRRate")).toBeCloseTo(g.etr!, 4);
      expect(o.n("ExcessProfits")).toBe(Math.round(g.excessProfit));
      expect(o.n("TopUpTax")).toBe(Math.round(g.topup));
      expect(o.sum("QDMTT/Amount")).toBe(Math.round(g.qdmtt));
    }
    expect(section("KR").value("GLoBETax/ETR/SubGroup/TypeofSubGroup")).toBe("GIR1605");
    expect(root.value("MessageSpec/ReportingPeriod")).toBe("2025-12-31");
    expect(gir!.messageRefId).toMatch(/^KR2025KR/);
    expect(texts(ce("Hanbit Energy").all("ID/GlobeStatus"))).toEqual(["GIR313"]);
    expect(texts(ce("Hanbit Energy").all("Ownership/OwnershipType"))).toEqual(["GIR801", "GIR806"]);
    // Hanbit Asia is partly owned and pays before Hanbit Holdings, which takes the place of Hanbit Electronics.
    expect(ce("Hanbit Asia").value("QIIR/POPE-IPE")).toBe("GIR901");
    expect(ce("Hanbit Asia").all("QIIR/Exception")).toEqual([]);
    expect(ce("Hanbit Electronics").value("QIIR/Exception/TIN")).toBe("SAMPLE-HQ");
    expect(texts(body.all("GeneralSection/RecJurCode"))).toEqual(["KR", "SG", "VN"]);
    // Every record of the message is named for the ERP, in the order of the file.
    expect(gir!.records.map((x) => x.docRefId)).toEqual(texts(root.deep("DocRefId")));
  });
  it("sends the section of a jurisdiction to those that may tax it and to the UPE", async () => {
    const { body, section } = await valid(law(sample(), { iir: "no", qiir: "no" }, "VN"));
    // VN has only a QDMTT now: the structure of the group, but not the summary.
    expect(texts(body.all("GeneralSection/RecJurCode"))).toEqual(["KR", "SG", "VN"]);
    expect(texts(body.all("Summary")[0].all("RecJurCode"))).toEqual(["KR", "SG"]);
    expect(["PH", "VN", "US"].map((j) => texts(section(j).all("RecJurCode")))).toEqual([["KR", "SG"], ["KR", "VN"], ["KR"]]);
  });
  it("reports elections with their years, revoked ones included", async () => {
    let b = elect(sample(), "3.2.2", { country: "KR" });
    b = elect(elect(b, "5.3.1", { country: "PH" }), "3.2.1b", { company: "1000", from: 2024 });
    const { section } = await valid(elect(b, "4.5", { country: "SG", from: 2023, until: 2024 }));
    const of = (j: string) => section(j).all("GLoBETax/ETR")[0].one("Election");
    expect([of("KR").value("Art3.2.2/Status"), of("KR").value("Art3.2.2/ElectionYear")]).toEqual(["true", "2025-01-01"]);
    expect([of("SG").value("Art4.5/Status"), of("SG").value("Art4.5/RevocationYear")]).toEqual(["false", "2024-01-01"]);
    expect(of("PH").value("Art5.3.1")).toBe("true");
    expect(section("PH").deep("SubstanceExclusion")).toEqual([]);
    expect(section("KR").deep("Art3.2.1b")[0].value("ElectionYear")).toBe("2024-01-01");
  });
  it("puts a safe harbour in the place of the computation", async () => {
    const base = elect(elect(elect(sample(), "tcsh", { country: "US" }), "5.5.1", { country: "PH" }), "utprsh"), ph = (cells: Record<string, number>) => law(base, { revenue1: 0, income1: 0, revenue2: 0, income2: 0, ...cells } as never, "PH");
    // Passes only where the euro is worth enough.
    expect(file(set(ph({}), { eur_rate: 100 })).p.tests.find((u) => u.jurisdiction === "PH")!.deMinimis.applied).toBe(false);
    const missing = file(set(ph({}), { eur_rate: 10000 }));
    expect([missing.xml, missing.stops]).toEqual([null, [expect.stringContaining("FANIL of 2024"), expect.stringContaining("FANIL of 2023")]]);
    const { section, body, d, p } = await valid(set(ph({ fanil1: 3_000, fanil2: 0 }), { eur_rate: 10000 }));
    const at = section("PH").one("GLoBETax/ETR/ETRStatus"), us = section("US").one("GLoBETax/ETR/ETRStatus");
    expect(at.all("ETRComputation")).toEqual([]);
    expect(texts(at.all("ETRException/Deminimis-SimplifiedNMCECalc/FinancialData/Year"))).toEqual(["2025-01-01", "2024-01-01", "2023-01-01"]);
    expect(at.n("ETRException/Deminimis-SimplifiedNMCECalc/Average/FANIL")).toBe(Math.round((p.base.get(d.entities.find((e) => e.code === "4200")!.id)!.fanil + 3_000) / 3));
    expect(us.all("ETRComputation")).toEqual([]);
    expect(us.all("ETRException/TransitionalCbCRSafeHarbour/IncomeTax").length).toBe(1);
    expect(section("PH").all("LowTaxJurisdiction")).toEqual([]);
    expect(texts(body.all("Summary").find((s) => s.value("Jurisdiction/JurisdictionName") === "PH")!.all("SafeHarbour"))).toEqual(["GIR1201"]);
    expect(section("KR").all("GLoBETax/ETR/ETRStatus/ETRException/UTPRSafeHarbour/CITRate")[0].text).toBe("0.24");
  });
  const undertaxed = () => law(law(law(sample(), { iir: "no", qiir: "no" }), { qutpr: "yes" }, "KR"), { qutpr: "yes" }, "US");
  it("attributes what no parent collects under the UTPR", async () => {
    const { body, section, p, ce } = await valid(undertaxed());
    expect(section("PH").n("LowTaxJurisdiction/UTPR/UTPRCalculation/TotalUTPRTopUpTax")).toBe(Math.round(p.utpr.total));
    expect(section("PH").all("LowTaxJurisdiction/LTCE/IIR/ParentEntity")).toEqual([]);
    const rows = body.one("UTPRAttribution").all("Attribution");
    expect(rows.map((r) => r.value("ResCountryCode")).sort()).toEqual(["KR", "US"]);
    expect(rows.reduce((s, r) => s + r.n("UTPRPercentage"), 0)).toBeCloseTo(1, 3);
    expect(Math.abs(rows.reduce((s, r) => s + r.n("UTPRTopUpTaxAttributed"), 0) - p.utpr.total)).toBeLessThan(2);
    expect([ce("Hanbit Philippines").value("QUTPR/AggOwnership"), ce("Hanbit Philippines").value("QUTPR/UPEOwnership")]).toEqual(["0", "false"]);
    // Article 9.3 takes it away again.
    const phase = await valid(set(undertaxed(), { phase_start: "2025-01-01" }));
    expect(phase.body.all("UTPRAttribution")).toEqual([]);
    expect(phase.section("PH").value("GLoBETax/InitialIntActivity/StartDate")).toBe("2025-01-01");
    expect(phase.ce("Hanbit Philippines").one("QUTPR").children.map((x) => [x.name, x.text])).toEqual([["Art9.3", "true"]]);
  });
  it("gives no share of it to a jurisdiction that still collects for earlier years (Article 2.6.3)", async () => {
    const b = add(undertaxed(), "entries", { item: "C03", country: "US", value: 5000 }, { item: "M61", country: "US", value: 2000 }), { body, p, next } = await valid(b);
    const us = body.all("UTPRAttribution/Attribution").find((x) => x.value("ResCountryCode") === "US")!;
    expect(["UTPRTopUpTaxCarryForward", "UTPRPercentage", "UTPRTopUpTaxAttributed", "AddCashTaxExpense", "UTPRTopUpTaxCarriedForward"].map((x) => us.n(x))).toEqual([5000, 0, 0, 2000, 3000]);
    expect(p.utpr.byJurisdiction.KR).toBeCloseTo(p.utpr.total, 0);
    expect(next!.balances.filter((x) => x.item === "C03").map((x) => [x.jurisdiction, x.amount])).toEqual([["US", 3000]]);
  });
  it("says in the workbook what the XML says", async () => {
    const { gir } = file(sample()), pages = returnPages(gir!.tree!, { country: (c) => c, codeLabel: await codeLabels() }), last = pages[pages.length - 1].lines.slice(1).map((l) => String(l.cells[1]));
    // Read from the text of the file: every value between two tags.
    const plain = (x: string) => x.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
    const values = [...gir!.xml!.matchAll(/<([\w:.-]+)[^>]*>([^<]+)<\/\1>/g)].map((m) => plain(m[2])), rest = [...last];
    expect(values.length).toBeGreaterThan(300);
    for (const v of values) { const i = rest.indexOf(v); expect(i, v).toBeGreaterThanOrEqual(0); rest.splice(i, 1); }
  });
});

describe("structures the sample does not have", () => {
  it("names Excluded Entities apart and looks through them", async () => {
    // Hanbit Asia as an Excluded Entity: Hanbit Philippines is held through it.
    const b = company(sample(), "4100", { kind: "EXCLUDED" });
    expect(file(b).stops.join()).toContain("kind of Excluded Entity");
    const { body, ce } = await valid(company(b, "4100", { excludedType: "GIR1003" }));
    expect(body.value("GeneralSection/CorporateStructure/ExcludedEntity/Type")).toBe("GIR1003");
    const rows = ce("Hanbit Philippines").all("Ownership").map((x) => [x.value("OwnershipType"), x.n("OwnershipPercentage")]);
    expect(rows).toEqual([["GIR801", 0.675], ["GIR805", 0.225], ["GIR806", 0.1]]);
  });
  it("gives subgroups and stateless entities a calculation of their own", async () => {
    let b = company(company(sample(), "5100", { kind: "FLOWTHROUGH" }), "4200", { kind: "INVESTMENT" });
    b = change(b, "holdings", (c) => c.company === "3100", { ratio: 30 });
    const { section, ce } = await valid(b);
    expect(["X5", "VN", "PH"].map((j) => section(j).value("GLoBETax/ETR/SubGroup/TypeofSubGroup"))).toEqual(["GIR1606", "GIR1603", "GIR1604"]);
    expect(section("PH").value("GLoBETax/ETR/SubGroup/TIN")).toBe("NOTIN");
    expect(texts(ce("Hanbit Vina").all("ID/GlobeStatus"))).toEqual(["GIR301", "GIR309"]);
    expect(ce("Hanbit America").value("ID/ResCountryCode")).toBe("X5");
  });
  it("states the kinds of company the calculation does not look at", async () => {
    const { ce } = await valid(company(company(company(sample(), "3100", { kind: "PE" }), "4200", { kind: "INSURANCE HYBRID" }), "5100", { kind: "SECURITISATION" }));
    expect(["Hanbit Vina", "Hanbit Electronics", "Hanbit Philippines", "Hanbit America"].map((x) => texts(ce(x).all("ID/GlobeStatus")))).toEqual([["GIR301", "GIR305"], ["GIR301", "GIR306"], ["GIR301", "GIR304", "GIR311"], ["GIR301", "GIR312"]]);
  });
});

describe("changes of the structure during the year", () => {
  it("are reported with the owners and the status of the day before", async () => {
    const { ce } = await valid(sample()), asia = ce("Hanbit Asia").one("OwnershipChange");
    expect(asia.value("ChangeDate")).toBe("2025-07-01");
    // Held in full until then, so an Intermediate Parent Entity and not yet a partially-owned one.
    expect(texts(asia.all("PreGlobeStatus"))).toEqual(["GIR701", "GIR717"]);
    expect(asia.all("PreOwnership").map((x) => [x.value("OwnershipType"), x.n("PreOwnershipPercentage")])).toEqual([["GIR801", 1]]);
    expect(ce("Hanbit Asia").all("Ownership").map((x) => x.n("OwnershipPercentage"))).toEqual([0.75, 0.25]);
    expect(ce("Hanbit Philippines").all("OwnershipChange")).toEqual([]);
  });
  it("show a company that joined as no member before, and take the status a person gives", async () => {
    const bought = change(sample(), "holdings", (c) => c.company === "5100", { from: "2025-04-01" }), pre = (x: Node) => x.all("OwnershipChange").map((c) => [c.value("ChangeDate"), texts(c.all("PreGlobeStatus")), texts(c.all("PreOwnership/OwnershipType"))]);
    expect(pre((await valid(bought)).ce("Hanbit America"))).toEqual([["2025-04-01", ["GIR721"], ["GIR806"]]]);
    expect(pre((await valid(company(sample(), "5100", { changed: "2025-09-30", before: "GIR701 GIR710" }))).ce("Hanbit America"))).toEqual([["2025-09-30", ["GIR701", "GIR710"], ["GIR801"]]]);
  });
});

describe("amounts beside the trial balance", () => {
  it("bring the Excess Negative Tax Expense forward, use it and hand on what is left", async () => {
    const plain = file(simple()), b = add(simple(), "entries", { item: "C01", country: "VN", value: 80e6 }), made = await valid(b), o = overall(made, "VN").one("ExcessNegTaxExpense");
    expect(["PriorYearBalance", "UtilizedInRFY", "Remaining"].map((x) => o.n(x))).toEqual([80e6, 50e6, 30e6]);
    expect(made.p.groups.find((g) => g.jurisdiction === "VN")!.gross).toBeGreaterThan(plain.p.groups.find((g) => g.jurisdiction === "VN")!.gross);
    expect(made.next!.balances).toEqual([expect.objectContaining({ item: "C01", jurisdiction: "VN", company: "", amount: 30e6 })]);
    expect(made.next!.movements.filter((x) => x.item === "C01").map((x) => x.amount)).toEqual([-50e6]);
  });
  it("use a GloBE loss asset only with its election", async () => {
    const b = add(simple(), "entries", { item: "C02", country: "VN", value: 60e6 });
    expect(file(b).said).toContain("C02 of VN is left out");
    const made = await valid(elect(b, "4.5", { country: "VN", from: 2024 })), g = made.p.groups.find((x) => x.jurisdiction === "VN")!;
    expect(g.tax).toBeCloseTo(110e6, 0);
    expect(overall(made, "VN").all("AdjustedCoveredTax/Adjustments").map((x) => [x.value("AdjustmentItem"), x.n("Amount")])).toEqual([["GIR2702", 60e6]]);
  });
  it("replace deferred tax where the GloBE carrying value differs", async () => {
    const b = pair([...year([["65", 7]]), ...year([["41", -1000e6], ["91", 50e6], ["92", 15e6, "D00", undefined, undefined, 15]], "3000")]);
    const made = await valid(add(b, "entries", { item: "C06", company: "3000", value: 9e6 }, { item: "C07", company: "3000", value: 4e6 })), x = overall(made, "VN").one("AdjustedCoveredTax/DeferTaxAdjustAmt");
    expect(["DefTaxAmt", "DiffCarryValue", "GLoBEValue", "BefRecastAdjust", "Total"].map((k) => x.n(k))).toEqual([15e6, 9e6, 4e6, 10e6, 10e6]);
    expect(made.p.groups.find((g) => g.jurisdiction === "VN")!.tax).toBeCloseTo(60e6, 0);
  });
  it("add the tax of an earlier year that is calculated again (Article 5.4.1)", async () => {
    const base = file(simple()).p.groups.find((g) => g.jurisdiction === "VN")!.gross;
    const again = { country: "VN", articles: "4.4.4", year: 2020, income0: 1000e6, tax0: 150e6, sbie: 200e6, tax1: 100e6 }, made = await valid(add(simple(), "recalculations", again)), x = overall(made, "VN").one("AdditionalTopUpTax/NONArt4.1.5");
    expect([x.value("Articles"), x.value("Year"), x.n("Previous/TopUpTax"), x.n("Recalculated/ETRRate"), x.n("Recalculated/TopUpTax"), x.n("AdditionalTopUpTax")]).toEqual(["GIR2602", "2020-01-01", 0, 0.1, 40e6, 40e6]);
    expect(made.p.groups.find((g) => g.jurisdiction === "VN")!.gross).toBeCloseTo(base + 40e6, 0);
    // Without income this year somebody has to say who bears it.
    const loss = add(pair([...year([["65", 7]]), ...year([["65", 100e6]], "3000")]), "recalculations", again);
    expect(file(loss).said).toContain("Name the company");
    expect(file(change(loss, "recalculations", () => true, { company: "3000" })).p.topupTax[1]).toBeCloseTo(40e6, 0);
    expect(file(add(simple(), "recalculations", { ...again, year: 2025 })).stops.join()).toContain("must be before 2025");
  });
  it("tax what an Investment Entity has not distributed (Article 7.6)", async () => {
    let b = company(simple(), "3000", { kind: "INVESTMENT" });
    b = add(elect(b, "7.6", { company: "3000", from: 2023 }), "entries", { item: "C05", company: "3000", value: 200e6 }, { item: "M74", company: "1000", partner: "3000", value: 10e6 }, { item: "M76", company: "1000", partner: "3000", value: 100 });
    const made = await valid(b), x = made.section("KR").deep("Art7.6")[0];
    expect(made.p.topupTax[1]).toBeCloseTo(30e6, 0);
    expect([x.value("ElectionYear"), x.n("ActualDeemedDist"), x.n("LocalCreditableTaxGross"), x.n("ShareOfUndistNetGlobeInc"), x.all("InvestmentEntityTIN").length]).toEqual(["2023-01-01", 10e6, 0, 1, 1]);
  });
  it("keeps what an Investment Entity distributes in the income of its owner under Article 7.6", () => {
    const b = add(add(company(simple(), "3000", { kind: "INVESTMENT" }), "accounts", { account: "43", target: "4020" }), "balances", ...year([["43", -300e6, undefined, undefined, "3000"]]));
    const income = (x: Book) => file(x).p.base.get(file(x).d.entities[0].id)!;
    expect([income(b).income, income(b).items.GIR2002]).toEqual([-7, -300e6]);
    const made = elect(b, "7.6", { company: "3000", from: 2023 });
    expect([income(made).income, income(made).items.GIR2002]).toEqual([300e6 - 7, 0]);
  });
  it("shares out the tax of an Investment Entity in full, as others' part has already left it (Commentary to 7.4.5, para. 86)", async () => {
    const b = change(company(simple(), "3000", { kind: "INVESTMENT" }), "holdings", () => true, { ratio: 60 }), made = await valid(b), x = made.section("VN").deep("ParentEntity")[0];
    expect([x.n("InclusionRatio"), x.n("OtherOwnershipAllocation")]).toEqual([1, 0]);
    expect(x.n("TopUpTax")).toBe(overall(made, "VN").n("TopUpTax"));
    const plain = (await valid(change(simple(), "holdings", () => true, { ratio: 60 }))).section("VN").deep("ParentEntity")[0];
    expect([plain.n("InclusionRatio"), plain.n("OtherOwnershipAllocation")]).toEqual([0.6, 400e6]);
  });
  it("creates the income that Additional Current Top-up Tax is shared out by (Article 5.4.3)", async () => {
    const made = await valid(pair([...year([["65", 7]]), ...year([["65", 100e6], ["91", -18e6]], "3000")])), x = made.section("VN").deep("IIR")[0];
    expect([x.n("TopUpTax"), x.n("NetGlobeIncome")]).toEqual([3e6, 20e6]);
  });
  it("counts the taxes of an Investment Entity with the group's share", async () => {
    const b = change(company(simple([["91", 20e6, "T02"]]), "3000", { kind: "INVESTMENT" }), "holdings", () => true, { ratio: 60 }), made = await valid(b), o = overall(made, "VN");
    expect(o.n("AdjustedCoveredTax/Total")).toBe(30e6);
    expect(o.n("AdjustedCoveredTax/AggregrateCurrentTax")).toBe(42e6);
    expect(made.section("VN").deep("CEComputation")[0].n("AdjustedCoveredTax/Total")).toBe(30e6);
  });
  it("name the other company of a cross-border adjustment, and leave out one at home", async () => {
    const b = add(simple(), "entries", { item: "GIR2013", company: "1000", partner: "3000", value: 5e6 }, { item: "GIR2013", company: "3000", partner: "1000", value: -5e6 }), { section } = await valid(b);
    const x = (j: string) => section(j).deep("CrossBorderAdjustments").map((c) => [c.value("Basis"), c.value("ResCountryCode"), c.n("Additions"), c.n("Reductions")]);
    expect([x("KR"), x("VN")]).toEqual([[["GIR1801", "VN", 5e6, 0]], [["GIR1801", "KR", 0, 5e6]]]);
    const home = company(b, "3000", { country: "KR" });
    expect((await valid(home)).section("KR").deep("CrossBorderAdjustments")).toEqual([]);
  });
});

describe("managed items", () => {
  const items: [string, string | number, Record<string, string | number>?][] = [
    ["M11", 1], ["M12", 2], ["M13", 3], ["M14", 4], ["M15", 5], ["M16", 6], ["M17", 7], ["M18", 8], ["M19", 9], ["M20", "yes", { year: 2024 }], ["M21", 21, { year: 2024 }], ["M22", 22, { year: 2024 }], ["M23", 23, { year: 2024 }], ["M24", 24, { year: 2024 }], ["M25", 25, { year: 2024 }], ["M26", 26, { year: 2024 }],
    ["M27", 27, { year: 2024, partner: "US" }], ["M28", 28, { year: 2024, partner: "US" }], ["M27", 29, { year: 2024, partner: "DE" }], ["M31", 31, { year: 2023 }], ["M31", 32, { year: 2024 }], ["M32", 33, { year: 2024 }],
    ["M41", 41, { year: 2024 }], ["M42", 42, { year: 2024 }], ["M43", 43, { year: 2024 }], ["M46", 46, { year: 2024 }], ["M47", 47], ["M48", 48], ["M49", 49], ["M51", "Local GAAP"], ["M52", 16], ["M53", "By company"], ["M54", "no"], ["M56", "VND"], ["M57", "GIR3101", { year: 2024 }], ["M58", "VND"],
  ];
  const ofCompany: [string, string | number, Record<string, string | number>?][] = [["M71", "VAS"], ["M72", "yes"], ["M73", "ii", { year: 2024 }], ["M81", "GIR2101 GIR2102"], ["M82", 500], ["M83", 300], ["M84", "GIR2203"], ["M85", 250], ["M86", 100], ["M87", 5], ["M88", 6], ["M89", 7]];
  const full = () => law(add(simple(), "entries", ...items.map(([item, value, more]) => ({ item, country: "VN", value, ...more })), ...ofCompany.map(([item, value, more]) => ({ item, company: "3000", value, ...more }))), { qdmtt: "yes" }, "VN");

  it("each reach their place, and change no figure of the calculation", async () => {
    const made = await valid(full()), o = overall(made, "VN"), t = o.one("AdjustedCoveredTax"), r = t.one("DeferTaxAdjustAmt/Adjustments/RecaptureDeferred");
    expect(made.said).not.toContain("without a place");
    expect(texts([...r.children.filter((x) => x.text), ...r.all("AggregateDTL/ReportingFiscalYear")[0].children, ...r.all("AggregateDTL/PriorFiscalYear")[0].children])).toEqual([..."123456789"]);
    const [first, second] = t.all("DeferTaxAdjustAmt/Transition");
    expect([first.value("Year"), first.n("DeferredTaxLiabilityStart"), first.n("DeferredTaxLiabilityRecast"), first.n("DeferredTaxAssets/DeferredTaxAssetExcluded"), first.value("Disposal/ResCountryCode"), first.n("Disposal/CarryingValue"), second.value("Disposal/ResCountryCode"), second.n("Disposal/NetDTADTL")]).toEqual(["2024-01-01", 21, 22, 26, "US", 28, "DE", 29]);
    expect([t.n("PostFilingAdjust/DeferTaxAsset/Total"), t.all("PostFilingAdjust/DeferTaxAsset/AmountAttributed").length, t.n("PostFilingAdjust/CoveredTaxRefund/Total")]).toEqual([63, 2, 33]);
    const e = t.one("DeemedDistTax/Election");
    expect([e.n("Recapture/StartAmount"), e.n("Recapture/TotalDDT"), e.n("Recapture/EndAmount"), e.n("Reduction"), e.n("IncrementalTopUpTax"), e.n("Ratio")]).toEqual([41, 85, 46, 47, 48, 0.49]);
    const q = o.one("QDMTT");
    expect([q.value("FAS"), q.n("MinRate"), q.value("BasisforBlending"), q.value("SBIEAvailable"), q.value("DeMinAvailable"), q.value("Currency"), q.value("CurrencyElection/Currency")]).toEqual(["Local GAAP", 0.16, "By company", "false", "true", "VND", "GIR3101"]);
    expect(made.section("VN").value("LocalCurrency")).toBe("VND");
    const c = made.section("VN").deep("CEComputation")[0], s = o.one("NetGlobeIncome/IntShippingIncome");
    expect([c.value("OtherFAS"), c.value("Elections/Art3.2.1"), c.value("Elections/Art6.3.4/Inclusion/Art6.3.4.c.ii"), c.n("NetGlobeIncome/IntShippingIncome/InternationalShipIncome/Total")]).toEqual(["VAS", "true", "true", 200]);
    // Ancillary income of 150 counts up to half of 200 (Article 3.3.4).
    expect(["Total", "TotalIntShipIncome", "FiftyPercentCap", "TotalQualifiedAncIncome", "ExcessOfCap"].map((k) => s.n(k))).toEqual([300, 200, 100, 150, 50]);
    const plain = file(law(simple(), { qdmtt: "yes" }, "VN"));
    expect(made.p.groups).toEqual(plain.p.groups);
    expect(made.p.payable).toEqual(plain.p.payable);
  });
  it("are listed where they have no place, and refused where they make no sense", () => {
    expect(file(elect(set(full(), {}), "tcsh", { country: "VN" })).p.tests.length).toBe(2);
    expect(file(add(simple(), "entries", { item: "M01", country: "VN", value: 5 })).said).toMatch(/without a place.*M01 \(VN\)/);
    const stops = (o: Record<string, string | number>) => file(add(simple(), "entries", o)).stops.join();
    expect([stops({ item: "M99", country: "VN", value: 1 }), stops({ item: "M21", country: "VN", value: 1 }), stops({ item: "M13", value: 1 }), stops({ item: "M13", country: "VN", value: "many" }), stops({ item: "M82", company: "3000", value: 1 }), stops({ item: "C01", country: "VN", value: -1 })])
      .toEqual(["Unknown item", "needs a year", "jurisdiction, which is missing", "must be a number", "needs its category", "cannot be negative"].map((x) => expect.stringContaining(x)));
  });
});

describe("the message", () => {
  it("takes its header from the user, with the filer as default", async () => {
    const { root } = await valid(set(sample(), { filer: "4100", role: "GIR402", accounting_standard: "SFRS(I)", transmitting_country: null, receiving_country: null }));
    expect([root.value("MessageSpec/TransmittingCountry"), root.value("MessageSpec/ReceivingCountry"), root.value("GLOBEBody/FilingInfo/FilingCE/Role")]).toEqual(["SG", "SG", "GIR402"]);
    const own = { transmitting_country: "KR", receiving_country: "VN", sending_entity: "KR-NTS", warning: "Draft", contact: "Tax team", message_ref_id: "KR2025VNabc", doc_ref_prefix: "KR2025abc", timestamp: "2026-06-30T09:00:00", doc_type_indic: "OECD1", article_10_3_5: "KR", unreported_change: "yes" };
    const made = await valid(set(sample(), own)), m = made.root.one("MessageSpec");
    expect(["TransmittingCountry", "ReceivingCountry", "SendingEntityIN", "Warning", "Contact", "MessageRefId", "Timestamp"].map((k) => m.value(k))).toEqual(["KR", "VN", "KR-NTS", "Draft", "Tax team", "KR2025VNabc", "2026-06-30T09:00:00"]);
    expect([...new Set(texts(made.root.deep("DocTypeIndic")))]).toEqual(["OECD1"]);
    expect(texts(made.root.deep("DocRefId"))[1]).toBe("KR2025abc-2");
    expect([made.body.value("GeneralSection/CorporateStructure/UPE/OtherUPE/Art10.3.5"), made.body.value("GeneralSection/CorporateStructure/UnreportChangeCorpStr")]).toEqual(["KR", "true"]);
    expect(made.said).toContain("from KR to VN");
  });
  it("refuses combinations the guide does not allow", () => {
    const say = (o: Record<string, string>, ...rows: Record<string, string>[]) => file(add(set(sample(), o), "corrections", ...rows)).stops.join("\n"), old = { section: "FilingInfo", original: "KR2025x-1", type: "OECD10" };
    expect(say({ doc_type_indic: "OECD2" })).toContain("only for a message with corrections");
    expect(say({ message_ref_id: "SG2025KR1" })).toContain("must start with KR2025KR");
    expect(say({ doc_ref_prefix: "KR2024-" })).toContain("must start with KR2025");
    expect(say({ timestamp: "yesterday" })).toContain("time stamp");
    expect(say({}, { section: "Summary", country: "PH", original: "a" })).toContain("either new records or corrections");
    const fix = { message_type_indic: "GIR102", doc_type_indic: "OECD12" };
    expect(say({ message_type_indic: "GIR102" })).toMatch(/OECD2, OECD3/);
    expect(say(fix, { section: "Summary", country: "PH", original: "a" })).toContain("needs a row for FilingInfo");
    expect(say(fix, old, { section: "Summary", country: "PH", original: "a", type: "OECD2" })).toContain("test records and live records");
    expect(say(fix, old, { section: "Summary", country: "PH", original: "a", type: "OECD10" })).toContain("only FilingInfo can be resent");
    expect(say(fix, old, { section: "Summary", country: "PH", original: "KR2025x-1" })).toContain("is there twice");
    expect(say(fix, old, { section: "Summary", country: "FR", original: "a" })).toContain("no Summary of FR");
    expect(say(fix, { ...old, type: "OECD13" }, { section: "Summary", country: "PH", original: "a" })).toContain("together with every other record");
    expect(file(set(sample(), { filer: "4100" })).stops.join()).toContain("role is needed");
    expect(file(set(sample(), { filer: "9" })).stops.join()).toContain("not in the sheet Control");
    expect(file(set(sample(), { accounting_standard: null, eur_rate: null })).stops.join()).toMatch(/accounting standard[\s\S]*euro rate/);
    expect(file(set(sample(), { in_scope: "no" })).xml).toBeNull();
  });
  it("corrects and deletes the records named, with the references they had", async () => {
    const first = file(sample()).gir!.records, was = (section: string, jurisdiction?: string) => first.find((x) => x.section === section && (!jurisdiction || x.jurisdiction === jurisdiction))!.docRefId;
    const b = add(set(sample(), { message_type_indic: "GIR102", doc_type_indic: "OECD12", doc_ref_prefix: "KR2025second" }), "corrections", { section: "FilingInfo", type: "OECD10", original: was("FilingInfo") },
      { section: "JurisdictionSection", country: "PH", original: was("JurisdictionSection", "PH") }, { section: "Summary", country: "US", type: "OECD13", original: was("Summary", "US") }, { section: "Summary", company: "1900", original: "KR2025jv" });
    // Version 1.0 only: version 2.0 has a single Summary.
    const { body, gir } = await valid(b, false);
    expect(body.children.map((x) => x.name)).toEqual(["FilingInfo", "Summary", "Summary", "JurisdictionSection"]);
    expect(gir!.records.map((x) => [x.section, x.jurisdiction, x.type, x.docRefId, x.corrDocRefId])).toEqual([["FilingInfo", null, "OECD10", was("FilingInfo"), null], ["Summary", "KR", "OECD12", "KR2025second-2", "KR2025jv"],
      ["Summary", "US", "OECD13", "KR2025second-3", was("Summary", "US")], ["JurisdictionSection", "PH", "OECD12", "KR2025second-4", was("JurisdictionSection", "PH")]]);
    expect(texts(body.deep("CorrDocRefId"))).toEqual(["KR2025jv", was("Summary", "US"), was("JurisdictionSection", "PH")]);
  });
  it("can say that there is nothing to report", async () => {
    expect((await valid(set(sample(), { message_type_indic: "GIR103" }))).body.children.map((x) => x.name)).toEqual(["FilingInfo"]);
  });
  it("escapes names, and says NOTIN where a number is missing", async () => {
    const { xml, said, section } = await valid(company(sample(), "4200", { name: 'A & B <"PHIL">', tin: " " }));
    expect(xml).toContain("A &amp; B &lt;&quot;PHIL&quot;&gt;");
    expect(section("PH").value("LowTaxJurisdiction/LTCE/TIN")).toBe("NOTIN");
    expect(said).toContain("NOTIN");
  });
});

describe("version 2.0", () => {
  const v2 = (b: Book) => set(b, { schema_version: "2.0" });
  const made = async (b: Book) => {
    const r = file(v2(b));
    expect(r.stops).toEqual([]);
    expect(await schemaErrors(r.xml!)).toEqual([]);
    const root = parse(r.xml!), body = root.one("GLOBEBody");
    return { ...r, root, body, sections: (j: string) => body.all("JurisdictionSection").filter((x) => x.value("Jurisdiction/JurisdictionName") === j), ce: (name: string) => body.all("GeneralSection/CorporateStructure/CE").find((x) => x.value("ID/Name") === name)! };
  };
  it("is chosen in the settings, also as Excel writes a number, and 1.0 stays the default", () => {
    expect(file(sample()).xml).toContain('version="1.0"');
    expect(file(set(sample(), { schema_version: 2 })).xml).toContain('version="2.0"');
    expect(file(set(sample(), { schema_version: "3.0" })).review.faults.map((x) => x.text).join()).toContain("3.0 does not fit");
  });
  it("has one Summary, and a section for every unit with a company at its top", async () => {
    const { body, sections, d, p } = await made(sample());
    expect(body.all("Summary")).toHaveLength(1);
    expect(body.all("Summary/SummaryInformation")).toHaveLength(p.groups.length + p.tests.filter((t) => t.tcsh.applied || t.deMinimis.applied).length);
    expect(sections("KR").map((x) => texts(x.all("Jurisdiction/Subgroup/TypeofSubGroup")))).toEqual(expect.arrayContaining([["GIR1601"], ["GIR1605"]]));
    expect(sections("KR").find((x) => x.value("Jurisdiction/Subgroup/TypeofSubGroup") === "GIR1601")!.value("Jurisdiction/Subgroup/TIN")).toBe(d.entities.find((e) => e.isUpe)!.tin);
    expect(texts(body.all("GeneralSection/CorporateStructure/UPE/ID/Name"))).toEqual([d.entities.find((e) => e.isUpe)!.name]);
  });
  it("writes election years as the last day, a high rate as it is, and annual elections not made", async () => {
    const { sections } = await made(elect(elect(sample(), "3.2.2", { country: "KR" }), "5.3.1", { country: "PH" })), of = (j: string) => sections(j)[0].one("GLoBETax/ETR/Election");
    expect([...new Set(sections("KR").flatMap((x) => texts(x.all("GLoBETax/ETR/Election/Art3.2.2/ElectionYear"))))]).toEqual(["2025-12-31"]);
    expect([of("PH").value("Art5.3.1"), of("PH").value("Art3.2.6")]).toEqual(["true", "false"]);
    // Tax of 1200 on income of 1000: version 1.0 stops at 1.
    const high = await made(pair([...year([["65", 7]]), ...year([["41", -1000e6], ["91", 1200e6]], "3000")])), rate = high.sections("VN")[0].value("GLoBETax/ETR/ETRStatus/ETRComputation/OverallComputation/ETRRate");
    expect(Number(rate)).toBeCloseTo(high.p.groups.find((g) => g.jurisdiction === "VN")!.etr!, 5);
    expect(Number(rate)).toBeGreaterThan(1);
  });
  it("puts what only it asks for in its place", async () => {
    const b = add(set(sample(), { structure_unchanged: "yes" }), "entries", { item: "M60", country: "VN", value: "yes" }, { item: "M20", country: "VN", year: 2025, value: "yes" }, { item: "M35", country: "VN", year: 2025, value: 70 },
      { item: "M73", company: "4100", year: 2024, value: "ii" }, { item: "M77", company: "4100", year: 2024, value: 2025 });
    const { body, sections, said } = await made(b), vn = body.all("Summary/SummaryInformation").find((x) => x.value("Jurisdiction/JurisdictionName") === "VN")!;
    expect(body.value("GeneralSection/CorporateStructure/NoPreviousRFYChanges")).toBe("true");
    expect([vn.value("QDMTTNeutralisation"), vn.value("BenefitsAmount")]).toEqual(["true", "GIR3202"]);
    expect(sections("VN")[0].deep("Post2021BenefitsDTA").map((x) => x.text)).toEqual(["70"]);
    expect(sections("SG")[0].deep("Art6.3.4").map((x) => [x.value("FYTriggerEvent"), x.value("ElectionYear")])).toEqual([["2024-12-31", "2025-12-31"]]);
    expect(said).not.toContain("without a place");
    // Version 1.0 leaves them out and says so.
    expect(file(b).said).toContain("Only version 2.0 of the return holds M60, M35, M77");
  });
  it("reports the Side-by-Side Safe Harbour: no Summary, and sections only for a QDMTT", async () => {
    const later = (x: Book) => set((["rates", "balances", "check"] as const).reduce((y, k) => change(y, k, () => true, { year: 2026 }), x), { year: 2026, structure_unchanged: "no" }), us = company(later(sample()), "1000", { country: "US" }), b = elect(us, "sbs", { from: 2026 });
    expect(file(b).stops.join()).toContain("only in version 2.0");
    const { body, d, ce, gir } = await made(b), withQdmtt = d.rules.filter((r) => r.qdmtt).map((r) => r.jurisdiction);
    const upe = body.one("GeneralSection/CorporateStructure/UPE/ID");
    expect([upe.value("SbSElection"), texts(upe.all("Rules"))]).toEqual(["true", expect.arrayContaining(["GIR206"])]);
    expect(body.all("Summary")).toEqual([]);
    expect(body.all("JurisdictionSection").length).toBeGreaterThan(0);
    for (const x of body.all("JurisdictionSection")) expect(withQdmtt).toContain(x.value("Jurisdiction/JurisdictionName"));
    expect([...body.deep("QIIR"), ...body.deep("QUTPR"), ...body.deep("LowTaxJurisdiction"), ...body.all("UTPRAttribution")]).toEqual([]);
    expect(texts(ce("Hanbit Philippines").all("ID/GlobeStatus"))).toEqual(["GIR319"]);
    expect(gir!.units.every((u) => u.topup === 0)).toBe(true);
    // Without the election the return says that it was not made.
    expect((await made(us)).body.value("GeneralSection/CorporateStructure/UPE/ID/SbSElection")).toBe("false");
  });
  it("resends FilingInfo with a correction and never corrects it", async () => {
    const first = file(v2(sample())).gir!.records, was = (section: string, j?: string) => first.find((x) => x.section === section && (!j || x.jurisdiction === j))!.docRefId;
    const fix = (type: string) => add(set(sample(), { message_type_indic: "GIR102", doc_type_indic: "OECD2", doc_ref_prefix: "KR2025second" }), "corrections", { section: "FilingInfo", type, original: was("FilingInfo") },
      { section: "Summary", original: was("Summary") }, { section: "JurisdictionSection", company: "1900", original: "KR2025jv" });
    const { gir } = await made(fix("OECD0"));
    expect(gir!.records.map((x) => [x.section, x.type, x.corrDocRefId])).toEqual([["FilingInfo", "OECD0", null], ["Summary", "OECD2", was("Summary")], ["JurisdictionSection", "OECD2", "KR2025jv"]]);
    expect(file(v2(fix("OECD2"))).stops.join()).toContain("FilingInfo cannot be corrected");
  });
});

it("finds what breaks the schema", async () => {
  const { xml } = file(sample());
  expect(await schemaErrors(xml!.replace("GIR401", "GIR499"))).not.toEqual([]);
  expect(await schemaErrors(xml!.replace(/<globe:TIN [^>]*>SAMPLE-ELEC<\/globe:TIN>/, ""))).not.toEqual([]);
  expect(await schemaErrors("<a")).not.toEqual([]);
});

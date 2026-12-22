import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Database, migrate, openPglite } from "../src/db/client.ts";
import { elect, saveJurisdictionInputs } from "../src/db/decisions.ts";
import { loadFiling, saveFiling, saveIdentities, structureChanged } from "../src/db/filing.ts";
import { recordEvent, voidEvent } from "../src/db/ledger.ts";
import { loadWithCarry, pillar2 } from "../src/db/queries.ts";
import { seed } from "../src/db/seed.ts";
import { closeYear, openNextYear } from "../src/db/years.ts";
import { informationReturn } from "../src/lib/gir/build.ts";
import { schemaErrors } from "../src/lib/gir/validate.ts";

const Y = 2025;
let db: Database;
beforeEach(async () => { db = await openPglite(); await migrate(db); await seed(db); }, 60_000);
afterEach(() => db.close());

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
const file = async (year = Y, now = new Date("2026-12-22T01:02:03.004Z")) => {
  const d = await loadWithCarry(db, year), p = pillar2(d);
  return { d, p, ...informationReturn(d, p, await loadFiling(db, year), { now, changed: await structureChanged(db, year) }) };
};
/** The return, checked against the schema and against itself: every total is the sum of what is reported below it. */
async function valid(year = Y) {
  const made = await file(year);
  expect(made.problems.filter((x) => x.stops)).toEqual([]);
  expect(await schemaErrors(made.xml!)).toEqual([]);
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
        near(c.n("AdjustedIncomeTax/Total") + c.sum("AdjustedCoveredTax/Adjustments/Amount"), c.n("AdjustedCoveredTax/Total"), `${where} covered tax`);
      }
      if (!wholly) continue;
      near(o.n("AdjustedFANIL") + o.sum("NetGlobeIncome/Adjustments/Amount"), o.n("NetGlobeIncome/Total"), `${where} income`);
      near(companies.reduce((s, c) => s + c.n("NetGlobeIncome/Total"), 0), o.n("NetGlobeIncome/Total"), `${where} income of the companies`);
      near(o.n("AdjustedCoveredTax/AggregrateCurrentTax") + o.sum("AdjustedCoveredTax/Adjustments/Amount"), o.n("AdjustedCoveredTax/Total"), `${where} numerator`);
      for (const x of o.all("AdjustedCoveredTax/DeferTaxAdjustAmt")) {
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
const id = async (code: string) => (await db.query<{ id: number }>("select id from entities where code = $1", [code]))[0].id;
const make = (election: string, jurisdiction: string | null, entityId: number | null = null, electionYear = Y) => elect(db, { election, jurisdiction, entityId, electionYear }, Y);
const laws = (sql: string) => db.query(`update jurisdiction_rules set ${sql}`);

describe("the return of the sample group", () => {
  it("is valid and carries the calculation over unchanged", async () => {
    const { p, body, section, root, ce, reference } = await valid();
    for (const g of p.groups) {
      const j = g.key.split("|")[0], jv = g.key.includes("|JV|");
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
    expect(reference).toMatch(/^KR2025/);
    expect(texts(ce("한빛에너지").all("ID/GlobeStatus"))).toEqual(["GIR313"]);
    expect(texts(ce("한빛에너지").all("Ownership/OwnershipType"))).toEqual(["GIR801", "GIR806"]);
    // 한빛아시아 is partly owned and pays before 한빛홀딩스, which takes the place of 한빛전자.
    expect(ce("한빛아시아").value("QIIR/POPE-IPE")).toBe("GIR901");
    expect(ce("한빛아시아").all("QIIR/Exception")).toEqual([]);
    expect(ce("한빛전자").value("QIIR/Exception/TIN")).toBe("SAMPLE-HQ");
    expect(texts(body.all("GeneralSection/RecJurCode"))).toEqual(["KR", "SG", "VN"]);
  });
  it("sends the section of a jurisdiction to those that may tax it and to the UPE", async () => {
    await laws("qiir = false, iir = false where jurisdiction = 'VN'");
    const { body, section } = await valid();
    // VN has only a QDMTT now: the structure of the group, but not the summary.
    expect(texts(body.all("GeneralSection/RecJurCode"))).toEqual(["KR", "SG", "VN"]);
    expect(texts(body.all("Summary")[0].all("RecJurCode"))).toEqual(["KR", "SG"]);
    expect(texts(section("PH").all("RecJurCode"))).toEqual(["KR", "SG"]);
    expect(texts(section("VN").all("RecJurCode"))).toEqual(["KR", "VN"]);
    expect(texts(section("US").all("RecJurCode"))).toEqual(["KR"]);
  });
  it("reports elections with their years, revoked ones included", async () => {
    await make("3.2.2", "KR"); await make("5.3.1", "PH"); await make("3.2.1b", null, await id("HQ"), 2024);
    await db.query("insert into p2_election_records (election, jurisdiction, election_year, revocation_year) values ('3.2.5', 'SG', 2023, 2024), ('3.2.8', 'SG', 2023, 2026)");
    const { section } = await valid();
    const of = (j: string) => section(j).all("GLoBETax/ETR")[0].one("Election");
    expect([of("KR").value("Art3.2.2/Status"), of("KR").value("Art3.2.2/ElectionYear")]).toEqual(["true", "2025-01-01"]);
    expect([of("SG").value("Art3.2.5/Status"), of("SG").value("Art3.2.5/RevocationYear")]).toEqual(["false", "2024-01-01"]);
    expect(of("SG").value("Art3.2.8/Status")).toBe("true");
    expect(of("SG").all("Art3.2.8/RevocationYear")).toEqual([]);
    expect(of("PH").value("Art5.3.1")).toBe("true");
    expect(section("PH").deep("SubstanceExclusion")).toEqual([]);
    expect(section("KR").deep("Art3.2.1b")[0].value("ElectionYear")).toBe("2024-01-01");
  });
  it("puts a safe harbour in the place of the computation", async () => {
    await make("tcsh", "US"); await make("5.5.1", "PH"); await make("utprsh", null);
    const small = { onceOut: false, cbcrRevenue: null, cbcrProfit: null, cbcrTax: null, revenue1: 0, income1: 0, revenue2: 0, income2: 0 };
    await db.query("update p2_year_inputs set eur_rate = 100");
    await saveJurisdictionInputs(db, Y, { ...small, jurisdiction: "PH" });
    // Passes only where the euro is worth enough.
    expect((await file()).p.tests.find((u) => u.jurisdiction === "PH")!.deMinimis.applied).toBe(false);
    await db.query("update p2_year_inputs set eur_rate = 10000");
    const without = await file();
    expect(without.xml).toBeNull();
    expect(without.problems.filter((x) => x.stops).map((x) => x.text)).toEqual([expect.stringContaining("2024년 회계상 순이익"), expect.stringContaining("2023년 회계상 순이익")]);
    await saveJurisdictionInputs(db, Y, { ...small, jurisdiction: "PH", fanil1: 3_000, fanil2: 0 });
    const { section, body, d, p } = await valid();
    const ph = section("PH").one("GLoBETax/ETR/ETRStatus"), us = section("US").one("GLoBETax/ETR/ETRStatus");
    expect(ph.all("ETRComputation")).toEqual([]);
    expect(texts(ph.all("ETRException/Deminimis-SimplifiedNMCECalc/FinancialData/Year"))).toEqual(["2025-01-01", "2024-01-01", "2023-01-01"]);
    const own = p.base.get(d.entities.find((e) => e.code === "PHIL")!.id)!.fanil;
    expect(ph.n("ETRException/Deminimis-SimplifiedNMCECalc/Average/FANIL")).toBe(Math.round((own + 3_000) / 3));
    expect(us.all("ETRComputation")).toEqual([]);
    expect(us.all("ETRException/TransitionalCbCRSafeHarbour/IncomeTax").length).toBe(1);
    expect(section("PH").all("LowTaxJurisdiction")).toEqual([]);
    expect(texts(body.all("Summary").find((s) => s.value("Jurisdiction/JurisdictionName") === "PH")!.all("SafeHarbour"))).toEqual(["GIR1201"]);
    expect(section("KR").all("GLoBETax/ETR/ETRStatus/ETRException/UTPRSafeHarbour/CITRate")[0].text).toBe("0.24");
  });
  it("attributes what no parent collects under the UTPR", async () => {
    await laws("iir = false, qiir = false"); await laws("qutpr = true where jurisdiction in ('KR', 'US')");
    const { body, section, p, ce } = await valid();
    expect(section("PH").n("LowTaxJurisdiction/UTPR/UTPRCalculation/TotalUTPRTopUpTax")).toBe(Math.round(p.utpr.total));
    expect(section("PH").all("LowTaxJurisdiction/LTCE/IIR/ParentEntity")).toEqual([]);
    const rows = body.one("UTPRAttribution").all("Attribution");
    expect(rows.map((r) => r.value("ResCountryCode")).sort()).toEqual(["KR", "US"]);
    expect(rows.reduce((s, r) => s + r.n("UTPRPercentage"), 0)).toBeCloseTo(1, 3);
    expect(Math.abs(rows.reduce((s, r) => s + r.n("UTPRTopUpTaxAttributed"), 0) - p.utpr.total)).toBeLessThan(2);
    expect(texts(section("PH").all("JurWithTaxingRights/JurisdictionName"))).toEqual(["KR", "US"]);
    expect([ce("한빛필리핀").value("QUTPR/AggOwnership"), ce("한빛필리핀").value("QUTPR/UPEOwnership")]).toEqual(["0", "false"]);
    // Article 9.3 takes it away again.
    await saveFiling(db, Y, { ...(await loadFiling(db, Y)), phaseStart: "2025-01-01" });
    const phase = await valid();
    expect(phase.body.all("UTPRAttribution")).toEqual([]);
    expect(phase.section("PH").value("GLoBETax/InitialIntActivity/StartDate")).toBe("2025-01-01");
    expect(phase.ce("한빛필리핀").one("QUTPR").children.map((x) => [x.name, x.text])).toEqual([["Art9.3", "true"]]);
  });
  it("shows losses, the loss election and additional tax", async () => {
    const usa = await id("USA");
    await recordEvent(db, { type: "current_tax", entityId: usa, date: "2025-12-31", description: "큰 비용", values: { amount: 1, nature: "income" } });
    await recordEvent(db, { type: "purchase", entityId: usa, date: "2025-12-31", description: "큰 비용", values: { amount: 50e6, settlement: "cash", nature: "service" } });
    await recordEvent(db, { type: "deferred_tax", entityId: usa, date: "2025-12-31", description: "결손금", values: { amount: -20e6, rate: 21, origin: "" } });
    const plain = await valid();
    const us = plain.section("US").one("GLoBETax/ETR/ETRStatus/ETRComputation/OverallComputation"), g = plain.p.groups.find((x) => x.jurisdiction === "US")!;
    expect(g.actt415).toBeGreaterThan(0);
    expect(us.n("AdditionalTopUpTax/Art4.1.5/AdditionalTopUpTax")).toBe(Math.round(g.actt415));
    expect(us.n("AdjustedCoveredTax/DeferTaxAdjustAmt/Recast/Higher")).toBeGreaterThan(0);
    expect(us.value("ETRRate")).toBe("0");
    await make("4.1.5", "US");
    const carried = (await valid()).section("US").one("GLoBETax/ETR/ETRStatus/ETRComputation/OverallComputation");
    expect(carried.all("AdditionalTopUpTax")).toEqual([]);
    expect(carried.n("ExcessNegTaxExpense/GeneratedInRFY")).toBe(Math.round(g.actt415));
    await make("4.5", "US");
    const chosen = (await valid()).section("US");
    expect(chosen.deep("DeferTaxAdjustAmt").map((x) => x.value("Total"))).toEqual(["0"]);
    expect(chosen.deep("Art4.5")[0].value("Status")).toBe("true");
  });
});

describe("structures the sample does not have", () => {
  it("names Excluded Entities apart and looks through them", async () => {
    // 한빛아시아 as an Excluded Entity: 한빛필리핀 is held through it.
    await db.query("update entities set is_excluded = true where code = 'ASIA'");
    const missing = await file();
    expect(missing.problems.find((x) => x.stops)!.text).toContain("제외기업의 종류");
    await saveIdentities(db, [{ entityId: await id("ASIA"), tin: null, tinType: "GIR3001", excludedType: "GIR1003" }]);
    const { body, ce } = await valid();
    expect(body.value("GeneralSection/CorporateStructure/ExcludedEntity/Type")).toBe("GIR1003");
    const rows = ce("한빛필리핀").all("Ownership").map((x) => [x.value("OwnershipType"), x.n("OwnershipPercentage")]);
    expect(rows).toEqual([["GIR801", 0.675], ["GIR805", 0.225], ["GIR806", 0.1]]);
  });
  it("gives subgroups and stateless entities a calculation of their own", async () => {
    await db.query("update entities set is_flow_through = true where code = 'USA'");
    await db.query("update entities set is_investment = true where code = 'PHIL'");
    await db.query("update holdings set ratio = 0.3 where investee_id = $1", [await id("VINA")]);
    const { section, ce } = await valid();
    expect(section("X5").value("GLoBETax/ETR/SubGroup/TypeofSubGroup")).toBe("GIR1606");
    expect(section("VN").value("GLoBETax/ETR/SubGroup/TypeofSubGroup")).toBe("GIR1603");
    expect(section("PH").value("GLoBETax/ETR/SubGroup/TypeofSubGroup")).toBe("GIR1604");
    expect(section("PH").value("GLoBETax/ETR/SubGroup/TIN")).toBe("NOTIN");
    expect(texts(ce("한빛비나").all("ID/GlobeStatus"))).toEqual(["GIR301", "GIR309"]);
    expect(ce("한빛아메리카").value("ID/ResCountryCode")).toBe("X5");
  });
});

describe("what is typed in", () => {
  it("escapes names, and says NOTIN where a number is missing", async () => {
    await db.query("update entities set name = 'A & B <\"PHIL\">' where code = 'PHIL'");
    await saveIdentities(db, [{ entityId: await id("PHIL"), tin: " ", tinType: "GIR3002", excludedType: null }]);
    const { xml, problems, section } = await valid();
    expect(xml).toContain("A &amp; B &lt;&quot;PHIL&quot;&gt;");
    expect(section("PH").value("LowTaxJurisdiction/LTCE/TIN")).toBe("NOTIN");
    expect(problems.map((x) => x.text).join()).toContain("NOTIN");
  });
  it("stops where the return would be wrong", async () => {
    const f = await loadFiling(db, Y), asia = await id("ASIA");
    await expect(saveFiling(db, Y, { ...f, filerId: asia })).rejects.toThrow("자격");
    await expect(saveFiling(db, Y, { ...f, role: "GIR402" })).rejects.toThrow("최종모기업");
    await expect(saveFiling(db, Y, { ...f, phaseStart: "2026-02-01" })).rejects.toThrow("늦을 수 없습니다");
    await saveFiling(db, Y, { ...f, filerId: asia, role: "GIR402", accountingStandard: "SFRS(I)" });
    const { root } = await valid();
    expect([root.value("MessageSpec/TransmittingCountry"), root.value("GLOBEBody/FilingInfo/FilingCE/Role")]).toEqual(["SG", "GIR402"]);
    await saveFiling(db, Y, { ...f, accountingStandard: " " });
    await db.query("update p2_year_inputs set eur_rate = null, in_scope = true");
    expect((await file()).problems.filter((x) => x.stops).map((x) => x.text).join()).toMatch(/회계기준.*유로 환율/);
    await db.query("update p2_year_inputs set in_scope = false");
    expect((await file()).xml).toBeNull();
  });
  it("starts the next year from this one, and notices a change of interests", async () => {
    for (const e of await db.query<{ id: number }>("select id from business_events where status = 'needs_judgement'")) await voidEvent(db, e.id);
    await openNextYear(db); await closeYear(db, Y);
    await db.query("insert into fx_rates (fiscal_year, currency, average, closing) select fiscal_year + 1, currency, closing, closing from fx_rates where fiscal_year = $1", [Y]);
    const next = await valid(Y + 1);
    expect(next.body.value("FilingInfo/Period/Start")).toBe("2026-01-01");
    expect(next.body.value("FilingInfo/AccountingInfo/FAS")).toBe("K-IFRS");
    expect(next.body.value("GeneralSection/CorporateStructure/UnreportChangeCorpStr")).toBe("false");
    await db.query("update holdings set ratio = 0.8 where fiscal_year = $1 and investee_id = $2", [Y + 1, await id("ASIA")]);
    expect((await valid(Y + 1)).problems.map((x) => x.text).join()).toContain("OwnershipChange");
  });
});

it("finds what breaks the schema", async () => {
  const { xml } = await file();
  expect(await schemaErrors(xml!.replace("GIR401", "GIR499"))).not.toEqual([]);
  expect(await schemaErrors(xml!.replace(/<globe:TIN [^>]*>SAMPLE-ELEC<\/globe:TIN>/, ""))).not.toEqual([]);
  expect(await schemaErrors("<a")).not.toEqual([]);
});

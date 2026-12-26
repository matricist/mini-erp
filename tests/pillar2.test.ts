import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyse, type JurisdictionLaw } from "../src/lib/pillar2/structure.ts";
import { sbieRates, topUp, utpr } from "../src/lib/pillar2/topup.ts";

const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

function near(got: number[] | number[][], want: number[] | number[][], label: string, eps = 1e-7) {
  const a = got.flat(), b = want.flat();
  expect(a.length, label).toBe(b.length);
  a.forEach((x, i) => {
    if (Math.abs(x - b[i]) > eps) throw new Error(`${label}[${i}]: ${x}, reference ${b[i]}`);
  });
}
const num = (v: boolean[]) => v.map(Number);

describe("Taxing Rights Model", () => {
  const groups = load("groups.json");

  it(`agrees with verify.py on ${groups.length} groups`, () => {
    groups.forEach((g: any, k: number) => {
      const law: Record<string, JurisdictionLaw> = {};
      g.iir.forEach((_: number, m: number) => {
        law[`J${m}`] = { iir: !!g.iir[m], qiir: !!g.qiir[m], domesticIir: !!g.dom[m], selfIir: !!g.self[m] };
      });
      const s = analyse({
        entities: g.X0.map((_: unknown, i: number) => ({
          id: `E${i}`, jurisdiction: `J${g.jur[i]}`, upe: !!g.upe[i], excluded: !!g.ee[i], investment: !!g.ie[i],
          equityMethod: !!g.eqt[i], peD: !!g.stateless[i], // the fixture gives the final location
        })),
        X0: g.X0, C0: g.C0, law,
      });
      const o = g.out, at = `group ${k} `;
      near(s.Y, o.Y, at + "Y");
      for (const key of ["pope", "ipe", "jv", "jvsub", "mocec"] as const) near(num(s[key]), o[key], at + key);
      near(s.Payable.map(num), o.Payable, at + "Payable");
      near(s.alpha, o.alpha, at + "alpha");
      near(s.Net, o.Net, at + "Net");
      near(s.Charged, o.Charged, at + "Charged");
      near(s.utprRatio, o.ratio, at + "utpr-ratio");
    });
  });

  it("reads the interest in the profits for POPEs and shares, and all rights for Minority-Owned companies", () => {
    // P holds 50% of A with 90% of its profits; A holds 60% of B with 50% of its profits; B holds all of C.
    const entities = ["P", "A", "B", "C"].map((id, i) => ({ id, jurisdiction: `J${i}`, upe: i === 0 })), law = { J0: { iir: true, qiir: true } };
    const chain = (a: number, b: number, c: number) => [[0, a, 0, 0], [0, 0, b, 0], [0, 0, 0, c], [0, 0, 0, 0]];
    const s = analyse({ entities, X0: chain(0.5, 0.6, 1), X0profit: chain(0.9, 0.5, 1), C0: chain(1, 1, 1), law });
    expect([s.mocec, s.mope, s.pope, s.ipe]).toEqual([[false, false, true, true], [false, false, true, false], [false, false, true, false], [false, true, false, false]]);
    near(s.Net[0], [0, 0.9, 0.45, 0.45], "IIR of the UPE");
    expect(() => analyse({ entities, X0: chain(0.5, 0.6, 1), X0profit: chain(1.1, 0.5, 1), C0: chain(1, 1, 1), law })).toThrow("more than 100%");
  });

  it("agrees with Example.md and check.py: 25 Entities with amounts", () => {
    const e = load("example.json");
    const law: Record<string, JurisdictionLaw> = {};
    for (const [j, text] of Object.entries<string>(e.impl)) {
      const has = (k: string) => text.split(" ").includes(k);
      law[j] = { iir: has("iir"), qiir: has("qiir"), domesticIir: has("dom"), selfIir: has("self"), qutpr: has("qutpr"), qdmtt: has("qdmtt") };
    }
    const origin = e.names.map((nm: string, i: number) => e.jur[i] ?? e.created[nm]);
    const s = analyse({
      entities: e.names.map((id: string, i: number) => ({
        id, jurisdiction: origin[i], upe: !!e.upe[i], excluded: !!e.ee[i], investment: !!e.ie[i],
        equityMethod: !!e.eqt[i], pe: !!e.pe[i], flowThrough: !!e.fte[i],
      })),
      X0: e.X0, C0: e.C0, R74: e.R74, law,
    });
    expect(s.jur).toEqual(e.jur);
    near(s.alpha, e.out.alpha, "alpha");

    // group inputs of check.py, moved to the group keys
    const group: Record<string, object> = {};
    const safeHarbour = new Array(e.names.length).fill(false);
    e.incomeAdj.forEach((_: number, g: number) => {
      const members = e.EG.flatMap((row: number[], i: number) => (row[g] ? [i] : []));
      expect(new Set(members.map((i: number) => s.groupKey[i])).size, `group ${g}`).toBe(1);
      group[s.groupKey[members[0]]!] = {
        incomeAdj: e.incomeAdj[g], taxAdj: e.actAdj[g], qdmtt: e.qdmtt[g], entePrior: e.entePrior[g], enteElected: !!e.enteElected[g],
      };
      if (e.safe[g]) members.forEach((i: number) => (safeHarbour[i] = true));
    });
    const t = topUp(s, { globeIncome: e.globeIncome, coveredTax: e.act, sbie: e.sbie, acttPrior: e.acttPrior, group, safeHarbour, law, assumeQdmtt: false });
    near(t.topupTax, e.out.ttEntt, "tt-entt", 1e-6);
    near(t.iir, e.out.iir, "IIR", 1e-6);
    const u = utpr(s, t.topupTax, { law, employees: e.emp, tangible: e.tan, upeSafeHarbour: true, created: origin });
    near(u.byEntity, e.out.utpr, "UTPR", 1e-6);
    expect(u.total).toBeCloseTo(139, 6);
    expect(u.byJurisdiction.XQ).toBeCloseTo(139, 6);
  });

  it("attributes the whole UTPR amount where one factor is nil in all UTPR jurisdictions", () => {
    const law = { B: { qutpr: true }, C: { qutpr: true } };
    const s = analyse({
      entities: [{ id: "P", jurisdiction: "A", upe: true }, { id: "S", jurisdiction: "B" }, { id: "T", jurisdiction: "C" }],
      X0: [[0, 1, 1], [0, 0, 0], [0, 0, 0]], C0: [[0, 1, 1], [0, 0, 0], [0, 0, 0]], law,
    });
    const by = (employees: number[], tangible: number[]) => utpr(s, [100, 0, 0], { law, employees, tangible }).byJurisdiction;
    // Half on each factor, 30 / 40 and 10 / 40, then 20 / 100 and 80 / 100.
    near([by([9, 30, 10], [9, 20, 80]).B, by([9, 30, 10], [9, 20, 80]).C], [47.5, 52.5], "both");
    near([by([9, 30, 10], [9, 0, 0]).B, by([9, 30, 10], [9, 0, 0]).C], [75, 25], "employees only");
    near([by([9, 0, 0], [9, 20, 80]).B, by([9, 0, 0], [9, 20, 80]).C], [20, 80], "assets only");
    near([by([9, 0, 0], [9, 0, 0]).B, by([9, 0, 0], [9, 0, 0]).C], [0, 0], "neither");
  });

  it("gives the whole Top-up Tax to a QDMTT", () => {
    const s = analyse({
      entities: [{ id: "P", jurisdiction: "A", upe: true }, { id: "S", jurisdiction: "B" }],
      X0: [[0, 1], [0, 0]], C0: [[0, 1], [0, 0]], law: { A: { iir: true, qiir: true } },
    });
    const amounts = { globeIncome: [0, 1000], coveredTax: [0, 50], sbie: [0, 200] };
    expect(topUp(s, { ...amounts, law: {} }).iir[0][1]).toBeCloseTo(80);
    const q = topUp(s, { ...amounts, law: { B: { qdmtt: true } } });
    expect(q.qdmttTax[1]).toBeCloseTo(80);
    expect(q.iir[0][1]).toBe(0);
    expect(sbieRates(2040)).toEqual([0.05, 0.05]);
  });
});

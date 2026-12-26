/**
 * Port of the Taxing Rights Model (github.com/matricist/oecd-pillar2-dx-model) from ownership to allocation ratios:
 * Ownership Interest, Group Structure, Group (Location, ETR Calculation Group), Taxing Rights, IIR and UTPR.
 * Names follow the documents. tests/pillar2.test.ts compares it with the Python reference.
 */
import { EPS, inverseOrZero, type Matrix, ownership, unitDiagonal } from "../matrix.ts";

export interface EntityFlags {
  id: string;
  /** Location, or for a Flow-through Entity its jurisdiction of creation; null only for a PE of paragraph (d). */
  jurisdiction: string | null;
  upe?: boolean;
  excluded?: boolean;
  investment?: boolean;
  /** Accounted for by the equity method, so the head of a possible JV Group. */
  equityMethod?: boolean;
  /** Under the equity method, but outside the definition of a Joint Venture by its paragraphs (a) to (d) (Article 10.1). */
  notJv?: boolean;
  pe?: boolean;
  flowThrough?: boolean;
  /** PE of paragraph (d) of the definition. */
  peD?: boolean;
}

export interface JurisdictionLaw {
  iir?: boolean;
  qiir?: boolean;
  domesticIir?: boolean;
  selfIir?: boolean;
  qutpr?: boolean;
  qdmtt?: boolean;
}

export interface StructureInput {
  entities: EntityFlags[];
  /** Direct ownership: rows hold columns. The diagonal is treasury shares. */
  X0: Matrix;
  /** Direct interests in the profits; X0 where omitted. */
  X0profit?: Matrix;
  /** Direct control: rows control columns. */
  C0: Matrix;
  law: Record<string, JurisdictionLaw>;
  /** Share of each interest that stays under Article 7.4; all ones where omitted. */
  R74?: Matrix;
}

const any = (row: boolean[]) => row.some(Boolean);

function closure(C0: Matrix): boolean[][] {
  const C = C0.map((row) => row.map((x) => x > 0.5));
  const n = C.length;
  for (let k = 0; k < n; k++)
    for (let i = 0; i < n; i++) if (C[i][k]) for (let j = 0; j < n; j++) if (C[k][j]) C[i][j] = true;
  return C;
}

function validate({ entities, X0, X0profit = X0, C0 }: StructureInput) {
  entities.forEach((e, j) => {
    const held = Math.max(...[X0, X0profit].map((A) => A.reduce((s, row) => s + row[j], 0)));
    if (held > 1 + EPS) throw new Error(`${e.id}: the interests add up to more than 100%.`);
    const controllers = C0.filter((row) => row[j] > 0.5).length;
    if (controllers > 1) throw new Error(`${e.id}: more than one company controls it directly.`);
    if (e.upe && controllers) throw new Error(`${e.id}: the Ultimate Parent Entity has a controller.`);
    if (!e.jurisdiction && !e.peD) throw new Error(`${e.id}: no jurisdiction.`);
  });
  if (closure(C0).some((row, i) => row[i])) throw new Error("The control relations form a circle.");
}

/** Interests with the Parent Entities marked in S absorbing, column by column. */
function absorbing(X: Matrix, S: boolean[][]): Matrix {
  const n = X.length;
  const H = X.map((row) => row.map(() => 0));
  const cache = new Map<string, Matrix>();
  for (let j = 0; j < n; j++) {
    const key = S.map((row) => (row[j] ? "1" : "0")).join("");
    let Y = cache.get(key);
    if (!Y) {
      Y = ownership(X.map((row) => row.map((x, k) => (S[k][j] ? 0 : x))));
      cache.set(key, Y);
    }
    for (let i = 0; i < n; i++) H[i][j] = Y[i][j];
  }
  return H;
}

/** Every formula once, for a given location. */
function evaluate(input: StructureInput, stateless: boolean[]) {
  const { entities, X0, X0profit = X0, C0, law } = input;
  const n = entities.length;
  const N = [...Array(n).keys()];
  const flag = (k: keyof EntityFlags) => entities.map((e) => Boolean(e[k]));
  const groupUpe = flag("upe"), ee = flag("excluded"), ie = flag("investment"), eqt = flag("equityMethod"), pe = flag("pe");
  const jur = entities.map((e, i) => (stateless[i] ? null : e.jurisdiction));
  const status = (k: keyof JurisdictionLaw) => jur.map((j) => Boolean(j && law[j]?.[k]));
  const iir = status("iir"), qiir = status("qiir"), dom = status("domesticIir"), self = status("selfIir");

  // Ownership Interest
  const Y = ownership(X0);
  const C = closure(C0);
  const reach = (i: number, j: number) => i === j || C[i][j];

  // Subgroups
  const top = (c: boolean[], S: (i: number, j: number) => boolean) =>
    N.map((j) => c[j] && !N.some((i) => c[i] && C[i][j] && S(i, j)));
  const upeOwnership = N.map((j) => N.reduce((s, i) => s + (groupUpe[i] ? Y[i][j] : 0), 0));
  const notJv = flag("notJv");
  const jvc = N.map((j) => eqt[j] && !notJv[j] && !ee[j] && upeOwnership[j] >= 0.5 - EPS);
  const jv = top(jvc, () => true);
  const jvId = N.map((j) => N.find((i) => jv[i] && reach(i, j)) ?? -1);
  const jvsub = N.map((j) => jvId[j] >= 0 && !jv[j]);
  const jvmember = N.map((j) => jvId[j] >= 0);
  // An equity-method Entity below 50%, and what it controls, is outside the group.
  const outside = N.map((j) => N.some((i) => eqt[i] && reach(i, j)));
  const ce = N.map((j) => !outside[j] && !ee[j]);
  const same = (i: number, j: number) => (ce[i] || jvmember[i]) && (ce[j] || jvmember[j]) && jvId[i] === jvId[j];
  const isReference = (k: number, i: number) =>
    (groupUpe[k] && ce[i] && !groupUpe[i]) || (jvsub[i] && jvId[i] === k);
  const referenceShare = (A: Matrix, i: number) => N.reduce((s, k) => s + (isReference(k, i) ? A[k][i] : 0), 0);
  const mocec = N.map((i) => N.some((k) => isReference(k, i)) && referenceShare(Y, i) <= 0.3 + EPS);
  const subTop = top(mocec, same);
  const mocId = N.map((j) => (mocec[j] ? (N.find((i) => subTop[i] && reach(i, j) && same(i, j)) ?? -1) : -1));
  const size = N.map((i) => mocId.filter((t) => t === i).length);
  const mope = size.map((s) => s >= 2);

  // Group and Profit Ownership Graph, MNE Group's Allocable Share
  const member = N.map((i) => ce[i] || ee[i] || jvmember[i]);
  const graph = (A: Matrix) =>
    A.map((row, i) => row.map((x, j) => (member[i] && member[j] && (!jvmember[i] || jvId[i] === jvId[j]) ? x : 0)));
  const Yg = ownership(graph(X0));
  const ieAdjustable = N.map((i) => ie[i] && ((ce[i] && !groupUpe[i]) || jvsub[i]));
  const X = graph(input.R74 ? X0profit.map((row, i) => row.map((x, j) => (i === j ? x : x * input.R74![i][j]))) : X0profit);
  const Yp = ownership(X);
  const alpha = N.map((i) => (ieAdjustable[i] ? referenceShare(Yp, i) : 1));

  // Taxing Rights
  const upe = N.map((i) => groupUpe[i] && !ee[i]);
  const own = (i: number, j: number) => i !== j && Yg[i][j] > EPS;
  const parent = N.map(
    (i) => ce[i] && N.some((j) => ce[j] && own(i, j)) && !(upe[i] || pe[i] || ie[i] || ee[i] || jvmember[i]),
  );
  const Yce = ownership(X0profit.map((row, i) => row.map((x, j) => (ce[i] && ce[j] ? x : 0))));
  const external = N.map((j) => 1 - N.reduce((s, i) => s + (upe[i] ? Yce[i][j] : 0), 0));
  const pope = N.map((i) => parent[i] && external[i] > 0.2 + EPS);
  const ipe = N.map((i) => parent[i] && !pope[i]);
  const payer = N.map((i) => upe[i] || ipe[i] || pope[i]);
  const target = N.map((j) => ce[j] || jvmember[j]);
  const Candidate = N.map((i) =>
    N.map((j) =>
      i === j
        ? payer[i] && self[i]
        : payer[i] && iir[i] && target[j] && own(i, j) && (dom[i] || jur[i] === null || jur[i] !== jur[j]),
    ),
  );
  const covers = (k: number, i: number) =>
    k !== i &&
    (((upe[k] || ipe[k]) && (upe[i] || ipe[i]) && C[k][i]) || (pope[k] && pope[i] && Math.abs(Yg[k][i] - 1) < EPS));
  const charge = (k: number, j: number) => qiir[k] && Candidate[k][j];
  const gap = (i: number, j: number) => N.some((u) => groupUpe[u] && own(u, i) && !charge(u, j));
  const Payable = Candidate.map((row, i) =>
    row.map((c, j) => c && !N.some((k) => covers(k, i) && charge(k, j) && (!upe[k] || !gap(i, j)))),
  );

  return {
    jur, stateless, ce, ee, ie, groupUpe, upe, pope, ipe, jv, jvsub, jvmember, jvId, mocec, mope, mocId, size,
    Y, Yp, X, C, alpha, qiir, external, upeOwnership, Candidate, Payable,
  };
}

export type Structure = ReturnType<typeof analyse>;

export function analyse(input: StructureInput) {
  validate(input);
  const { entities } = input;
  const n = entities.length;
  const N = [...Array(n).keys()];

  // Location: a Flow-through Entity is located where it was created only if it is the UPE or would have to apply an IIR.
  const peD = entities.map((e) => Boolean(e.peD));
  let s = evaluate(input, peD);
  if (entities.some((e) => e.flowThrough)) {
    s = evaluate(input, entities.map((e, i) => peD[i] || Boolean(e.flowThrough && !e.upe && !any(s.Payable[i]))));
  }
  const { Payable, qiir, X, Yp, alpha, groupUpe, jvmember } = s;

  // IIR
  const Q = Payable.map((row, i) => row.map((p) => p && qiir[i]));
  const H = absorbing(X, Q);
  const uH = unitDiagonal(H), uY = unitDiagonal(Yp);
  const mask = (A: Matrix, B: boolean[][]) => A.map((row, i) => row.map((x, j) => (B[i][j] ? x : 0)));
  const Net = mask(uH, Payable);
  const Gross = mask(uY, Payable);
  const Charged = mask(uH, Q).map((row) => row.map((x, j) => x * inverseOrZero(alpha[j])));

  // UTPR, before the exclusions
  const residual = N.map((j) => N.reduce((t, i) => t + (groupUpe[i] && !Q[i][j] ? uH[i][j] : 0), 0));
  const base = N.map((j) =>
    jvmember[j] ? inverseOrZero(alpha[j]) * N.reduce((t, i) => t + (groupUpe[i] ? Yp[i][j] : 0), 0) : 1,
  );
  const utprRatio = N.map((j) =>
    residual[j] > EPS ? Math.max(base[j] - N.reduce((t, i) => t + Charged[i][j], 0), 0) : 0,
  );

  // ETR Calculation Group: jurisdiction, top Entity, whether an Investment Entity
  const groupKey = N.map((i) => {
    if (!(s.ce[i] || jvmember[i])) return null;
    const single = s.mocec[i] && s.size[s.mocId[i]] === 1;
    const topEntity = s.stateless[i]
      ? i
      : s.mocId[i] >= 0 && !(single && s.ie[i])
        ? s.mocId[i]
        : s.jvId[i];
    return [s.jur[i] ?? "none", topEntity < 0 ? "main" : entities[topEntity].id, s.ie[i] ? "ie" : "-"].join("|");
  });

  return { ...s, H, Net, Gross, Charged, residual, utprRatio, groupKey };
}

/** Small dense matrices. A group has tens of Entities, so nothing sparse is needed. */
export type Matrix = number[][];

export const EPS = 1e-9;

export const zeros = (n: number, m = n): Matrix => Array.from({ length: n }, () => new Array<number>(m).fill(0));

export const identity = (n: number): Matrix => zeros(n).map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));

/** (I - X)^-1 by Gauss-Jordan elimination with partial pivoting. Throws where I - X is singular. */
export function leontief(X: Matrix): Matrix {
  const n = X.length;
  const a = X.map((row, i) => [
    ...row.map((x, j) => (i === j ? 1 : 0) - x),
    ...row.map((_, j) => (i === j ? 1 : 0)),
  ]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-12) {
      throw new Error("The interests form a circle without outside owners, so they cannot be calculated.");
    }
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let k = c; k < 2 * n; k++) a[c][k] /= d;
    for (let r = 0; r < n; r++) {
      const m = a[r][c];
      if (r === c || m === 0) continue;
      for (let k = c; k < 2 * n; k++) a[r][k] -= m * a[c][k];
    }
  }
  return a.map((row) => row.slice(n));
}

/** Ownership function f: direct to direct and indirect interests (Ownership Interest.md, Direct Method). */
export function ownership(X: Matrix): Matrix {
  const L = leontief(X);
  return L.map((row, i) => row.map((l, j) => (l - (i === j ? 1 : 0)) / L[i][i]));
}

/** Unit-diagonal function u. */
export const unitDiagonal = (A: Matrix): Matrix => A.map((row, i) => row.map((x, j) => (i === j ? 1 : x)));

export const multiplyVector = (A: Matrix, v: number[]): number[] =>
  A.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));

export const inverseOrZero = (x: number) => (x > EPS ? 1 / x : 0);

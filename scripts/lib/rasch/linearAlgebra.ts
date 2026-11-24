/** The small dense linear algebra the estimators need, and nothing more. */

export type Matrix = number[][];

/** The inverse of a square matrix, by Gauss–Jordan elimination with partial pivoting. */
export const invert = (matrix: readonly (readonly number[])[]): Matrix => {
  const n = matrix.length;
  const a = matrix.map((row, i) => {
    if (row.length !== n) throw new Error('invert: the matrix is not square');
    return [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))];
  });
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (Math.abs(a[pivot][col]) < 1e-300) throw new Error('invert: the matrix is singular');
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const p = a[col][col];
    for (let j = 0; j < 2 * n; j++) a[col][j] /= p;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = a[r][col];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[col][j];
    }
  }
  return a.map(row => row.slice(n));
};

export const multiplyVector = (matrix: readonly (readonly number[])[], v: readonly number[]): number[] =>
  matrix.map(row => row.reduce((sum, x, j) => sum + x * v[j], 0));

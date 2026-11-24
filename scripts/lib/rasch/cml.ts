import type { ResponsePattern } from './raschModel';
import { invert, multiplyVector } from './linearAlgebra';

/**
 * Conditional maximum likelihood (CML) item difficulties for the Rasch model,
 * on complete data.
 *
 * Conditioning on each person's raw score removes the person parameters, so
 * CML needs no assumption about how ability is distributed: the reason it is
 * used on calibration day, where every participant has answered all 60 items
 * of the pre-test. It is **not** used on the routed post-test: in a multistage
 * design the original CML is biased and MML is consistent (Steinfeld &
 * Robitzsch, 2024; verify). This is the independent cross-check of eRm's
 * estimates (`analysis/rasch/01_calibration_day.R`).
 *
 * With easiness ε_i = e^(−b_i) and γ_r the elementary symmetric functions of
 * the ε, the conditional log-likelihood is
 *
 *   ℓ = −Σ_i s_i b_i − Σ_r n_r log γ_r
 *
 * where s_i is item i's number correct and n_r the persons scoring r. A person
 * at zero or a perfect score carries no information about the items, and an
 * item everyone got right or wrong has no finite estimate; both are taken out,
 * repeatedly, until none is left, and reported. Difficulties are normalised to
 * sum to zero, as eRm does; their SEs are those of that normalisation.
 */

export interface CmlItem {
  /** The item's position in the input. */
  readonly index: number;
  readonly difficulty: number;
  readonly se: number;
}

export interface CmlResult {
  readonly items: readonly CmlItem[];
  readonly excludedItems: readonly { index: number; reason: 'all-correct' | 'all-wrong' }[];
  /** Patterns (by position in the input) whose score is extreme on the items kept. */
  readonly excludedPatterns: readonly number[];
  readonly logLik: number;
  readonly iterations: number;
}

/** γ_0..γ_k of `eps`, by the summation algorithm. */
const elementarySymmetric = (eps: readonly number[]): number[] => {
  const gamma = new Array<number>(eps.length + 1).fill(0);
  gamma[0] = 1;
  eps.forEach((e, done) => {
    for (let r = done + 1; r >= 1; r--) gamma[r] += e * gamma[r - 1];
  });
  return gamma;
};

const without = (eps: readonly number[], ...skip: number[]): number[] => eps.filter((_, i) => !skip.includes(i));

export const estimateRaschCml = (
  patterns: readonly ResponsePattern[],
  options: { tolerance?: number; maxIterations?: number } = {},
): CmlResult => {
  const tolerance = options.tolerance ?? 1e-9;
  const maxIterations = options.maxIterations ?? 100;
  if (patterns.length === 0) throw new Error('estimateRaschCml: no data');
  const width = patterns[0].responses.length;
  patterns.forEach(p => {
    if (p.responses.length !== width) throw new Error('estimateRaschCml: patterns differ in length');
    if (p.responses.some(x => x === null)) throw new Error('estimateRaschCml: CML here needs complete data');
  });

  // Take out extreme persons and extreme items until neither is left.
  let items = Array.from({ length: width }, (_, i) => i);
  let kept = patterns.map((_, i) => i);
  const excludedItems: { index: number; reason: 'all-correct' | 'all-wrong' }[] = [];
  for (let changed = true; changed;) {
    changed = false;
    const keptNow = kept.filter(n => {
      const score = items.reduce((s, i) => s + (patterns[n].responses[i] as number), 0);
      return score > 0 && score < items.length;
    });
    if (keptNow.length !== kept.length) { kept = keptNow; changed = true; }
    const itemsNow = items.filter(i => {
      const total = kept.reduce((s, n) => s + (patterns[n].responses[i] as number) * patterns[n].count, 0);
      const people = kept.reduce((s, n) => s + patterns[n].count, 0);
      if (total > 0 && total < people) return true;
      excludedItems.push({ index: i, reason: total === 0 ? 'all-wrong' : 'all-correct' });
      return false;
    });
    if (itemsNow.length !== items.length) { items = itemsNow; changed = true; }
  }
  const k = items.length;
  if (k < 2) throw new Error('estimateRaschCml: fewer than two estimable items');
  const excludedPatterns = patterns.map((_, i) => i).filter(i => !kept.includes(i));

  // Sufficient statistics: item totals s_i and score counts n_r.
  const s = new Array<number>(k).fill(0);
  const nr = new Array<number>(k + 1).fill(0);
  for (const n of kept) {
    const { responses, count } = patterns[n];
    let score = 0;
    items.forEach((item, i) => { s[i] += (responses[item] as number) * count; score += responses[item] as number; });
    nr[score] += count;
  }

  const evaluate = (b: readonly number[]) => {
    const eps = b.map(x => Math.exp(-x));
    const gamma = elementarySymmetric(eps);
    const loo = eps.map((_, i) => elementarySymmetric(without(eps, i)));
    let logLik = 0;
    for (let i = 0; i < k; i++) logLik -= s[i] * b[i];
    for (let r = 1; r < k; r++) if (nr[r] > 0) logLik -= nr[r] * Math.log(gamma[r]);
    // π_{i|r} = P(x_i = 1 | score r) = ε_i γ^{(i)}_{r−1} / γ_r
    const pi = (i: number, r: number) => (eps[i] * loo[i][r - 1]) / gamma[r];
    const gradient = new Array<number>(k).fill(0);
    const hessian = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (let i = 0; i < k; i++) {
      gradient[i] = -s[i];
      for (let r = 1; r < k; r++) if (nr[r] > 0) gradient[i] += nr[r] * pi(i, r);
    }
    for (let i = 0; i < k; i++) {
      for (let j = i; j < k; j++) {
        let h = 0;
        if (i === j) {
          for (let r = 1; r < k; r++) if (nr[r] > 0) { const p = pi(i, r); h -= nr[r] * p * (1 - p); }
        } else {
          const pair = elementarySymmetric(without(eps, i, j));
          for (let r = 1; r < k; r++) {
            if (nr[r] === 0) continue;
            const joint = r >= 2 ? (eps[i] * eps[j] * pair[r - 2]) / gamma[r] : 0;
            h += nr[r] * (pi(i, r) * pi(j, r) - joint);
          }
        }
        hessian[i][j] = h;
        hessian[j][i] = h;
      }
    }
    return { logLik, gradient, hessian };
  };

  // Newton–Raphson with the first item fixed at 0 (the log-likelihood is
  // concave), then centred. A contrast's covariance does not depend on which
  // normalisation was used to estimate it.
  const b = new Array<number>(k).fill(0);
  let state = evaluate(b);
  let iterations = 0;
  for (; iterations < maxIterations; iterations++) {
    const free = state.gradient.slice(1);
    if (Math.max(...free.map(Math.abs)) < tolerance) break;
    const negH = state.hessian.slice(1).map(row => row.slice(1).map(x => -x));
    const step = multiplyVector(invert(negH), free);
    const largest = Math.max(...step.map(Math.abs));
    const scale = largest > 2 ? 2 / largest : 1;
    step.forEach((d, i) => { b[i + 1] += scale * d; });
    state = evaluate(b);
  }
  if (iterations === maxIterations) throw new Error('estimateRaschCml: did not converge');

  const freeCov = invert(state.hessian.slice(1).map(row => row.slice(1).map(x => -x)));
  const cov = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => (i === 0 || j === 0 ? 0 : freeCov[i - 1][j - 1])));
  const mean = b.reduce((x, y) => x + y, 0) / k;
  // cov(A b) with A = I − 11ᵀ/k
  const rowMean = cov.map(row => row.reduce((x, y) => x + y, 0) / k);
  const allMean = rowMean.reduce((x, y) => x + y, 0) / k;
  return {
    items: items.map((index, i) => ({
      index,
      difficulty: b[i] - mean,
      se: Math.sqrt(cov[i][i] - 2 * rowMean[i] + allMean),
    })),
    excludedItems,
    excludedPatterns,
    logLik: state.logLik,
    iterations,
  };
};

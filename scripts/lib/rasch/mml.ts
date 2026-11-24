import type { ResponsePattern } from './raschModel';
import { invert, multiplyVector } from './linearAlgebra';

/**
 * Marginal maximum likelihood (MML) for the Rasch model with ability
 * N(0, 1), integrated by Gauss–Hermite quadrature.
 *
 *   P(correct | z) = 1 / (1 + e^(−a(z − b_i))),   z ~ N(0, 1)
 *
 * `discrimination: 'fixed'` holds a at 1: the Rasch model with a unit
 * ability variance. `'common'` estimates one a for every item, which is the
 * Rasch model with a free ability variance a². These are the two Rasch fits
 * Rizopoulos (2006) publishes for the LSAT data, which `raschLsat.test.ts`
 * reproduces. The study's own MML analysis is mirt's
 * (`analysis/rasch/02_final_analysis.R`); this is its cross-check and the
 * verification of the model every estimator here shares.
 *
 * A null answer (an item not given) is left out of that person's likelihood,
 * which is how MML stays consistent when routing decides what each person
 * sees. SEs are from the observed information: the Hessian of the marginal
 * log-likelihood, by central differences of its analytic gradient.
 */

export interface MmlParameter {
  readonly estimate: number;
  readonly se: number;
}

export interface MmlResult {
  readonly difficulties: readonly MmlParameter[];
  /** The common discrimination, with SE null when it was fixed. */
  readonly discrimination: { readonly estimate: number; readonly se: number | null };
  readonly logLik: number;
  readonly iterations: number;
}

export interface MmlOptions {
  readonly discrimination?: 'fixed' | 'common';
  readonly quadraturePoints?: number;
  readonly tolerance?: number;
  readonly maxIterations?: number;
}

/**
 * Gauss–Hermite nodes and weights for the weight e^(−x²) (Press et al.'s
 * `gauher`). Σ w f(x) approximates ∫ e^(−x²) f(x) dx, exactly for polynomials
 * of degree up to 2n − 1.
 */
export const gaussHermite = (n: number): { nodes: number[]; weights: number[] } => {
  if (!Number.isInteger(n) || n < 1) throw new Error('gaussHermite: n must be a positive integer');
  const PIM4 = Math.PI ** -0.25;
  const nodes = new Array<number>(n).fill(0);
  const weights = new Array<number>(n).fill(0);
  let z = 0;
  for (let i = 0; i < Math.floor((n + 1) / 2); i++) {
    if (i === 0) z = Math.sqrt(2 * n + 1) - 1.85575 * (2 * n + 1) ** -0.16667;
    else if (i === 1) z -= (1.14 * n ** 0.426) / z;
    else if (i === 2) z = 1.86 * z - 0.86 * nodes[0];
    else if (i === 3) z = 1.91 * z - 0.91 * nodes[1];
    else z = 2 * z - nodes[i - 2];
    let pp = 0;
    for (let its = 0; its < 100; its++) {
      let p1 = PIM4;
      let p2 = 0;
      for (let j = 0; j < n; j++) {
        const p3 = p2;
        p2 = p1;
        p1 = z * Math.sqrt(2 / (j + 1)) * p2 - Math.sqrt(j / (j + 1)) * p3;
      }
      pp = Math.sqrt(2 * n) * p2;
      const previous = z;
      z = previous - p1 / pp;
      if (Math.abs(z - previous) <= 1e-15) break;
    }
    nodes[i] = z;
    nodes[n - 1 - i] = -z;
    weights[i] = 2 / (pp * pp);
    weights[n - 1 - i] = weights[i];
  }
  return { nodes, weights };
};

/** Quadrature for N(0, 1): Σ w f(z) approximates E[f(Z)]. */
const standardNormalQuadrature = (n: number) => {
  const { nodes, weights } = gaussHermite(n);
  return { z: nodes.map(x => Math.SQRT2 * x), w: weights.map(x => x / Math.sqrt(Math.PI)) };
};

export const estimateRaschMml = (patterns: readonly ResponsePattern[], options: MmlOptions = {}): MmlResult => {
  const common = (options.discrimination ?? 'fixed') === 'common';
  const tolerance = options.tolerance ?? 1e-7;
  const maxIterations = options.maxIterations ?? 200;
  const { z, w } = standardNormalQuadrature(options.quadraturePoints ?? 21);
  if (patterns.length === 0) throw new Error('estimateRaschMml: no data');
  const k = patterns[0].responses.length;
  patterns.forEach(p => {
    if (p.responses.length !== k) throw new Error('estimateRaschMml: patterns differ in length');
  });
  const data = patterns.filter(p => p.responses.some(x => x !== null) && p.count > 0);

  /** The marginal log-likelihood and its gradient in (b_1..b_k[, a]). */
  const evaluate = (params: readonly number[]) => {
    const b = params.slice(0, k);
    const a = common ? params[k] : 1;
    const gradient = new Array<number>(params.length).fill(0);
    let logLik = 0;
    const prob = z.map(zq => b.map(bi => 1 / (1 + Math.exp(-a * (zq - bi)))));
    for (const { responses, count } of data) {
      const logL = z.map((_, q) => responses.reduce<number>((sum, x, i) =>
        x === null ? sum : sum + Math.log(x === 1 ? prob[q][i] : 1 - prob[q][i]), 0));
      const top = Math.max(...logL);
      const joint = logL.map((l, q) => w[q] * Math.exp(l - top));
      const marginal = joint.reduce((x, y) => x + y, 0);
      logLik += count * (Math.log(marginal) + top);
      z.forEach((zq, q) => {
        const posterior = (count * joint[q]) / marginal;
        responses.forEach((x, i) => {
          if (x === null) return;
          const residual = x - prob[q][i];
          gradient[i] -= posterior * a * residual;
          if (common) gradient[k] += posterior * residual * (zq - b[i]);
        });
      });
    }
    return { logLik, gradient };
  };

  const hessianAt = (params: readonly number[]) => {
    const h = 1e-5;
    const columns = params.map((_, j) => {
      const up = [...params];
      const down = [...params];
      up[j] += h;
      down[j] -= h;
      const gu = evaluate(up).gradient;
      const gd = evaluate(down).gradient;
      return gu.map((g, i) => (g - gd[i]) / (2 * h));
    });
    return params.map((_, i) => params.map((__, j) => (columns[j][i] + columns[i][j]) / 2));
  };

  // Start from each item's proportion correct, then Newton–Raphson with step halving.
  const params = Array.from({ length: k }, (_, i) => {
    let right = 0;
    let given = 0;
    for (const { responses, count } of data) {
      if (responses[i] === null) continue;
      right += (responses[i] as number) * count;
      given += count;
    }
    const p = Math.min(Math.max(right / given, 0.01), 0.99);
    return -Math.log(p / (1 - p));
  });
  if (common) params.push(1);

  let state = evaluate(params);
  let iterations = 0;
  for (; iterations < maxIterations; iterations++) {
    if (Math.max(...state.gradient.map(Math.abs)) < tolerance) break;
    const negH = hessianAt(params).map(row => row.map(x => -x));
    const step = multiplyVector(invert(negH), state.gradient);
    let scale = 1;
    for (let halving = 0; halving < 40; halving++, scale /= 2) {
      const trial = params.map((x, i) => x + scale * step[i]);
      const next = evaluate(trial);
      if (next.logLik >= state.logLik - 1e-12) {
        trial.forEach((x, i) => { params[i] = x; });
        state = next;
        break;
      }
    }
  }
  if (iterations === maxIterations) throw new Error('estimateRaschMml: did not converge');

  const cov = invert(hessianAt(params).map(row => row.map(x => -x)));
  return {
    difficulties: params.slice(0, k).map((estimate, i) => ({ estimate, se: Math.sqrt(cov[i][i]) })),
    discrimination: common ? { estimate: params[k], se: Math.sqrt(cov[k][k]) } : { estimate: 1, se: null },
    logLik: state.logLik,
    iterations,
  };
};

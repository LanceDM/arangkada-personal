/**
 * The statistics the anchored analysis reports: the
 * paired t-test, d_z with its exact confidence interval, and KR-20.
 *
 * Exact distributions, no resampling and no simulation: the Student t CDF
 * through the regularized incomplete beta function, and the noncentral t CDF
 * by integrating the normal CDF over the chi-square distribution.
 */

/** ln Γ(x), Lanczos approximation (g = 7, n = 9), for x > 0. */
export const logGamma = (x: number): number => {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  let a = c[0];
  const t = z + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (z + i);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
};

/** The continued fraction of the incomplete beta function (Press et al., `betacf`). */
const betaContinuedFraction = (a: number, b: number, x: number): number => {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return h;
};

/** The regularized incomplete beta function I_x(a, b). */
export const incompleteBeta = (x: number, a: number, b: number): number => {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2)
    ? (front * betaContinuedFraction(a, b, x)) / a
    : 1 - (front * betaContinuedFraction(b, a, 1 - x)) / b;
};

/** The regularized lower incomplete gamma function P(a, x) (Press et al., `gammp`). */
const lowerGammaRegularized = (a: number, x: number): number => {
  if (x <= 0) return 0;
  const lead = -x + a * Math.log(x) - logGamma(a);
  if (x < a + 1) {
    let sum = 1 / a;
    let term = sum;
    for (let n = 1; n < 1000; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-16) break;
    }
    return sum * Math.exp(lead);
  }
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return 1 - Math.exp(lead) * h;
};

/** The standard normal CDF, through erf(x) = P(1/2, x²). */
export const normalCdf = (z: number): number => {
  const half = 0.5 * lowerGammaRegularized(0.5, (z * z) / 2);
  return z >= 0 ? 0.5 + half : 0.5 - half;
};

/** P(T ≤ t) for Student's t with `df` degrees of freedom. */
export const studentTCdf = (t: number, df: number): number => {
  const tail = 0.5 * incompleteBeta(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
};

/** Finds x in [lo, hi] with f(x) = target for f increasing (or decreasing, with `decreasing`). */
const bisect = (f: (x: number) => number, target: number, lo: number, hi: number, decreasing = false): number => {
  for (let i = 0; i < 200 && hi - lo > 1e-12; i++) {
    const mid = (lo + hi) / 2;
    const above = f(mid) > target;
    if (above !== decreasing) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
};

/** The t value below which a share p of Student's t lies. */
export const studentTQuantile = (p: number, df: number): number =>
  bisect(t => studentTCdf(t, df), p, -1e4, 1e4);

/**
 * P(T ≤ t) for the noncentral t with `df` degrees of freedom and
 * noncentrality δ: T = (Z + δ) / √(V/df), V ~ χ²_df, so
 *
 *   P(T ≤ t) = ∫ Φ(t √(v/df) − δ) f_χ²(v) dv.
 *
 * Integrated over u = ln v, where the chi-square density is smooth and
 * single-peaked at u = ln df, by composite Simpson on a fixed grid running
 * out to where the density has fallen by e^−60 on each side.
 */
export const noncentralTCdf = (t: number, df: number, delta: number): number => {
  const logNorm = -(df / 2) * Math.log(2) - logGamma(df / 2);
  // ln of the density of u = ln v: (df/2)u − e^u/2 + const.
  const logDensity = (u: number) => logNorm + (df / 2) * u - Math.exp(u) / 2;
  const peak = Math.log(df);
  const top = logDensity(peak);
  let lo = peak;
  while (top - logDensity(lo) < 60) lo -= 0.5;
  let hi = peak;
  while (top - logDensity(hi) < 60) hi += 0.05;
  const steps = 4000;
  const h = (hi - lo) / steps;
  let sum = 0;
  for (let i = 0; i <= steps; i++) {
    const u = lo + i * h;
    const value = normalCdf(t * Math.sqrt(Math.exp(u) / df) - delta) * Math.exp(logDensity(u));
    sum += (i === 0 || i === steps ? 1 : i % 2 === 1 ? 4 : 2) * value;
  }
  return (h / 3) * sum;
};

export interface PairedSummary {
  readonly n: number;
  readonly mean: number;
  readonly sd: number;
  readonly se: number;
  readonly meanCi: readonly [number, number];
  readonly t: number;
  readonly df: number;
  /** Two-sided. */
  readonly p: number;
  /** Cohen's d_z: the mean difference over the SD of the differences. */
  readonly dz: number;
  /** 95% CI of d_z, by inverting the noncentral t. */
  readonly dzCi: readonly [number, number];
}

/** The paired t-test on differences (post − pre), with d_z and 95% intervals. */
export const pairedSummary = (differences: readonly number[]): PairedSummary => {
  const n = differences.length;
  if (n < 2) throw new Error('pairedSummary: needs at least two pairs');
  const mean = differences.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(differences.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1));
  if (sd === 0) throw new Error('pairedSummary: every difference is the same');
  const se = sd / Math.sqrt(n);
  const df = n - 1;
  const t = mean / se;
  const p = incompleteBeta(df / (df + t * t), df / 2, 0.5);
  const critical = studentTQuantile(0.975, df);
  const span = Math.abs(t) + 40;
  // P(T ≤ t; δ) falls as δ rises.
  const lowerDelta = bisect(d => noncentralTCdf(t, df, d), 0.975, t - span, t + span, true);
  const upperDelta = bisect(d => noncentralTCdf(t, df, d), 0.025, t - span, t + span, true);
  return {
    n, mean, sd, se, df, t, p,
    meanCi: [mean - critical * se, mean + critical * se],
    dz: mean / sd,
    dzCi: [lowerDelta / Math.sqrt(n), upperDelta / Math.sqrt(n)],
  };
};

/**
 * KR-20 on complete 0/1 data (persons × items), with population variances,
 * so it equals coefficient alpha on the same data.
 */
export const kr20 = (matrix: readonly (readonly (0 | 1)[])[]): number => {
  const n = matrix.length;
  const k = matrix[0]?.length ?? 0;
  if (n < 2 || k < 2) throw new Error('kr20: needs at least two persons and two items');
  let pq = 0;
  for (let i = 0; i < k; i++) {
    const p = matrix.reduce((s, row) => s + row[i], 0) / n;
    pq += p * (1 - p);
  }
  const totals = matrix.map(row => row.reduce<number>((s, x) => s + x, 0));
  const mean = totals.reduce((s, x) => s + x, 0) / n;
  const variance = totals.reduce((s, x) => s + (x - mean) ** 2, 0) / n;
  return (k / (k - 1)) * (1 - pq / variance);
};

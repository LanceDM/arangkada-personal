import { describe, expect, it } from 'vitest';
import {
  incompleteBeta, kr20, logGamma, noncentralTCdf, normalCdf, pairedSummary, studentTCdf, studentTQuantile,
} from './statistics';

describe('the special functions', () => {
  it('has ln Γ at known points', () => {
    expect(logGamma(1)).toBeCloseTo(0, 12);
    expect(logGamma(5)).toBeCloseTo(Math.log(24), 12);
    expect(logGamma(0.5)).toBeCloseTo(0.5 * Math.log(Math.PI), 12);
  });

  it('has the incomplete beta’s closed forms', () => {
    // I_x(1, b) = 1 − (1 − x)^b and I_x(a, 1) = x^a.
    expect(incompleteBeta(0.3, 1, 4)).toBeCloseTo(1 - 0.7 ** 4, 12);
    expect(incompleteBeta(0.6, 3, 1)).toBeCloseTo(0.6 ** 3, 12);
  });

  it('has the normal CDF at its table values', () => {
    expect(normalCdf(0)).toBe(0.5);
    expect(normalCdf(1.959963984540054)).toBeCloseTo(0.975, 12);
    expect(normalCdf(-1)).toBeCloseTo(0.15865525393145707, 12);
  });
});

describe('Student’s t', () => {
  it('matches its closed forms for 1 and 2 degrees of freedom', () => {
    for (const t of [-3, -0.4, 0, 0.7, 2.5]) {
      expect(studentTCdf(t, 1)).toBeCloseTo(0.5 + Math.atan(t) / Math.PI, 12);
      expect(studentTCdf(t, 2)).toBeCloseTo(0.5 + t / (2 * Math.sqrt(2 + t * t)), 12);
    }
  });

  it('gives the printed critical values', () => {
    expect(studentTQuantile(0.975, 1)).toBeCloseTo(12.706, 3);
    expect(studentTQuantile(0.975, 10)).toBeCloseTo(2.228, 3);
    expect(studentTQuantile(0.975, 19)).toBeCloseTo(2.093, 3);
  });
});

describe('the noncentral t', () => {
  it('is the central t at δ = 0', () => {
    for (const t of [-2, -0.5, 0.3, 1.8]) expect(noncentralTCdf(t, 7, 0)).toBeCloseTo(studentTCdf(t, 7), 9);
  });

  it('is symmetric: P(T ≤ t; δ) = 1 − P(T ≤ −t; −δ)', () => {
    expect(noncentralTCdf(1.3, 12, 0.8)).toBeCloseTo(1 - noncentralTCdf(-1.3, 12, -0.8), 9);
  });

  it('tends to the normal Φ(t − δ) as the degrees of freedom grow', () => {
    expect(noncentralTCdf(2, 20000, 1.2)).toBeCloseTo(normalCdf(0.8), 3);
  });

  it('falls as δ rises', () => {
    expect(noncentralTCdf(1, 9, 0.5)).toBeGreaterThan(noncentralTCdf(1, 9, 1));
  });
});

describe('the paired summary', () => {
  it('computes the paired t-test by hand', () => {
    const d = [0.5, 1.0, 0.2, 0.8, 1.5];
    const s = pairedSummary(d);
    const mean = 0.8;
    const sd = Math.sqrt([-0.3, 0.2, -0.6, 0, 0.7].reduce((a, x) => a + x * x, 0) / 4);
    expect(s.mean).toBeCloseTo(mean, 12);
    expect(s.sd).toBeCloseTo(sd, 12);
    expect(s.t).toBeCloseTo(mean / (sd / Math.sqrt(5)), 12);
    expect(s.df).toBe(4);
    expect(s.p).toBeCloseTo(2 * (1 - studentTCdf(s.t, 4)), 10);
    expect(s.dz).toBeCloseTo(mean / sd, 12);
  });

  it('puts d_z’s interval where the noncentral t gives 2.5% on each side', () => {
    const s = pairedSummary([0.5, 1.0, 0.2, 0.8, 1.5, -0.1, 0.6]);
    const rootN = Math.sqrt(s.n);
    expect(noncentralTCdf(s.t, s.df, s.dzCi[0] * rootN)).toBeCloseTo(0.975, 6);
    expect(noncentralTCdf(s.t, s.df, s.dzCi[1] * rootN)).toBeCloseTo(0.025, 6);
    expect(s.dzCi[0]).toBeLessThan(s.dz);
    expect(s.dzCi[1]).toBeGreaterThan(s.dz);
  });

  it('refuses fewer than two pairs', () => {
    expect(() => pairedSummary([1])).toThrow();
  });
});

describe('KR-20', () => {
  it('matches a case worked by hand', () => {
    // Totals 3, 2, 1, 0: mean 1.5, population variance 1.25.
    // p = .75, .5, .25: Σpq = .1875 + .25 + .1875 = .625. KR-20 = 1.5 × (1 − .5) = .75.
    expect(kr20([[1, 1, 1], [1, 1, 0], [1, 0, 0], [0, 0, 0]])).toBeCloseTo(0.75, 12);
  });
});

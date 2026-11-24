import { describe, expect, it } from 'vitest';
import { LSAT_PATTERNS, LSAT_PUBLISHED } from './lsat';
import { estimateRaschMml } from './mml';

/**
 * The LSAT check: the Rasch core reproduces published estimates on
 * real, public data before it is trusted with the study's.
 *
 * Reference: Rizopoulos (2006), JSS 17(5), the two Rasch fits of the LSAT data
 * by MML with 21 Gauss–Hermite points, printed to 4 decimals (log-likelihood
 * to 3). Tolerance, stated before running: difficulties and the discrimination
 * within 0.001, SEs within 0.002, the log-likelihood within 0.002. The data
 * themselves are checked first: 1,000 examinees and item totals
 * 924 / 709 / 553 / 763 / 870.
 */
describe('the LSAT check', () => {
  it('reads the published data', () => {
    expect(LSAT_PATTERNS).toHaveLength(32);
    expect(LSAT_PATTERNS.reduce((s, p) => s + p.count, 0)).toBe(1000);
    const totals = [0, 1, 2, 3, 4].map(i =>
      LSAT_PATTERNS.reduce((s, p) => s + (p.responses[i] as number) * p.count, 0));
    expect(totals).toEqual([924, 709, 553, 763, 870]);
  });

  it('reproduces the Rasch fit with the discrimination fixed at 1', () => {
    const fit = estimateRaschMml(LSAT_PATTERNS, { discrimination: 'fixed', quadraturePoints: 21 });
    LSAT_PUBLISHED.fixed.difficulties.forEach((published, i) => {
      expect(Math.abs(fit.difficulties[i].estimate - published.estimate)).toBeLessThan(0.001);
      expect(Math.abs(fit.difficulties[i].se - published.se)).toBeLessThan(0.002);
    });
    expect(Math.abs(fit.logLik - LSAT_PUBLISHED.fixed.logLik)).toBeLessThan(0.002);
  });

  it('reproduces the Rasch fit with one common discrimination', () => {
    const fit = estimateRaschMml(LSAT_PATTERNS, { discrimination: 'common', quadraturePoints: 21 });
    LSAT_PUBLISHED.common.difficulties.forEach((published, i) => {
      expect(Math.abs(fit.difficulties[i].estimate - published.estimate)).toBeLessThan(0.001);
      expect(Math.abs(fit.difficulties[i].se - published.se)).toBeLessThan(0.002);
    });
    expect(Math.abs(fit.discrimination.estimate - LSAT_PUBLISHED.common.discrimination.estimate)).toBeLessThan(0.001);
    expect(Math.abs((fit.discrimination.se ?? NaN) - LSAT_PUBLISHED.common.discrimination.se)).toBeLessThan(0.002);
    expect(Math.abs(fit.logLik - LSAT_PUBLISHED.common.logLik)).toBeLessThan(0.002);
  });
});

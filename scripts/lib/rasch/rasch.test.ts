import { describe, expect, it } from 'vitest';
import { estimateRaschCml } from './cml';
import { raschItemFit } from './itemFit';
import { invert } from './linearAlgebra';
import { LSAT_PATTERNS } from './lsat';
import { estimateRaschMml, gaussHermite } from './mml';
import type { ResponsePattern } from './raschModel';
import { itemInformation, raschProbability, testInformation } from './raschModel';
import { wleAbility, wleForScore } from './wle';

describe('the Rasch model', () => {
  it('gives one half where ability equals difficulty, and the logistic elsewhere', () => {
    expect(raschProbability(0.7, 0.7)).toBe(0.5);
    expect(raschProbability(Math.log(3), 0)).toBeCloseTo(0.75, 12);
    expect(itemInformation(0, 0)).toBe(0.25);
    expect(testInformation(0, [0, 0, 0])).toBe(0.75);
  });
});

describe('the WLE', () => {
  it('is ln 3 for one right answer to an item at 0, and −ln 3 for a wrong one (Warm’s equation solved by hand)', () => {
    // (1 − P) + (1 − 2P)/2 = 0 gives P = 3/4.
    expect(wleForScore(1, [0])).toBeCloseTo(Math.log(3), 9);
    expect(wleForScore(0, [0])).toBeCloseTo(-Math.log(3), 9);
  });

  it('is finite at a zero and a perfect score, and rises with the score', () => {
    const b = [-1.5, -0.4, 0.2, 0.9, 1.8];
    const thetas = [0, 1, 2, 3, 4, 5].map(r => wleForScore(r, b));
    thetas.forEach(t => expect(Number.isFinite(t)).toBe(true));
    thetas.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(thetas[i]));
  });

  it('is symmetric when the difficulties are', () => {
    const b = [-1.2, -0.3, 0.3, 1.2];
    for (let r = 0; r <= 4; r++) expect(wleForScore(r, b)).toBeCloseTo(-wleForScore(4 - r, b), 9);
  });

  it('solves Warm’s estimating equation', () => {
    const b = [-2, -0.5, 0.1, 0.4, 1.7, 2.2];
    const theta = wleForScore(4, b);
    const p = b.map(bi => raschProbability(theta, bi));
    const info = p.reduce((s, x) => s + x * (1 - x), 0);
    const skew = p.reduce((s, x) => s + x * (1 - x) * (1 - 2 * x), 0);
    expect(4 - p.reduce((s, x) => s + x, 0) + skew / (2 * info)).toBeCloseTo(0, 9);
  });

  it('skips items not given, and reports the SE as 1/√I', () => {
    const b = [-1, 0, 1, 2];
    const est = wleAbility([1, null, 0, null], b);
    expect(est).toMatchObject({ score: 1, items: 2 });
    expect(est.theta).toBeCloseTo(wleForScore(1, [-1, 1]), 12);
    expect(est.se).toBeCloseTo(1 / Math.sqrt(testInformation(est.theta, [-1, 1])), 12);
    expect(() => wleAbility([null, null, null, null], b)).toThrow();
  });
});

describe('item fit', () => {
  it('matches a case worked by hand', () => {
    // Person 1 at ln 3 (P = .75) answers wrong: z² = .5625/.1875 = 3.
    // Person 2 at 0 (P = .5) answers right: z² = .25/.25 = 1.
    const [fit] = raschItemFit([[0], [1]], [Math.log(3), 0], [0]);
    expect(fit.n).toBe(2);
    expect(fit.outfit).toBeCloseTo(2, 12);
    expect(fit.infit).toBeCloseTo(0.8125 / 0.4375, 12);
  });

  it('skips persons not given the item', () => {
    const [fit] = raschItemFit([[1], [null]], [0, 5], [0]);
    expect(fit).toEqual({ infit: 1, outfit: 1, n: 1 });
  });
});

describe('CML', () => {
  /** P(item i right | score r), by enumerating every pattern: independent of the ESF code. */
  const conditional = (b: readonly number[], i: number, r: number) => {
    let num = 0;
    let den = 0;
    for (let mask = 0; mask < 1 << b.length; mask++) {
      const x = b.map((_, j) => (mask >> j) & 1);
      if (x.reduce((s, v) => s + v, 0) !== r) continue;
      const weight = Math.exp(-x.reduce((s, v, j) => s + v * b[j], 0));
      den += weight;
      if (x[i]) num += weight;
    }
    return num / den;
  };

  it('solves the conditional score equations on the LSAT data, with difficulties summing to zero', () => {
    const fit = estimateRaschCml(LSAT_PATTERNS);
    const b = fit.items.map(i => i.difficulty);
    expect(b.reduce((s, x) => s + x, 0)).toBeCloseTo(0, 10);
    const n = [0, 0, 0, 0, 0, 0];
    for (const p of LSAT_PATTERNS) n[p.responses.reduce<number>((s, x) => s + (x as number), 0)] += p.count;
    b.forEach((_, i) => {
      const observed = LSAT_PATTERNS.reduce((s, p) => {
        const r = p.responses.reduce<number>((t, x) => t + (x as number), 0);
        return r === 0 || r === 5 ? s : s + (p.responses[i] as number) * p.count;
      }, 0);
      const expected = [1, 2, 3, 4].reduce((s, r) => s + n[r] * conditional(b, i, r), 0);
      expect(expected).toBeCloseTo(observed, 6);
    });
    // The zero and the perfect score carry no information about the items.
    expect(fit.excludedPatterns).toEqual([0, 31]);
  });

  it('agrees with MML’s free-variance Rasch on every difference between items', () => {
    // Both estimate the same contrasts; MML's are on its N(0, 1) scale, so a × b.
    const cml = estimateRaschCml(LSAT_PATTERNS).items.map(i => i.difficulty);
    const mml = estimateRaschMml(LSAT_PATTERNS, { discrimination: 'common' });
    const a = mml.discrimination.estimate;
    for (let i = 1; i < 5; i++) {
      const fromMml = a * (mml.difficulties[i].estimate - mml.difficulties[0].estimate);
      expect(Math.abs(cml[i] - cml[0] - fromMml)).toBeLessThan(0.01);
    }
  });

  it('reports items everyone got right or wrong, and persons at the extremes, instead of estimating them', () => {
    const people: ResponsePattern[] = [
      { responses: [1, 1, 0, 0], count: 1 },
      { responses: [1, 0, 1, 0], count: 1 },
      { responses: [1, 1, 1, 0], count: 1 },
      { responses: [1, 0, 0, 0], count: 1 },
    ];
    const fit = estimateRaschCml(people);
    expect(fit.excludedItems).toEqual([
      { index: 0, reason: 'all-correct' },
      { index: 3, reason: 'all-wrong' },
    ]);
    // Without items 0 and 3, the last two persons score 2 of 2 and 0 of 2.
    expect(fit.excludedPatterns).toEqual([2, 3]);
    expect(fit.items.map(i => i.index)).toEqual([1, 2]);
  });

  it('refuses missing answers: calibration day reads complete pre-tests', () => {
    expect(() => estimateRaschCml([{ responses: [1, null, 0], count: 1 }])).toThrow();
  });
});

describe('Gauss–Hermite quadrature', () => {
  it('has the textbook three-point rule', () => {
    const { nodes, weights } = gaussHermite(3);
    expect(nodes[0]).toBeCloseTo(Math.sqrt(1.5), 12);
    expect(nodes[1]).toBeCloseTo(0, 12);
    expect(weights[0]).toBeCloseTo(Math.sqrt(Math.PI) / 6, 12);
    expect(weights[1]).toBeCloseTo((2 * Math.sqrt(Math.PI)) / 3, 12);
  });

  it('integrates the normal moments exactly with 21 points', () => {
    const { nodes, weights } = gaussHermite(21);
    const moment = (k: number) =>
      nodes.reduce((s, x, i) => s + (weights[i] / Math.sqrt(Math.PI)) * (Math.SQRT2 * x) ** k, 0);
    expect(moment(0)).toBeCloseTo(1, 12);
    expect(moment(2)).toBeCloseTo(1, 12);
    expect(moment(4)).toBeCloseTo(3, 10);
    expect(moment(6)).toBeCloseTo(15, 8);
  });
});

describe('linear algebra', () => {
  it('inverts a matrix', () => {
    const m = [[4, 1, 0], [1, 3, 1], [0, 1, 2]];
    const inv = invert(m);
    m.forEach((row, i) => row.forEach((_, j) => {
      const product = row.reduce((s, x, k) => s + x * inv[k][j], 0);
      expect(product).toBeCloseTo(i === j ? 1 : 0, 12);
    }));
    expect(() => invert([[1, 2], [2, 4]])).toThrow();
  });
});

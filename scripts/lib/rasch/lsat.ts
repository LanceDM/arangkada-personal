import type { ResponsePattern } from './raschModel';

/**
 * The LSAT data: 1,000 examinees on 5 items of Section 6 of the Law School
 * Admission Test (Bock & Lieberman, 1970, Psychometrika 35, 179–197), as
 * distributed with R's ltm and mirt. Real, public responses: the reference
 * the Rasch core is verified against, never study data.
 *
 * The 32 patterns with their counts. Item totals 924 / 709 / 553 / 763 / 870,
 * as Yang & Ma (2024, arXiv 2406.13989, Table 1) also list.
 */
const COUNTS: readonly [string, number][] = [
  ['00000', 3], ['00001', 6], ['00010', 2], ['00011', 11],
  ['00100', 1], ['00101', 1], ['00110', 3], ['00111', 4],
  ['01000', 1], ['01001', 8], ['01010', 0], ['01011', 16],
  ['01100', 0], ['01101', 3], ['01110', 2], ['01111', 15],
  ['10000', 10], ['10001', 29], ['10010', 14], ['10011', 81],
  ['10100', 3], ['10101', 28], ['10110', 15], ['10111', 80],
  ['11000', 16], ['11001', 56], ['11010', 21], ['11011', 173],
  ['11100', 11], ['11101', 61], ['11110', 28], ['11111', 298],
];

export const LSAT_PATTERNS: readonly ResponsePattern[] = COUNTS.map(([pattern, count]) => ({
  responses: [...pattern].map(c => (c === '1' ? 1 : 0)),
  count,
}));

/**
 * Rizopoulos (2006), "ltm: An R package for latent variable modeling and item
 * response theory analyses", Journal of Statistical Software 17(5), pp. 7 and
 * 10: `rasch(LSAT)` by MML with 21 Gauss–Hermite points.
 */
export const LSAT_PUBLISHED = {
  /** `rasch(LSAT, constraint = cbind(length(LSAT) + 1, 1))`: a fixed at 1. */
  fixed: {
    difficulties: [
      { estimate: -2.8720, se: 0.1287 },
      { estimate: -1.0630, se: 0.0821 },
      { estimate: -0.2576, se: 0.0766 },
      { estimate: -1.3881, se: 0.0865 },
      { estimate: -2.2188, se: 0.1048 },
    ],
    logLik: -2473.054,
  },
  /** `rasch(LSAT)`: one common discrimination, estimated. */
  common: {
    difficulties: [
      { estimate: -3.6153, se: 0.3266 },
      { estimate: -1.3224, se: 0.1422 },
      { estimate: -0.3176, se: 0.0977 },
      { estimate: -1.7301, se: 0.1691 },
      { estimate: -2.7802, se: 0.2510 },
    ],
    discrimination: { estimate: 0.7551, se: 0.0694 },
    logLik: -2466.938,
  },
} as const;

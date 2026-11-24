import type { ItemResponse } from './raschModel';
import { assertFiniteDifficulties, raschProbability, testInformation } from './raschModel';

/**
 * Warm's weighted likelihood estimate (WLE) of ability at fixed difficulties,
 * with its standard error: the thesis's Ability Estimation Error.
 *
 * The WLE solves Warm's estimating equation
 *
 *   r − Σ P_i(θ) + J(θ) / (2 I(θ)) = 0,   I = Σ P(1 − P),   J = Σ P(1 − P)(1 − 2P)
 *
 * where r is the number correct over the items the person was given. Unlike
 * the maximum likelihood estimate it is finite at a zero and at a perfect
 * score, and it removes the MLE's first-order bias. Under the Rasch model it
 * depends on the answers only through r, which is why the post-test can route
 * on the routing block's raw score.
 *
 * The SE is 1 / √I(θ̂), the usual asymptotic error of a likelihood estimate.
 */

export interface AbilityEstimate {
  readonly theta: number;
  readonly se: number;
  /** Number correct over the items given. */
  readonly score: number;
  /** Items given (answers that are not null). */
  readonly items: number;
}

/** The left side of Warm's equation. It is positive far below the root and negative far above it. */
const warmEquation = (theta: number, score: number, difficulties: readonly number[]): number => {
  let expected = 0;
  let information = 0;
  let skew = 0;
  for (const b of difficulties) {
    const p = raschProbability(theta, b);
    const q = p * (1 - p);
    expected += p;
    information += q;
    skew += q * (1 - 2 * p);
  }
  return score - expected + skew / (2 * information);
};

/** The WLE of θ for `score` correct out of the items at `difficulties`. */
export const wleForScore = (score: number, difficulties: readonly number[]): number => {
  if (difficulties.length === 0) throw new Error('wleForScore: no items');
  assertFiniteDifficulties(difficulties);
  if (!Number.isInteger(score) || score < 0 || score > difficulties.length) {
    throw new Error(`wleForScore: score ${score} is not 0–${difficulties.length}`);
  }
  // Bisection: the equation's sign changes once over a range far wider than
  // any difficulty, so this needs no starting value and cannot diverge.
  const lowest = Math.min(...difficulties) - 25;
  const highest = Math.max(...difficulties) + 25;
  let lo = lowest;
  let hi = highest;
  for (let i = 0; i < 200 && hi - lo > 1e-12; i++) {
    const mid = (lo + hi) / 2;
    if (warmEquation(mid, score, difficulties) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

/** The WLE and its SE from one person's answers; a null answer is an item not given. */
export const wleAbility = (
  responses: readonly ItemResponse[],
  difficulties: readonly number[],
): AbilityEstimate => {
  if (responses.length !== difficulties.length) {
    throw new Error('wleAbility: one answer per difficulty is required');
  }
  const given: number[] = [];
  let score = 0;
  responses.forEach((x, i) => {
    if (x === null) return;
    given.push(difficulties[i]);
    score += x;
  });
  if (given.length === 0) throw new Error('wleAbility: no item was given');
  const theta = wleForScore(score, given);
  return { theta, se: 1 / Math.sqrt(testInformation(theta, given)), score, items: given.length };
};

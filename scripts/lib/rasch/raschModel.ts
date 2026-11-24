/**
 * The Rasch model: one difficulty per item, one ability per person, both in
 * logits.
 *
 *   P(correct | θ, b) = 1 / (1 + e^(b − θ))
 *
 * Every estimator in this folder reads its probabilities from here, so the
 * LSAT check (`raschLsat.test.ts`) verifies the model they share. IRT stays
 * off gameplay: nothing under `src/` imports this folder.
 */

/** One answer: 1 correct, 0 wrong, null not given (a routed item the person never saw). */
export type ItemResponse = 0 | 1 | null;

/** A response pattern and how many people gave it. A person is a pattern with count 1. */
export interface ResponsePattern {
  readonly responses: readonly ItemResponse[];
  readonly count: number;
}

export const raschProbability = (theta: number, difficulty: number): number =>
  1 / (1 + Math.exp(difficulty - theta));

/** Fisher information of one item at θ: P(1 − P). */
export const itemInformation = (theta: number, difficulty: number): number => {
  const p = raschProbability(theta, difficulty);
  return p * (1 - p);
};

/** Test information at θ: the sum over the items. */
export const testInformation = (theta: number, difficulties: readonly number[]): number =>
  difficulties.reduce((sum, b) => sum + itemInformation(theta, b), 0);

export const assertFiniteDifficulties = (difficulties: readonly number[]): void => {
  difficulties.forEach((b, i) => {
    if (!Number.isFinite(b)) throw new Error(`difficulty ${i} is not a finite number`);
  });
};

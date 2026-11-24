import type { ItemResponse } from './raschModel';
import { raschProbability } from './raschModel';

/**
 * Infit and outfit mean squares per item.
 *
 * For person n on item i, with P = P(θ_n, b_i) and W = P(1 − P):
 *
 *   outfit_i = mean over persons of (x − P)² / W        (unweighted: sensitive to unexpected answers far from the item)
 *   infit_i  = Σ (x − P)² / Σ W                         (information-weighted)
 *
 * Both are 1 when the data fit the model. They are reported, never used to
 * drop an item: the fixed rule-of-thumb cutoffs have no 2022+ support, and
 * outfit's usefulness is itself questioned (Johansson, 2025; verify). Items a
 * person was not given (null) are skipped.
 */

export interface ItemFit {
  readonly infit: number;
  readonly outfit: number;
  /** Persons who answered the item. */
  readonly n: number;
}

export const raschItemFit = (
  matrix: readonly (readonly ItemResponse[])[],
  abilities: readonly number[],
  difficulties: readonly number[],
): ItemFit[] => {
  if (matrix.length !== abilities.length) throw new Error('raschItemFit: one ability per person is required');
  return difficulties.map((b, i) => {
    let squared = 0;
    let variance = 0;
    let standardized = 0;
    let n = 0;
    matrix.forEach((row, person) => {
      if (row.length !== difficulties.length) throw new Error('raschItemFit: a row has the wrong number of items');
      const x = row[i];
      if (x === null) return;
      const p = raschProbability(abilities[person], b);
      const w = p * (1 - p);
      const residual = (x - p) ** 2;
      squared += residual;
      variance += w;
      standardized += residual / w;
      n++;
    });
    return n === 0
      ? { infit: Number.NaN, outfit: Number.NaN, n }
      : { infit: squared / variance, outfit: standardized / n, n };
  });
};

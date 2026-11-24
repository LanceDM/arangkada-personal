import { createHash } from 'node:crypto';
import type { Stage2Block, TwoStageDesign } from '@/domain/assessment/twoStageDesign';
import { routeByScore, STAGE2_BLOCKS } from '@/domain/assessment/twoStageDesign';
import { estimateRaschCml } from './cml';
import { raschItemFit } from './itemFit';
import type { ItemResponse } from './raschModel';
import { raschProbability, testInformation } from './raschModel';
import type { ResponseRow } from './responseCsv';
import { answersByPlayer, preTestMatrixFrom } from './responseCsv';
import type { PairedSummary } from './statistics';
import { kr20, pairedSummary } from './statistics';
import type { AbilityEstimate } from './wle';
import { wleAbility } from './wle';

/**
 * Anchored Rasch scoring, the study's analysis.
 *
 * 1. Calibration day: CML difficulties from the complete pre-tests, frozen
 *    (`freezeCalibration`). They are never re-estimated from post-test data.
 * 2. Scoring: θ_pre and θ_post ± SE by WLE at the frozen difficulties, the
 *    same ruler at both sittings (`scoreAnchored`).
 * 3. Gain = θ_post − θ_pre, SE = √(SE²_pre + SE²_post); the group's paired
 *    t-test and d_z.
 *
 * **The extreme-score rule** (pre-registered in the amendment): an item that
 * everyone left in the calibration got right, or everyone got wrong, has no
 * CML estimate. It is reported, left out of the frozen scale, and both
 * sittings are scored without it. A person at zero or a perfect score adds
 * nothing to the CML and is still scored: the WLE is finite there.
 *
 * An unanswered item is scored wrong (the CSV's `correct` is 0), the default
 * the amendment states. Beside that result, and never in its place, every θ is
 * also scored with unanswered items treated as not given (amendment 5).
 */

export type ItemStatus = 'estimated' | 'all-correct' | 'all-wrong';

export interface FrozenItem {
  readonly itemId: string;
  readonly competency: string;
  readonly status: ItemStatus;
  readonly difficulty: number | null;
  readonly se: number | null;
}

export interface FrozenCalibration {
  readonly schemaVersion: 1;
  /** sha-256 of the items, so the thesis can name the exact scale it used. */
  readonly calibrationId: string;
  readonly method: 'CML';
  /** Pre-tests read, and how many sat at zero or a perfect score. */
  readonly players: number;
  readonly extremePlayers: number;
  readonly items: readonly FrozenItem[];
}

export const freezeCalibration = (rows: readonly ResponseRow[]): FrozenCalibration => {
  const matrix = preTestMatrixFrom(rows);
  const fit = estimateRaschCml(matrix.patterns);
  const estimated = new Map(fit.items.map(i => [i.index, i]));
  const excluded = new Map(fit.excludedItems.map(i => [i.index, i.reason]));
  const items: FrozenItem[] = matrix.items.map((itemId, index) => {
    const est = estimated.get(index);
    return {
      itemId,
      competency: matrix.competencies.get(itemId)!,
      status: est ? 'estimated' : excluded.get(index)!,
      difficulty: est ? est.difficulty : null,
      se: est ? est.se : null,
    };
  });
  const calibrationId = createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0, 16);
  return {
    schemaVersion: 1,
    calibrationId,
    method: 'CML',
    players: matrix.players.length,
    extremePlayers: fit.excludedPatterns.length,
    items,
  };
};

export interface PersonScore {
  readonly playerCode: string;
  readonly pre: AbilityEstimate;
  readonly post: AbilityEstimate | null;
  readonly gain: number | null;
  readonly gainSe: number | null;
  /** |gain| > 1.96 SE: larger than its own measurement error. */
  readonly gainBeyondError: boolean | null;
  /** Items on the scale this person left unanswered, at each sitting. */
  readonly unanswered: { readonly pre: number; readonly post: number };
  /** The sensitivity analysis: the WLE over the items answered alone. */
  readonly answeredOnly: {
    readonly pre: AbilityEstimate | null;
    readonly post: AbilityEstimate | null;
    readonly gain: number | null;
  };
}

export interface ItemReport {
  readonly itemId: string;
  readonly competency: string;
  readonly status: ItemStatus;
  readonly difficulty: number | null;
  readonly se: number | null;
  readonly pctCorrectPre: number;
  readonly nPre: number;
  /** Among those routed to the item: not comparable across blocks. */
  readonly pctCorrectPost: number | null;
  readonly nPost: number;
  /** Left unanswered, at each sitting, by those shown or due it. */
  readonly unansweredPre: number;
  readonly unansweredPost: number;
  /** Mean of (answer − P(θ_post, b)) on the post-test: positive = easier than the frozen scale predicts. Descriptive. */
  readonly postResidual: number | null;
  /** At the frozen b, on the pre-test, at θ_pre. */
  readonly infit: number | null;
  readonly outfit: number | null;
}

export interface RoutingCheck {
  readonly playerCode: string;
  readonly routingScore: number | null;
  readonly routed: string;
  readonly cuts: readonly [number, number] | null;
  /**
   * The recorded routing re-checked: the score is the
   * routing block's number correct, the block is the one the cut points give
   * it, and, with a design, the cut points are the design's.
   */
  readonly consistent: boolean;
  /** The stage-2 block with the most information at the final θ_post. */
  readonly mostInformative: Stage2Block | null;
}

export interface SittingSummary {
  readonly n: number;
  /** Metric 9, the Ability Estimation Error: √(mean SE²). */
  readonly rmse: number;
  /** 1 − mean(SE²) / var(θ̂). */
  readonly reliability: number;
}

export interface AnchoredReport {
  readonly calibrationId: string;
  readonly scaleItems: number;
  readonly persons: readonly PersonScore[];
  readonly items: readonly ItemReport[];
  readonly kr20Pre: number;
  readonly pre: SittingSummary;
  readonly post: SittingSummary | null;
  readonly gain: (PairedSummary & { readonly beyondError: number }) | null;
  readonly routing: readonly RoutingCheck[];
  /** The paired test on the gains with unanswered items treated as not given. */
  readonly gainAnsweredOnly: PairedSummary | null;
  /** With a design: whether it was built from this calibration. */
  readonly designMatchesCalibration: boolean | null;
  /** Post-test answers to an item at another revision than the same player's pre-test. Reported, never dropped. */
  readonly revisionChanges: readonly { playerCode: string; itemId: string; pre: number; post: number }[];
}

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

const sittingSummary = (estimates: readonly AbilityEstimate[]): SittingSummary => {
  const meanSquareSe = mean(estimates.map(e => e.se ** 2));
  const thetas = estimates.map(e => e.theta);
  const m = mean(thetas);
  const variance = thetas.reduce((s, x) => s + (x - m) ** 2, 0) / (thetas.length - 1);
  return { n: estimates.length, rmse: Math.sqrt(meanSquareSe), reliability: 1 - meanSquareSe / variance };
};

/**
 * Scores every sitting at the frozen difficulties. Block membership for the
 * routing check comes from `design` when given, else from the post-test rows
 * (a block nobody was routed to is then unknown and left out).
 */
export const scoreAnchored = (
  rows: readonly ResponseRow[],
  calibration: FrozenCalibration,
  design?: TwoStageDesign,
): AnchoredReport => {
  const scale = calibration.items.filter(i => i.status === 'estimated');
  const b = scale.map(i => i.difficulty as number);
  const pre = answersByPlayer(rows, 'pre');
  const post = answersByPlayer(rows, 'post');

  const vector = (answers: Map<string, ResponseRow>, complete: boolean, player: string): ItemResponse[] =>
    scale.map(item => {
      const r = answers.get(item.itemId);
      if (!r && complete) throw new Error(`pre: ${player} has no answer to ${item.itemId}`);
      return r ? r.correct : null;
    });

  // Unanswered items as not given: `wleAbility` takes a null as an item not asked.
  const answeredVector = (answers: Map<string, ResponseRow>): ItemResponse[] =>
    scale.map(item => {
      const r = answers.get(item.itemId);
      return r?.answered ? r.correct : null;
    });
  const estimateOf = (responses: readonly ItemResponse[]): AbilityEstimate | null =>
    responses.some(x => x !== null) ? wleAbility(responses, b) : null;
  const unansweredOn = (answers: Map<string, ResponseRow> | undefined) =>
    answers ? scale.filter(item => answers.get(item.itemId)?.answered === false).length : 0;

  const players = [...pre.keys()].sort();
  const preVectors = new Map(players.map(p => [p, vector(pre.get(p)!, true, p)]));
  const persons: PersonScore[] = players.map(playerCode => {
    const preEst = wleAbility(preVectors.get(playerCode)!, b);
    const postAnswers = post.get(playerCode);
    const postVector = postAnswers ? vector(postAnswers, false, playerCode) : null;
    const postEst = postVector && postVector.some(x => x !== null) ? wleAbility(postVector, b) : null;
    const preAnswered = estimateOf(answeredVector(pre.get(playerCode)!));
    const postAnswered = postAnswers ? estimateOf(answeredVector(postAnswers)) : null;
    const sensitivity = {
      unanswered: { pre: unansweredOn(pre.get(playerCode)), post: unansweredOn(postAnswers) },
      answeredOnly: {
        pre: preAnswered,
        post: postAnswered,
        gain: preAnswered && postAnswered ? postAnswered.theta - preAnswered.theta : null,
      },
    };
    if (!postEst) return { playerCode, pre: preEst, post: null, gain: null, gainSe: null, gainBeyondError: null, ...sensitivity };
    const gain = postEst.theta - preEst.theta;
    const gainSe = Math.sqrt(preEst.se ** 2 + postEst.se ** 2);
    return { playerCode, pre: preEst, post: postEst, gain, gainSe, gainBeyondError: Math.abs(gain) > 1.96 * gainSe, ...sensitivity };
  });
  for (const player of post.keys()) {
    if (!pre.has(player)) throw new Error(`post: ${player} has no pre-test`);
  }

  // Item fit at the frozen b, on the pre-test.
  const preMatrix = players.map(p => preVectors.get(p)!);
  const fit = raschItemFit(preMatrix, persons.map(p => p.pre.theta), b);
  const fitById = new Map(scale.map((item, i) => [item.itemId, fit[i]]));
  const thetaPost = new Map(persons.filter(p => p.post).map(p => [p.playerCode, p.post!.theta]));

  const items: ItemReport[] = calibration.items.map(item => {
    const preAnswers = players.map(p => pre.get(p)!.get(item.itemId)).filter((r): r is ResponseRow => !!r);
    const postAnswers = [...post.entries()]
      .map(([p, answers]) => ({ p, r: answers.get(item.itemId) }))
      .filter((x): x is { p: string; r: ResponseRow } => !!x.r);
    const scored = item.status === 'estimated';
    const residuals = scored
      ? postAnswers.filter(x => thetaPost.has(x.p))
        .map(x => x.r.correct - raschProbability(thetaPost.get(x.p)!, item.difficulty as number))
      : [];
    const itemFit = fitById.get(item.itemId);
    return {
      itemId: item.itemId,
      competency: item.competency,
      status: item.status,
      difficulty: item.difficulty,
      se: item.se,
      pctCorrectPre: (100 * preAnswers.filter(r => r.correct).length) / preAnswers.length,
      nPre: preAnswers.length,
      pctCorrectPost: postAnswers.length ? (100 * postAnswers.filter(x => x.r.correct).length) / postAnswers.length : null,
      nPost: postAnswers.length,
      unansweredPre: preAnswers.filter(r => !r.answered).length,
      unansweredPost: postAnswers.filter(x => !x.r.answered).length,
      postResidual: residuals.length ? mean(residuals) : null,
      infit: itemFit ? itemFit.infit : null,
      outfit: itemFit ? itemFit.outfit : null,
    };
  });

  // Routing: was each person sent to the block most informative at their final θ_post?
  const difficultyOf = new Map(scale.map(i => [i.itemId, i.difficulty as number]));
  const blockItems = new Map<Stage2Block, string[]>();
  for (const block of STAGE2_BLOCKS) {
    const ids = design
      ? [...design[block]]
      : [...new Set(rows.filter(r => r.kind === 'post' && r.block === block).map(r => r.itemId))];
    blockItems.set(block, ids.filter(id => difficultyOf.has(id)));
  }
  const routing: RoutingCheck[] = [...post.entries()].sort(([a], [c]) => (a < c ? -1 : 1)).map(([playerCode, answers]) => {
    const any = answers.values().next().value as ResponseRow;
    const theta = thetaPost.get(playerCode);
    let best: Stage2Block | null = null;
    if (theta !== undefined) {
      let top = -Infinity;
      for (const block of STAGE2_BLOCKS) {
        const ids = blockItems.get(block)!;
        if (ids.length === 0) continue;
        const info = testInformation(theta, ids.map(id => difficultyOf.get(id)!));
        if (info > top) { top = info; best = block; }
      }
    }
    const routedRows = [...answers.values()].filter(r => r.stage === 'routing');
    const cuts = any.routingCuts;
    const consistent = cuts !== null && any.routingScore !== null
      && any.routingScore === routedRows.filter(r => r.correct === 1).length
      && routeByScore(any.routingScore, cuts) === any.routedBlock
      && (!design || (design.cuts[0] === cuts[0] && design.cuts[1] === cuts[1]));
    return { playerCode, routingScore: any.routingScore, routed: any.routedBlock, cuts, consistent, mostInformative: best };
  });

  const revisionChanges = [...post.entries()].flatMap(([playerCode, answers]) =>
    [...answers.values()].flatMap(r => {
      const before = pre.get(playerCode)?.get(r.itemId);
      return before && before.revision !== r.revision
        ? [{ playerCode, itemId: r.itemId, pre: before.revision, post: r.revision }]
        : [];
    }));

  const paired = persons.filter(p => p.gain !== null);
  const gainSummary = paired.length >= 2
    ? { ...pairedSummary(paired.map(p => p.gain!)), beyondError: paired.filter(p => p.gainBeyondError).length }
    : null;
  const postEstimates = persons.map(p => p.post).filter((e): e is AbilityEstimate => e !== null);
  const answeredGains = persons.map(p => p.answeredOnly.gain).filter((g): g is number => g !== null);

  return {
    calibrationId: calibration.calibrationId,
    scaleItems: scale.length,
    persons,
    items,
    kr20Pre: kr20(preMatrix as (0 | 1)[][]),
    pre: sittingSummary(persons.map(p => p.pre)),
    post: postEstimates.length >= 2 ? sittingSummary(postEstimates) : null,
    gain: gainSummary,
    gainAnsweredOnly: answeredGains.length >= 2 ? pairedSummary(answeredGains) : null,
    routing,
    designMatchesCalibration: design ? design.calibrationId === calibration.calibrationId : null,
    revisionChanges,
  };
};

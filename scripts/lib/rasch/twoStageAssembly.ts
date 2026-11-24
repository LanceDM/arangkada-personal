import { createHash } from 'node:crypto';
import type { RoutingCuts, Stage2Block, TestBlock, TwoStageDesign } from '@/domain/assessment/twoStageDesign';
import { STAGE2_BLOCKS, twoStageDesignProblems } from '@/domain/assessment/twoStageDesign';
import type { FrozenCalibration } from './anchoredScoring';
import { testInformation } from './raschModel';
import { wleForScore } from './wle';

/**
 * Builds the post-test's four blocks from the frozen calibration-day
 * difficulties, and sets the routing cut points.
 *
 * **Blocks.** Every block holds every competency, and Easy < Medium < Hard in
 * mean difficulty. Within each competency, items are ranked by difficulty:
 * - the easiest goes to Easy and the hardest to Hard;
 * - of the rest, the item ranked nearest the competency's middle goes to
 *   Medium, and the next nearest to Routing (a tie goes to the item whose
 *   difficulty is nearer the median of all estimable items: Medium first).
 *
 * The items left over, ranked by difficulty overall: the easiest quarter goes
 * to Easy, the hardest quarter to Hard, and the middle half alternately to
 * Routing and Medium, Routing first. This is a labelled design rule: a
 * transparent bottom-up module assembly (Doğruöz & Kelecioğlu, 2024; verify),
 * checked by its constraints rather than optimised.
 *
 * An item everyone got right on the pre-test ranks as the easiest of its
 * competency and one everyone got wrong as the hardest. Neither may sit in the
 * routing block, whose difficulties set the cut points. When a constraint
 * cannot be met the assembly stops: a person decides.
 *
 * **Cut points**, by approximate maximum information: for each routing score
 * r, θ̂(r) is the WLE on the routing block, and r is routed to the block with
 * the most information at θ̂(r). It uses only the frozen difficulties.
 * Extreme items carry no finite difficulty and almost no information, and
 * are left out of it.
 */

export type CalibratedDifficulty = number | 'all-correct' | 'all-wrong';

export interface CalibratedItem {
  readonly id: string;
  readonly competency: string;
  readonly difficulty: CalibratedDifficulty;
}

export interface AssembledBlocks {
  readonly routing: readonly string[];
  readonly easy: readonly string[];
  readonly medium: readonly string[];
  readonly hard: readonly string[];
}

const BLOCKS: readonly TestBlock[] = ['routing', ...STAGE2_BLOCKS];

/** All-correct ranks below every number, all-wrong above. */
const rankValue = (d: CalibratedDifficulty): number =>
  d === 'all-correct' ? -Infinity : d === 'all-wrong' ? Infinity : d;

const byDifficulty = (a: CalibratedItem, b: CalibratedItem): number => {
  const diff = rankValue(a.difficulty) - rankValue(b.difficulty);
  if (diff !== 0 && !Number.isNaN(diff)) return diff;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const meanDifficulty = (items: readonly CalibratedItem[]): number => {
  const finite = items.map(i => i.difficulty).filter((d): d is number => typeof d === 'number');
  return finite.reduce((x, y) => x + y, 0) / finite.length;
};

export const assembleBlocks = (items: readonly CalibratedItem[]): AssembledBlocks => {
  const ids = new Set(items.map(i => i.id));
  if (ids.size !== items.length) throw new Error('assembleBlocks: item ids repeat');
  if (items.length % BLOCKS.length !== 0) throw new Error(`assembleBlocks: ${items.length} items do not make 4 equal blocks`);
  items.forEach(i => {
    if (typeof i.difficulty === 'number' && !Number.isFinite(i.difficulty)) {
      throw new Error(`assembleBlocks: item ${i.id} has no finite difficulty`);
    }
  });
  const finite = items.map(i => i.difficulty).filter((d): d is number => typeof d === 'number');
  if (finite.length === 0) throw new Error('assembleBlocks: no item has a difficulty');
  const poolMedian = median(finite);
  const distanceToPool = (i: CalibratedItem) => Math.abs(rankValue(i.difficulty) - poolMedian);

  const competencies = [...new Set(items.map(i => i.competency))].sort();
  const placed: Record<TestBlock, CalibratedItem[]> = { routing: [], easy: [], medium: [], hard: [] };
  const leftovers: CalibratedItem[] = [];

  for (const competency of competencies) {
    const ranked = items.filter(i => i.competency === competency).sort(byDifficulty);
    if (ranked.length < BLOCKS.length) {
      throw new Error(`assembleBlocks: ${competency} has ${ranked.length} items; every block needs one`);
    }
    const centre = (ranked.length - 1) / 2;
    const middle = ranked
      .map((item, rank) => ({ item, rank }))
      .slice(1, -1)
      .sort((a, b) =>
        Math.abs(a.rank - centre) - Math.abs(b.rank - centre)
        || distanceToPool(a.item) - distanceToPool(b.item)
        || a.rank - b.rank);
    placed.easy.push(ranked[0]);
    placed.hard.push(ranked[ranked.length - 1]);
    placed.medium.push(middle[0].item);
    placed.routing.push(middle[1].item);
    leftovers.push(...middle.slice(2).map(m => m.item));
  }

  const quarter = leftovers.length / BLOCKS.length;
  leftovers.sort(byDifficulty);
  placed.easy.push(...leftovers.slice(0, quarter));
  placed.hard.push(...leftovers.slice(leftovers.length - quarter));
  leftovers.slice(quarter, leftovers.length - quarter).forEach((item, i) => {
    placed[i % 2 === 0 ? 'routing' : 'medium'].push(item);
  });

  const extremeInRouting = placed.routing.filter(i => typeof i.difficulty !== 'number');
  if (extremeInRouting.length > 0) {
    throw new Error(`assembleBlocks: the routing block would hold ${extremeInRouting.map(i => i.id).join(', ')}, which has no difficulty`);
  }
  const [easy, medium, hard] = STAGE2_BLOCKS.map(b => meanDifficulty(placed[b]));
  if (!(easy < medium && medium < hard)) {
    throw new Error(`assembleBlocks: mean difficulties easy ${easy}, medium ${medium}, hard ${hard} are not in order`);
  }
  const ordered = (block: TestBlock) => [...placed[block]].sort(byDifficulty).map(i => i.id);
  return { routing: ordered('routing'), easy: ordered('easy'), medium: ordered('medium'), hard: ordered('hard') };
};

export interface RoutingRow {
  readonly score: number;
  readonly theta: number;
  readonly block: Stage2Block;
  readonly information: Readonly<Record<Stage2Block, number>>;
}

/**
 * Cut points by approximate maximum information, with the table they come
 * from. Stops when a block is unreachable or the routing is not monotone.
 */
export const maximumInformationCuts = (
  routingDifficulties: readonly number[],
  stage2Difficulties: Readonly<Record<Stage2Block, readonly number[]>>,
): { cuts: RoutingCuts; table: readonly RoutingRow[] } => {
  const table: RoutingRow[] = [];
  for (let score = 0; score <= routingDifficulties.length; score++) {
    const theta = wleForScore(score, routingDifficulties);
    const information = {
      easy: testInformation(theta, stage2Difficulties.easy),
      medium: testInformation(theta, stage2Difficulties.medium),
      hard: testInformation(theta, stage2Difficulties.hard),
    };
    const block = STAGE2_BLOCKS.reduce((best, b) => (information[b] > information[best] ? b : best));
    table.push({ score, theta, block, information });
  }
  const order = table.map(row => STAGE2_BLOCKS.indexOf(row.block));
  if (order.some((o, i) => i > 0 && o < order[i - 1])) {
    throw new Error('maximumInformationCuts: routing by information is not monotone in the score');
  }
  const first = (block: Stage2Block) => table.findIndex(row => row.block === block);
  const c1 = first('medium');
  const c2 = first('hard');
  if (first('easy') !== 0 || c1 < 0 || c2 < 0) {
    throw new Error('maximumInformationCuts: a stage-2 block is never the most informative, so no score reaches it');
  }
  return { cuts: [c1, c2], table };
};

/** Where the routing block sits in the pool, for the calibration-day report. */
export interface RoutingSpread {
  readonly min: number;
  readonly max: number;
  readonly mean: number;
  /** The pool's quartiles over every item with a difficulty. */
  readonly poolQuartiles: readonly [number, number, number];
  /** Routing items below and above the pool median: both must be at least one. */
  readonly belowMedian: number;
  readonly aboveMedian: number;
}

export interface FrozenDesign {
  readonly design: TwoStageDesign;
  readonly table: readonly RoutingRow[];
  readonly spread: RoutingSpread;
}

const quantile = (sorted: readonly number[], q: number): number => {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  return lo === at ? sorted[lo] : sorted[lo] + (sorted[lo + 1] - sorted[lo]) * (at - lo);
};

/**
 * The post-test's design from the frozen calibration,
 * which `scripts/raschAssemble.ts` writes on calibration day: the blocks by
 * `assembleBlocks`, the cut points by `maximumInformationCuts` over the
 * items with a difficulty, and an id that is the sha-256 of all of it. It
 * stops, with nothing to write, whenever either does, or when the routing
 * block does not reach both sides of the pool's median difficulty.
 */
export const freezeDesign = (calibration: FrozenCalibration): FrozenDesign => {
  const items: CalibratedItem[] = calibration.items.map(i => ({
    id: i.itemId,
    competency: i.competency,
    difficulty: i.status === 'estimated' ? (i.difficulty as number) : i.status,
  }));
  const blocks = assembleBlocks(items);
  const difficulty = new Map(items.map(i => [i.id, i.difficulty]));
  const finite = (ids: readonly string[]) =>
    ids.map(id => difficulty.get(id)).filter((d): d is number => typeof d === 'number');
  const routing = finite(blocks.routing);
  const { cuts, table } = maximumInformationCuts(routing, {
    easy: finite(blocks.easy),
    medium: finite(blocks.medium),
    hard: finite(blocks.hard),
  });

  const pool = finite(items.map(i => i.id)).sort((a, b) => a - b);
  const poolQuartiles = [quantile(pool, 0.25), quantile(pool, 0.5), quantile(pool, 0.75)] as const;
  const spread: RoutingSpread = {
    min: Math.min(...routing),
    max: Math.max(...routing),
    mean: routing.reduce((s, d) => s + d, 0) / routing.length,
    poolQuartiles,
    belowMedian: routing.filter(d => d < poolQuartiles[1]).length,
    aboveMedian: routing.filter(d => d > poolQuartiles[1]).length,
  };
  if (spread.belowMedian === 0 || spread.aboveMedian === 0) {
    throw new Error('freezeDesign: the routing block does not reach both sides of the pool median');
  }

  const unnamed: TwoStageDesign = { schemaVersion: 1, designId: '', calibrationId: calibration.calibrationId, ...blocks, cuts };
  const design: TwoStageDesign = { ...unnamed, designId: designIdOf(unnamed) };
  const problems = twoStageDesignProblems(design);
  if (problems.length > 0) throw new Error(`freezeDesign: ${problems.join('; ')}`);
  return { design, table, spread };
};

/** The id `freezeDesign` gives these blocks and cuts: a published design is held to it. */
export const designIdOf = (design: TwoStageDesign): string =>
  createHash('sha256')
    .update(JSON.stringify({
      calibrationId: design.calibrationId,
      routing: design.routing, easy: design.easy, medium: design.medium, hard: design.hard,
      cuts: design.cuts,
    }))
    .digest('hex')
    .slice(0, 16);

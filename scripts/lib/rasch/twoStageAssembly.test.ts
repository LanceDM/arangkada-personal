import { describe, expect, it } from 'vitest';
import { routeByScore, STAGE2_BLOCKS } from '@/domain/assessment/twoStageDesign';
import type { CalibratedItem } from './twoStageAssembly';
import type { FrozenCalibration } from './anchoredScoring';
import { assembleBlocks, designIdOf, freezeDesign, maximumInformationCuts, meanDifficulty } from './twoStageAssembly';
import { twoStageDesignProblems } from '@/domain/assessment/twoStageDesign';

/**
 * A fixture shaped like the test: 11 competencies × 5 items plus 5 extras
 * (the first five competencies get a sixth). Its difficulties come from a
 * fixed formula. They are a test input for the assembly rules, not data, and
 * no result or parameter is taken from them.
 */
const fixture = (): CalibratedItem[] => {
  const items: CalibratedItem[] = [];
  for (let c = 1; c <= 11; c++) {
    const count = c <= 5 ? 6 : 5;
    for (let k = 0; k < count; k++) {
      const difficulty = -2.4 + ((c * 7 + k * 13) % 23) / 5 + (c % 3) * 0.1;
      items.push({ id: `C${String(c).padStart(2, '0')}-${k + 1}`, competency: `c${String(c).padStart(2, '0')}`, difficulty });
    }
  }
  return items;
};

const competencyOf = (items: readonly CalibratedItem[]) => new Map(items.map(i => [i.id, i.competency]));
const byId = (items: readonly CalibratedItem[]) => new Map(items.map(i => [i.id, i]));

describe('assembling the blocks', () => {
  it('partitions 60 items into four blocks of 15, every block holding every competency', () => {
    const items = fixture();
    const blocks = assembleBlocks(items);
    const all = [...blocks.routing, ...blocks.easy, ...blocks.medium, ...blocks.hard];
    expect(all).toHaveLength(60);
    expect(new Set(all).size).toBe(60);
    const comp = competencyOf(items);
    for (const ids of Object.values(blocks)) {
      expect(ids).toHaveLength(15);
      expect(new Set(ids.map((id: string) => comp.get(id))).size).toBe(11);
    }
  });

  it('orders the stage-2 blocks easy < medium < hard, with the routing block between easy and hard', () => {
    const items = fixture();
    const map = byId(items);
    const blocks = assembleBlocks(items);
    const mean = (ids: readonly string[]) => meanDifficulty(ids.map(id => map.get(id)!));
    expect(mean(blocks.easy)).toBeLessThan(mean(blocks.medium));
    expect(mean(blocks.medium)).toBeLessThan(mean(blocks.hard));
    expect(mean(blocks.routing)).toBeGreaterThan(mean(blocks.easy));
    expect(mean(blocks.routing)).toBeLessThan(mean(blocks.hard));
  });

  it('places each competency’s easiest item in Easy and its hardest in Hard', () => {
    const items = fixture();
    const blocks = assembleBlocks(items);
    for (const competency of new Set(items.map(i => i.competency))) {
      const ranked = items.filter(i => i.competency === competency)
        .sort((a, b) => (a.difficulty as number) - (b.difficulty as number));
      expect(blocks.easy).toContain(ranked[0].id);
      expect(blocks.hard).toContain(ranked[ranked.length - 1].id);
    }
  });

  it('puts an item everyone got right in Easy and one everyone got wrong in Hard, never in Routing', () => {
    const items = fixture().map(i =>
      i.id === 'C01-1' ? { ...i, difficulty: 'all-correct' as const }
        : i.id === 'C02-2' ? { ...i, difficulty: 'all-wrong' as const } : i);
    const blocks = assembleBlocks(items);
    expect(blocks.easy).toContain('C01-1');
    expect(blocks.hard).toContain('C02-2');
  });

  it('is the same whatever order the items arrive in', () => {
    const items = fixture();
    expect(assembleBlocks([...items].reverse())).toEqual(assembleBlocks(items));
  });

  it('stops when a competency cannot fill every block', () => {
    // c07 keeps 3 items; two others take their place, so there are still 60.
    const items = fixture().filter(i => i.id !== 'C07-4' && i.id !== 'C07-5')
      .concat({ id: 'X', competency: 'c01', difficulty: 0 }, { id: 'Y', competency: 'c02', difficulty: 0.5 });
    expect(() => assembleBlocks(items)).toThrow(/c07 has 3 items/);
  });

  it('stops when the routing block would hold an item with no difficulty', () => {
    const items = fixture().map(i => (i.competency === 'c08' ? { ...i, difficulty: 'all-correct' as const } : i));
    expect(() => assembleBlocks(items)).toThrow(/routing block/);
  });
});

describe('cut points by approximate maximum information', () => {
  const designFor = (items: readonly CalibratedItem[]) => {
    const map = byId(items);
    const blocks = assembleBlocks(items);
    const finite = (ids: readonly string[]) =>
      ids.map(id => map.get(id)!.difficulty).filter((d): d is number => typeof d === 'number');
    return {
      blocks,
      result: maximumInformationCuts(finite(blocks.routing), {
        easy: finite(blocks.easy), medium: finite(blocks.medium), hard: finite(blocks.hard),
      }),
    };
  };

  it('gives two cut points every block can be reached by, and routes by them as the table does', () => {
    const { result } = designFor(fixture());
    const [c1, c2] = result.cuts;
    expect(c1).toBeGreaterThanOrEqual(1);
    expect(c2).toBeGreaterThan(c1);
    expect(c2).toBeLessThanOrEqual(15);
    expect(result.table).toHaveLength(16);
    for (const row of result.table) {
      expect(routeByScore(row.score, result.cuts)).toBe(row.block);
      const best = Math.max(...STAGE2_BLOCKS.map(b => row.information[b]));
      expect(row.information[row.block]).toBe(best);
    }
  });

  it('stops when a block is never the most informative', () => {
    const routing = [-1, -0.5, 0, 0.5, 1];
    const same = [-0.2, 0, 0.2];
    expect(() => maximumInformationCuts(routing, { easy: [-2, -1.5, -1], medium: same, hard: same })).toThrow(/no score reaches it/);
  });
});

describe('the frozen design, from the frozen calibration', () => {
  const calibrationOf = (items: readonly CalibratedItem[]): FrozenCalibration => ({
    schemaVersion: 1,
    calibrationId: 'fixture-scale',
    method: 'CML',
    players: 20,
    extremePlayers: 0,
    items: items.map(i => ({
      itemId: i.id,
      competency: i.competency,
      status: typeof i.difficulty === 'number' ? 'estimated' : i.difficulty,
      difficulty: typeof i.difficulty === 'number' ? i.difficulty : null,
      se: typeof i.difficulty === 'number' ? 0.5 : null,
    })),
  });

  it('is the assembly and the cut points, named by the hash of both and of its calibration', () => {
    const items = fixture();
    const { design, table, spread } = freezeDesign(calibrationOf(items));
    expect(twoStageDesignProblems(design)).toEqual([]);
    expect(design.calibrationId).toBe('fixture-scale');
    expect({ routing: design.routing, easy: design.easy, medium: design.medium, hard: design.hard }).toEqual(assembleBlocks(items));
    expect(table.map(r => routeByScore(r.score, design.cuts))).toEqual(table.map(r => r.block));
    expect(designIdOf(design)).toBe(design.designId);
    expect(freezeDesign(calibrationOf([...items].reverse())).design).toEqual(design);
    expect(designIdOf({ ...design, cuts: [design.cuts[0], design.cuts[1] + 1] })).not.toBe(design.designId);
    expect(designIdOf({ ...design, calibrationId: 'another-scale' })).not.toBe(design.designId);
    // The routing block reaches both sides of the pool's median difficulty.
    expect(spread.belowMedian).toBeGreaterThan(0);
    expect(spread.aboveMedian).toBeGreaterThan(0);
    expect(spread.min).toBeLessThan(spread.poolQuartiles[1]);
    expect(spread.max).toBeGreaterThan(spread.poolQuartiles[1]);
  });

  it('keeps an item everyone got right or wrong in its stage-2 block, out of the routing block and the cut points', () => {
    const items = fixture();
    const easiest = [...items].sort((a, b) => (a.difficulty as number) - (b.difficulty as number))[0];
    const hardest = [...items].sort((a, b) => (b.difficulty as number) - (a.difficulty as number))[0];
    const withExtremes = items.map(i =>
      i.id === easiest.id ? { ...i, difficulty: 'all-correct' as const } : i.id === hardest.id ? { ...i, difficulty: 'all-wrong' as const } : i);
    const { design } = freezeDesign(calibrationOf(withExtremes));
    expect(design.easy).toContain(easiest.id);
    expect(design.hard).toContain(hardest.id);
    expect(design.routing).not.toContain(easiest.id);
    expect(design.routing).not.toContain(hardest.id);
    expect(design.easy).toHaveLength(15);
    expect(design.hard).toHaveLength(15);
  });
});

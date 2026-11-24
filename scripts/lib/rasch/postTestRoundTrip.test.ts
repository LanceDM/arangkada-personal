/**
 * A saved post-test reaches the analysis unedited: the
 * pre-tests give the frozen scale, the scale gives the design, each post-test
 * is recorded as the screen records it, read back as Firestore returns it,
 * and goes through `testResponsesCsv` into exactly what `scripts/raschScore.ts`
 * runs, `scoreAnchored(readResponses(csv), calibration, design)`.
 *
 * The answer patterns are a hand-written code fixture, not data: no result
 * is ever computed from them.
 */
import { describe, expect, it } from 'vitest';
import {
  postTestSittingRecord,
  preTestSittingRecord,
  readTestSitting,
  testResponsesCsv,
  testSittingProblems,
  type PresentedItem,
  type TestAnswer,
  type TestSitting,
} from '@/domain/assessment/testResponse';
import { routeByScore, type Stage2Block } from '@/domain/assessment/twoStageDesign';
import { freezeCalibration, scoreAnchored } from './anchoredScoring';
import { readResponses } from './responseCsv';
import { freezeDesign } from './twoStageAssembly';

const PLAYERS = 20;
// 11 competencies × 5, plus one more for the first five: the test's shape.
const items = Array.from({ length: 11 }, (_, c) => c).flatMap(c =>
  Array.from({ length: c < 5 ? 6 : 5 }, (_, k) => ({
    id: `C${String(c + 1).padStart(2, '0')}-${k + 1}`,
    revision: 1,
    competency: `c${String(c + 1).padStart(2, '0')}`,
    correctIndex: (c + k) % 4,
  })));
const byId = new Map(items.map(i => [i.id, i]));
const level = new Map(items.map((item, i) => [item.id, (i * 37) % 60]));

/** Player p gets an item right when the item's level, give or take up to 11, is under their own. */
const right = (p: number, itemId: string, sitting: 'pre' | 'post') => {
  const l = level.get(itemId)!;
  const disorder = ((p * 31 + l * 17 + p * l * 7) % 23) - 11;
  return l + disorder < 6 + p * 3 + (sitting === 'post' ? 6 : 0);
};

const answerFor = (p: number, presented: readonly PresentedItem[], sitting: 'pre' | 'post'): Record<string, TestAnswer> =>
  Object.fromEntries(presented.map(({ item }) => [
    item.id,
    { chosen: right(p, item.id, sitting) ? item.correctIndex : (item.correctIndex + 1) % 4, timeMs: 4_000 },
  ]));

const present = (ids: readonly string[], p: number): PresentedItem[] =>
  ids.map((id, i) => ({ item: byId.get(id)!, choiceOrder: [(i + p) % 4, (i + p + 1) % 4, (i + p + 2) % 4, (i + p + 3) % 4] }));

const code = (p: number) => `P${String(p + 1).padStart(2, '0')}`;

const preSitting = (p: number): TestSitting => {
  const presented = present(items.map(i => i.id), p);
  return preTestSittingRecord({
    sittingId: `${code(p)}-pre`, playerCode: code(p), seed: 100 + p, startedAt: 1, finishedAt: 2,
    presented, answers: answerFor(p, presented, 'pre'),
  });
};

/** What a saved document comes back as: plain JSON, nothing readonly. */
const asStored = (sitting: TestSitting) => JSON.parse(JSON.stringify(sitting)) as Record<string, unknown>;

describe('a saved post-test, in the analysis', () => {
  const pres = Array.from({ length: PLAYERS }, (_, p) => preSitting(p));
  const calibration = freezeCalibration(readResponses(testResponsesCsv(pres.map(s => readTestSitting(asStored(s))!))));
  const { design } = freezeDesign(calibration);

  const postSitting = (p: number): TestSitting => {
    const routingPresented = present(design.routing, p);
    const routingAnswers = answerFor(p, routingPresented, 'post');
    // As the screen does: the block is chosen from the routing answers alone.
    const score = routingPresented.filter(({ item }) => routingAnswers[item.id].chosen === item.correctIndex).length;
    const block: Stage2Block = routeByScore(score, design.cuts);
    const stage2Presented = present(design[block], p);
    return postTestSittingRecord({
      sittingId: `${code(p)}-post`, playerCode: code(p), seed: 500 + p, startedAt: 3, finishedAt: 4, design,
      routingPresented, stage2Presented,
      answers: { ...routingAnswers, ...answerFor(p, stage2Presented, 'post') },
    });
  };
  const posts = Array.from({ length: PLAYERS }, (_, p) => postSitting(p));

  it('reads back from its stored document whole, and agrees with its design', () => {
    for (const sitting of posts) {
      expect(testSittingProblems(sitting, design)).toEqual([]);
      expect(readTestSitting(asStored(sitting))).toEqual(sitting);
    }
    // The fixture reaches more than one block, so the routing is exercised.
    expect(new Set(posts.map(s => s.routing!.block)).size).toBeGreaterThan(1);
  });

  it('becomes the CSV raschScore.ts reads, with the routing re-checked and no hand editing', () => {
    const csv = testResponsesCsv([...pres, ...posts].map(s => readTestSitting(asStored(s))!));
    const rows = readResponses(csv);
    expect(rows.filter(r => r.kind === 'post')).toHaveLength(PLAYERS * 30);
    expect(rows.filter(r => r.kind === 'post').every(r => r.routingCuts?.join('|') === design.cuts.join('|'))).toBe(true);

    const report = scoreAnchored(rows, calibration, design);
    expect(report.designMatchesCalibration).toBe(true);
    expect(report.revisionChanges).toEqual([]);
    expect(report.persons).toHaveLength(PLAYERS);
    expect(report.persons.every(p => p.post !== null)).toBe(true);
    expect(report.routing.map(r => [r.playerCode, r.routingScore, r.routed, r.consistent]))
      .toEqual(posts.map(s => [s.playerCode, s.routing!.score, s.routing!.block, true]));
  });
});

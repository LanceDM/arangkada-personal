/**
 * A saved pre-test reaches calibration day unedited: the
 * document the screen writes, read back as Firestore returns it, goes through
 * `testResponsesCsv` into exactly what `scripts/raschCalibrate.ts` runs,
 * `freezeCalibration(readResponses(csv))`.
 *
 * The answer patterns are a hand-written code fixture, not data: no result
 * is ever computed from them.
 */
import { describe, expect, it } from 'vitest';
import {
  preTestSittingRecord,
  readTestSitting,
  testResponsesCsv,
  testSittingProblems,
  type PresentedItem,
  type TestAnswer,
  type TestSitting,
} from '@/domain/assessment/testResponse';
import { freezeCalibration } from './anchoredScoring';
import { readResponses } from './responseCsv';

const ITEMS = 60;
const PLAYERS = 12;
const competencies = ['road_signs', 'right_of_way', 'parking', 'general_rules'];
const items = Array.from({ length: ITEMS }, (_, i) => ({
  id: `L${1 + (i % 11)}-PH-${String(i + 1).padStart(2, '0')}`,
  revision: 1 + (i % 3),
  competency: competencies[i % competencies.length],
  correctIndex: i % 4,
}));

/** Player p's sitting: its own item order and choice orders, as a seed would give. */
const sittingOf = (p: number): TestSitting => {
  const presented: PresentedItem[] = items
    .map((item, i) => ({ item, at: (i * 7 + p * 13) % ITEMS }))
    .sort((a, b) => a.at - b.at)
    .map(({ item }, i) => ({ item, choiceOrder: [(i + p) % 4, (i + p + 1) % 4, (i + p + 2) % 4, (i + p + 3) % 4] }));
  const answers: Record<string, TestAnswer> = {};
  presented.forEach(({ item }, i) => {
    // The last player's clock ran out with two items left.
    if (p === PLAYERS - 1 && i >= ITEMS - 2) return;
    const right = (i * 5 + p * 3) % 11 < 3 + (p % 6);
    answers[item.id] = { chosen: right ? item.correctIndex : (item.correctIndex + 1) % 4, timeMs: 2_000 + i * 10 };
  });
  const code = `P${String(p + 1).padStart(2, '0')}`;
  return preTestSittingRecord({
    sittingId: `${code}-pre`,
    playerCode: code,
    seed: 1_000 + p,
    startedAt: 10_000,
    finishedAt: 3_000_000,
    presented,
    answers,
  });
};

/** What a saved document comes back as: plain JSON, nothing readonly. */
const asStored = (sitting: TestSitting) => JSON.parse(JSON.stringify(sitting)) as Record<string, unknown>;

describe('a saved pre-test, on calibration day', () => {
  const sittings = Array.from({ length: PLAYERS }, (_, p) => sittingOf(p));

  it('reads back from its stored document whole', () => {
    for (const sitting of sittings) {
      expect(testSittingProblems(sitting)).toEqual([]);
      expect(readTestSitting(asStored(sitting))).toEqual(sitting);
    }
  });

  it('refuses a stored document that is not a sitting', () => {
    const stored = asStored(sittings[0]);
    expect(readTestSitting({ ...stored, schemaVersion: 2 })).toBeNull();
    expect(readTestSitting({ ...stored, seed: '7' })).toBeNull();
    expect(readTestSitting({ ...stored, responses: [{ itemId: 'x' }] })).toBeNull();
    expect(readTestSitting({ ...stored, kind: 'mid' })).toBeNull();
  });

  it('becomes the CSV calibration day reads, with no hand editing', () => {
    const csv = testResponsesCsv(sittings.map(s => readTestSitting(asStored(s))!));
    const rows = readResponses(csv);
    expect(rows).toHaveLength(ITEMS * PLAYERS);
    // The two items the clock took are rows like any other, scored wrong.
    const unanswered = rows.filter(r => !r.answered);
    expect(unanswered.map(r => [r.playerCode, r.correct])).toEqual([['P12', 0], ['P12', 0]]);

    const calibration = freezeCalibration(rows);
    expect(calibration.players).toBe(PLAYERS);
    expect(calibration.items.map(i => i.itemId)).toEqual(items.map(i => i.id).sort());
    expect(calibration.items.every(i => i.competency === items.find(x => x.id === i.itemId)!.competency)).toBe(true);
    expect(calibration.items.some(i => i.status === 'estimated')).toBe(true);
  });
});

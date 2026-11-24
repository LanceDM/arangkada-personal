import { describe, expect, it } from 'vitest';
import type { TwoStageDesign } from '@/domain/assessment/twoStageDesign';
import { freezeCalibration, scoreAnchored } from './anchoredScoring';
import type { ResponseRow } from './responseCsv';
import { kr20, pairedSummary } from './statistics';
import { wleAbility } from './wle';

/**
 * A hand-written fixture: six players, eight items, a 2-item routing block
 * and three 2-item second-stage blocks. Item H is answered right by everyone
 * on the pre-test, so the extreme-score rule applies to it. A test input
 * only: no result or parameter comes from it.
 */
const ITEMS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const PRE: Record<string, string> = {
  P01: '10110001',
  P02: '11101001',
  P03: '01110101',
  P04: '10011111',
  P05: '00100011',
  P06: '11111011',
};
const design: TwoStageDesign = {
  schemaVersion: 1, designId: 'fixture', calibrationId: 'not-this-scale', routing: ['A', 'B'], easy: ['C', 'D'], medium: ['E', 'F'], hard: ['G', 'H'], cuts: [1, 2],
};
// Routing answers (A, B), then the routed block's two answers.
const POST: Record<string, [string, 'easy' | 'medium' | 'hard', string]> = {
  P01: ['11', 'hard', '11'],
  P02: ['10', 'medium', '10'],
  P03: ['00', 'easy', '11'],
  P04: ['11', 'hard', '11'],
  P05: ['01', 'medium', '01'],
  P06: ['11', 'hard', '01'],
};

const row = (playerCode: string, kind: 'pre' | 'post', itemId: string, correct: string, extra: Partial<ResponseRow> = {}): ResponseRow => ({
  playerCode, kind, itemId, revision: 1, competency: `c-${itemId}`, stage: kind === 'pre' ? 'pre' : 'routing', block: '',
  answered: true, correct: correct === '1' ? 1 : 0, routingScore: null, routedBlock: '', routingCuts: null, ...extra,
});

const rows = (): ResponseRow[] => [
  ...Object.entries(PRE).flatMap(([p, answers]) => ITEMS.map((item, i) => row(p, 'pre', item, answers[i]))),
  ...Object.entries(POST).flatMap(([p, [routingAnswers, block, blockAnswers]]) => {
    const score = [...routingAnswers].filter(c => c === '1').length;
    const shared = { routingScore: score, routedBlock: block, routingCuts: design.cuts };
    return [
      ...design.routing.map((item, i) => row(p, 'post', item, routingAnswers[i], { ...shared, block: 'routing' })),
      ...design[block].map((item, i) => row(p, 'post', item, blockAnswers[i], { ...shared, stage: 'stage2', block })),
    ];
  }),
];

describe('calibration day: freezing the CML difficulties', () => {
  it('estimates every item but the one everyone got right, and names the scale by its hash', () => {
    const calibration = freezeCalibration(rows());
    const h = calibration.items.find(i => i.itemId === 'H')!;
    expect(h).toMatchObject({ status: 'all-correct', difficulty: null, se: null });
    const scale = calibration.items.filter(i => i.status === 'estimated');
    expect(scale).toHaveLength(7);
    expect(scale.reduce((s, i) => s + (i.difficulty as number), 0)).toBeCloseTo(0, 9);
    expect(calibration.calibrationId).toMatch(/^[0-9a-f]{16}$/);
    expect(freezeCalibration(rows()).calibrationId).toBe(calibration.calibrationId);
    expect(calibration).toMatchObject({ players: 6, extremePlayers: 0, method: 'CML' });
  });
});

describe('anchored scoring at the frozen difficulties', () => {
  const calibration = freezeCalibration(rows());
  const scale = calibration.items.filter(i => i.status === 'estimated');
  const b = scale.map(i => i.difficulty as number);
  const report = scoreAnchored(rows(), calibration, design);

  it('scores both sittings by WLE on the same scale items, leaving the extreme item out of both', () => {
    expect(report.scaleItems).toBe(7);
    for (const person of report.persons) {
      const pre = scale.map(item => Number(PRE[person.playerCode][ITEMS.indexOf(item.itemId)]) as 0 | 1);
      expect(person.pre.theta).toBeCloseTo(wleAbility(pre, b).theta, 12);
      expect(person.pre.items).toBe(7);
      // H is in the hard block but never scored: a hard-routed player has 3 scored post items.
      const routed = POST[person.playerCode][1];
      expect(person.post!.items).toBe(routed === 'hard' ? 3 : 4);
    }
  });

  it('gives each gain its own SE, and the group its paired test', () => {
    const gains = report.persons.map(p => p.gain!);
    report.persons.forEach(p => {
      expect(p.gain).toBeCloseTo(p.post!.theta - p.pre.theta, 12);
      expect(p.gainSe).toBeCloseTo(Math.sqrt(p.pre.se ** 2 + p.post!.se ** 2), 12);
    });
    const expected = pairedSummary(gains);
    expect(report.gain!.t).toBeCloseTo(expected.t, 12);
    expect(report.gain!.dz).toBeCloseTo(expected.dz, 12);
    expect(report.pre.rmse).toBeCloseTo(Math.sqrt(report.persons.reduce((s, p) => s + p.pre.se ** 2, 0) / 6), 12);
  });

  it('reports every item, the extreme one included, with KR-20 on the scored pre-test', () => {
    const h = report.items.find(i => i.itemId === 'H')!;
    expect(h).toMatchObject({ status: 'all-correct', pctCorrectPre: 100, nPost: 3, infit: null, postResidual: null });
    expect(report.items.find(i => i.itemId === 'G')!.nPost).toBe(3);
    const matrix = Object.keys(PRE).sort().map(p => scale.map(item => Number(PRE[p][ITEMS.indexOf(item.itemId)]) as 0 | 1));
    expect(report.kr20Pre).toBeCloseTo(kr20(matrix), 12);
  });

  it('checks each routing against the block most informative at the final θ_post', () => {
    expect(report.routing.map(r => r.routed)).toEqual(['hard', 'medium', 'easy', 'hard', 'medium', 'hard']);
    report.routing.forEach(r => expect(r.mostInformative).not.toBeNull());
  });

  it('re-checks each recorded routing against its answers, its cut points and the design', () => {
    expect(report.routing.every(r => r.consistent)).toBe(true);
    const tampered = rows().map(r => (r.playerCode === 'P02' && r.kind === 'post' ? { ...r, routedBlock: 'hard' } : r));
    expect(scoreAnchored(tampered, calibration, design).routing.find(r => r.playerCode === 'P02')!.consistent).toBe(false);
    const otherCuts = { ...design, cuts: [1, 3] as const };
    expect(scoreAnchored(rows(), calibration, otherCuts).routing.every(r => !r.consistent)).toBe(true);
    expect(report.designMatchesCalibration).toBe(false);
    expect(scoreAnchored(rows(), calibration, { ...design, calibrationId: calibration.calibrationId }).designMatchesCalibration).toBe(true);
  });

  it('reports a post-test answer to an item at another revision than the pre-test', () => {
    expect(report.revisionChanges).toEqual([]);
    const edited = rows().map(r => (r.playerCode === 'P01' && r.kind === 'post' && r.itemId === 'A' ? { ...r, revision: 2 } : r));
    expect(scoreAnchored(edited, calibration, design).revisionChanges).toEqual([{ playerCode: 'P01', itemId: 'A', pre: 1, post: 2 }]);
  });

  it('scores unanswered items as wrong, and beside that as not given, never in its place', () => {
    const left = rows().map(r => (r.playerCode === 'P01' && r.kind === 'pre' && r.itemId === 'A' ? { ...r, answered: false, correct: 0 as const } : r));
    const scored = scoreAnchored(left, calibration, design);
    const p01 = scored.persons.find(p => p.playerCode === 'P01')!;
    expect(p01.unanswered).toEqual({ pre: 1, post: 0 });
    // The primary θ counts A as a wrong answer; the sensitivity one does not ask it.
    expect(p01.pre.items).toBe(p01.answeredOnly.pre!.items + 1);
    expect(p01.answeredOnly.gain).not.toBe(p01.gain);
    expect(scored.items.find(i => i.itemId === 'A')!.unansweredPre).toBe(1);
    expect(scored.gainAnsweredOnly).not.toBeNull();
    // With nothing left unanswered the two agree.
    report.persons.forEach(p => {
      expect(p.answeredOnly.pre!.theta).toBe(p.pre.theta);
      expect(p.answeredOnly.gain).toBe(p.gain);
    });
  });

  it('refuses a post-test with no pre-test', () => {
    expect(() => scoreAnchored([...rows(), row('P09', 'post', 'A', '1', { routingScore: 1, routedBlock: 'medium' })], calibration))
      .toThrow(/P09 has no pre-test/);
  });
});

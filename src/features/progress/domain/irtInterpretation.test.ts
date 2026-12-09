import { describe, expect, it } from 'vitest';
import type { LearnerIrtDoc } from '@/domain/assessment/learnerIrt';
import { bandOf, bandScalePosition, changeText, expectedShare, interpretLearnerIrt, raschP } from './irtInterpretation';

const doc = (over: Partial<LearnerIrtDoc> = {}): LearnerIrtDoc => ({
  schemaVersion: 1,
  source: 'publishLearnerIrt',
  generatedAt: 2000,
  reportGeneratedAt: 1000,
  calibrationId: 'cal-1',
  pre: { theta: 2, se: 0.37, score: 48, items: 59 },
  post: { theta: 1.74, se: 0.43, score: 20, items: 30 },
  gain: { value: -0.26, se: 0.57, beyondError: false },
  difficulties: {
    road_signs: [-2, -1.5, -1],
    traffic_signals: [-0.5, 0, 0.5],
    speed_control: [1.5, 2, 2.5],
    parking: [2.5, 3],
  },
  ...over,
});

describe('the IRT interpretation', () => {
  it('uses the Rasch probability', () => {
    expect(raschP(0, 0)).toBeCloseTo(0.5);
    expect(raschP(1, 0)).toBeCloseTo(0.7311, 4);
    expect(expectedShare(0, [-1, 1])).toBeCloseTo(0.5);
  });

  it('bands the expected share at the mastery cutoffs and the pass mark', () => {
    expect(bandOf(0.49)).toBe('beginning');
    expect(bandOf(0.5)).toBe('developing');
    expect(bandOf(0.79)).toBe('developing');
    expect(bandOf(0.8)).toBe('proficient');
    expect(bandOf(0.89)).toBe('proficient');
    expect(bandOf(0.9)).toBe('advanced');
  });

  it('gives a level before and after, each with its 95% range', () => {
    const irt = interpretLearnerIrt(doc())!;
    expect(irt.before.thetaLow).toBeCloseTo(2 - 1.96 * 0.37);
    expect(irt.before.thetaHigh).toBeCloseTo(2 + 1.96 * 0.37);
    expect(irt.after!.shareLow).toBeLessThan(irt.after!.share);
    expect(irt.after!.shareHigh).toBeGreaterThan(irt.after!.share);
    expect(irt.latest).toBe('post');
  });

  it('calls a change real only when the analysis found it beyond its error', () => {
    expect(interpretLearnerIrt(doc())!.change).toBe('no-measurable-change');
    expect(interpretLearnerIrt(doc({ gain: { value: 0.9, se: 0.3, beyondError: true } }))!.change).toBe('improved');
    expect(interpretLearnerIrt(doc({ gain: { value: -0.9, se: 0.3, beyondError: true } }))!.change).toBe('dropped');
    expect(interpretLearnerIrt(doc({ post: null, gain: null }))!.change).toBeNull();
  });

  it('reads the competencies at the latest estimate: easy questions are strengths, hard ones next challenges', () => {
    const irt = interpretLearnerIrt(doc())!;
    expect(irt.strengths.map(c => c.competency)).toEqual(['road_signs']);
    // About 84% expected correct: neither a strength nor a challenge.
    expect(irt.competencies.find(c => c.competency === 'traffic_signals')!.standing).toBe('between');
    // Hardest first.
    expect(irt.challenges.map(c => c.competency)).toEqual(['parking', 'speed_control']);
    const pre = interpretLearnerIrt(doc({ post: null, gain: null }))!;
    expect(pre.latest).toBe('pre');
    expect(pre.competencies.find(c => c.competency === 'speed_control')!.share).toBeCloseTo(expectedShare(2, [1.5, 2, 2.5]));
  });

  it('places the latest estimate against the pass mark, range included', () => {
    expect(interpretLearnerIrt(doc({ post: { theta: 6, se: 0.2, score: 30, items: 30 } }))!.passCheck).toBe('clearly-above');
    expect(interpretLearnerIrt(doc({ post: { theta: -3, se: 0.2, score: 2, items: 30 } }))!.passCheck).toBe('clearly-below');
  });

  it('has nothing to say without a calibrated item', () => {
    expect(interpretLearnerIrt(doc({ difficulties: {} }))).toBeNull();
  });
});

describe('the IRT interpretation, in words and on the scale', () => {
  it('says why a flat result is common only when the start was already high', () => {
    const high = interpretLearnerIrt(doc({ pre: { theta: 4, se: 0.5, score: 55, items: 59 }, post: { theta: 3.8, se: 0.5, score: 28, items: 30 } }))!;
    expect(['proficient', 'advanced']).toContain(high.before.band);
    expect(changeText(high)).toMatch(/common when the starting level is already high/);
    const low = interpretLearnerIrt(doc({ pre: { theta: -1, se: 0.3, score: 20, items: 59 }, post: { theta: -0.8, se: 0.3, score: 10, items: 30 } }))!;
    expect(changeText(low)).toBe('No measurable change: the difference is within the test’s margin of error.');
  });

  it('gives each band a quarter of the scale', () => {
    expect(bandScalePosition(0)).toBe(0);
    expect(bandScalePosition(0.5)).toBeCloseTo(0.25);
    expect(bandScalePosition(0.65)).toBeCloseTo(0.375);
    expect(bandScalePosition(0.8)).toBeCloseTo(0.5);
    expect(bandScalePosition(0.9)).toBeCloseTo(0.75);
    expect(bandScalePosition(1.2)).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import type { IrtItemRow, IrtPersonRow } from './irtReport';
import { learnerIrtOf, learnerIrtPath, readLearnerIrt } from './learnerIrt';

const item = (itemId: string, competency: string, difficulty: number | null, status: IrtItemRow['status'] = 'estimated'): IrtItemRow => ({
  itemId,
  competency,
  status,
  difficulty,
  se: null,
  infit: null,
  outfit: null,
  pctCorrectPre: null,
  nPre: 0,
  pctCorrectPost: null,
  nPost: 0,
  postResidual: null,
  block: null,
});

const person = (over: Partial<IrtPersonRow> = {}): IrtPersonRow => ({
  playerCode: 'P-0001',
  thetaPre: 2,
  sePre: 0.37,
  scorePre: 48,
  itemsPre: 59,
  thetaPost: 1.74,
  sePost: 0.43,
  scorePost: 20,
  itemsPost: 30,
  gain: -0.26,
  gainSe: 0.57,
  gainBeyondError: false,
  ...over,
});

const report = {
  generatedAt: 1000,
  calibrationId: 'cal-1',
  items: [
    item('T-RS-01', 'road_signs', 0.123456),
    item('T-RS-02', 'road_signs', -1),
    item('T-SC-01', 'speed_control', 1.5),
    item('T-SC-02', 'speed_control', null, 'all-correct'),
  ],
};

describe("a learner's IRT result", () => {
  it('keeps the calibrated difficulties per competency, without item ids or the study code', () => {
    const doc = learnerIrtOf(report, person(), 2000);
    expect(doc.difficulties).toEqual({ road_signs: [-1, 0.1235], speed_control: [1.5] });
    expect(JSON.stringify(doc)).not.toMatch(/T-RS|T-SC|P-0001/);
    expect(doc).toMatchObject({ generatedAt: 2000, reportGeneratedAt: 1000, calibrationId: 'cal-1' });
  });

  it("copies the report's estimates and its own verdict on the gain", () => {
    const doc = learnerIrtOf(report, person(), 2000);
    expect(doc.pre).toEqual({ theta: 2, se: 0.37, score: 48, items: 59 });
    expect(doc.post).toEqual({ theta: 1.74, se: 0.43, score: 20, items: 30 });
    expect(doc.gain).toEqual({ value: -0.26, se: 0.57, beyondError: false });
  });

  it('has no post-test and no gain before the post-test is scored', () => {
    const doc = learnerIrtOf(report, person({ thetaPost: null, sePost: null, scorePost: null, itemsPost: null, gain: null, gainSe: null, gainBeyondError: null }), 2000);
    expect(doc.post).toBeNull();
    expect(doc.gain).toBeNull();
  });

  it('reads back what it writes, and nothing else', () => {
    const doc = learnerIrtOf(report, person(), 2000);
    expect(readLearnerIrt(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    expect(readLearnerIrt({ ...doc, source: 'someone-else' })).toBeNull();
    expect(readLearnerIrt({ ...doc, pre: { theta: 'x' } })).toBeNull();
    expect(readLearnerIrt({ ...doc, difficulties: { road_signs: ['a'] } })).toBeNull();
    expect(readLearnerIrt(null)).toBeNull();
  });

  it("lives under the learner's own account", () => {
    expect(learnerIrtPath('abc')).toBe('users/abc/irtResult/summary');
  });
});

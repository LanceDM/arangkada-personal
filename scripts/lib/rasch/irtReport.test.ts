/**
 * The IRT section's report carries exactly what the analysis scripts compute
 *: `scoreAnchored`'s numbers, which `raschScore.ts`
 * writes, the routing table `raschAssemble.ts` writes, and the blocks'
 * information from the model's own function.
 *
 * The answer patterns are a hand-written code fixture, not data: no result
 * is ever computed from them.
 */
import { describe, expect, it } from 'vitest';
import { readIrtReport } from '@/domain/assessment/irtReport';
import {
  postTestSittingRecord,
  preTestSittingRecord,
  testResponsesCsv,
  type PresentedItem,
  type TestAnswer,
  type TestSitting,
} from '@/domain/assessment/testResponse';
import { routeByScore } from '@/domain/assessment/twoStageDesign';
import { freezeCalibration, scoreAnchored } from './anchoredScoring';
import { CURVE_GRID, irtPublishRefusals, irtReportOf } from './irtReport';
import { testInformation } from './raschModel';
import { readResponses } from './responseCsv';
import { freezeDesign } from './twoStageAssembly';

const PLAYERS = 20;
const items = Array.from({ length: 11 }, (_, c) => c).flatMap(c =>
  Array.from({ length: c < 5 ? 6 : 5 }, (_, k) => ({
    id: `C${String(c + 1).padStart(2, '0')}-${k + 1}`,
    revision: 1,
    competency: `c${String(c + 1).padStart(2, '0')}`,
    correctIndex: (c + k) % 4,
  })));
const byId = new Map(items.map(i => [i.id, i]));
const level = new Map(items.map((item, i) => [item.id, (i * 37) % 60]));
const right = (p: number, itemId: string, post: boolean) => {
  const l = level.get(itemId)!;
  return l + ((p * 31 + l * 17 + p * l * 7) % 23) - 11 < 6 + p * 3 + (post ? 6 : 0);
};
const answers = (p: number, presented: readonly PresentedItem[], post: boolean): Record<string, TestAnswer> =>
  Object.fromEntries(presented.map(({ item }) => [
    item.id, { chosen: right(p, item.id, post) ? item.correctIndex : (item.correctIndex + 1) % 4, timeMs: 4_000 },
  ]));
const present = (ids: readonly string[]): PresentedItem[] => ids.map(id => ({ item: byId.get(id)!, choiceOrder: [0, 1, 2, 3] }));
const code = (p: number) => `P-${String(p + 1).padStart(4, '0')}`;

const pres: TestSitting[] = Array.from({ length: PLAYERS }, (_, p) => {
  const presented = present(items.map(i => i.id));
  return preTestSittingRecord({
    sittingId: `${code(p)}-pre`, playerCode: code(p), seed: p, startedAt: 1, finishedAt: 2, presented, answers: answers(p, presented, false),
  });
});
const calibration = freezeCalibration(readResponses(testResponsesCsv(pres)));
const { design, table } = freezeDesign(calibration);
const posts: TestSitting[] = Array.from({ length: PLAYERS }, (_, p) => {
  const routingPresented = present(design.routing);
  const routingAnswers = answers(p, routingPresented, true);
  const score = routingPresented.filter(({ item }) => routingAnswers[item.id].chosen === item.correctIndex).length;
  const stage2Presented = present(design[routeByScore(score, design.cuts)]);
  return postTestSittingRecord({
    sittingId: `${code(p)}-post`, playerCode: code(p), seed: 50 + p, startedAt: 3, finishedAt: 4, design,
    routingPresented, stage2Presented, answers: { ...routingAnswers, ...answers(p, stage2Presented, true) },
  });
});
const rows = readResponses(testResponsesCsv([...pres, ...posts]));

describe('the IRT report', () => {
  it("holds scoreAnchored's numbers, the ones raschScore.ts writes", () => {
    const report = irtReportOf(rows, calibration, design, 7);
    const scored = scoreAnchored(rows, calibration, design);
    expect(report.calibrationId).toBe(calibration.calibrationId);
    expect(report.designId).toBe(design.designId);
    expect(report.cuts).toEqual(design.cuts);
    expect(report.kr20Pre).toBe(scored.kr20Pre);
    expect(report.items.map(i => [i.itemId, i.difficulty, i.se, i.infit, i.outfit, i.pctCorrectPre, i.pctCorrectPost]))
      .toEqual(scored.items.map(i => [i.itemId, i.difficulty, i.se, i.infit, i.outfit, i.pctCorrectPre, i.pctCorrectPost]));
    expect(report.persons.map(p => [p.playerCode, p.thetaPre, p.sePre, p.thetaPost, p.gain, p.gainSe]))
      .toEqual(scored.persons.map(p => [p.playerCode, p.pre.theta, p.pre.se, p.post?.theta ?? null, p.gain, p.gainSe]));
    expect(report.gain?.dz).toBe(scored.gain?.dz);
    expect(report.routing.every(r => r.consistent)).toBe(true);
    expect(report.cohorts).toEqual({ study: PLAYERS });
    expect(report.placeholder).toBe(false);
  });

  it("carries raschAssemble.ts's routing table and each block's information curve", () => {
    const report = irtReportOf(rows, calibration, design, 7);
    expect(report.routingTable).toEqual(table.map(r => ({ ...r, information: { ...r.information } })));
    const b = new Map(calibration.items.map(i => [i.itemId, i.difficulty]));
    const at = CURVE_GRID.indexOf(0.5);
    const hard = design.hard.map(id => b.get(id)).filter((d): d is number => typeof d === 'number');
    expect(report.curves!.hard[at]).toBe(testInformation(0.5, hard));
    expect(report.curves!.theta).toHaveLength(81);
    expect(report.items.filter(i => i.block === 'routing')).toHaveLength(design.routing.length);
  });

  it('works on calibration day, on the pre-tests alone and without a design', () => {
    const report = irtReportOf(rows.filter(r => r.kind === 'pre'), calibration, undefined, 7);
    expect(report.post).toBeNull();
    expect(report.gain).toBeNull();
    expect(report.routingTable).toBeNull();
    expect(report.persons.every(p => p.thetaPost === null)).toBe(true);
  });

  it('survives the trip through JSON as Firestore keeps it, with no NaN left', () => {
    const report = irtReportOf(rows, calibration, design, 7);
    const stored = JSON.parse(JSON.stringify(report)) as unknown;
    expect(readIrtReport(stored)).toEqual(report);
    expect(JSON.stringify(report)).not.toMatch(/NaN|Infinity/);
  });

  it('refuses a design from another calibration, and placeholders off the emulators', () => {
    expect(() => irtReportOf(rows, calibration, { ...design, calibrationId: 'other' }, 7)).toThrow(/calibration/);
    expect(() => irtReportOf(rows, calibration, { ...design, designId: 'other' }, 7)).toThrow(/not the one/);
    const report = irtReportOf(rows, calibration, design, 7);
    const placeholder = { ...report, placeholder: true };
    expect(irtPublishRefusals(placeholder, { projectId: 'arangkada', emulator: false })).toHaveLength(1);
    expect(irtPublishRefusals(placeholder, { projectId: 'demo-arangkada', emulator: true })).toEqual([]);
    expect(irtPublishRefusals({ ...report, cohorts: { other: 2 } }, { projectId: undefined, emulator: false })).toHaveLength(1);
  });
});

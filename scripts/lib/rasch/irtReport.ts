import type {
  IrtCohort,
  IrtInformationCurves,
  IrtReportDoc,
  IrtSittingSummary,
} from '@/domain/assessment/irtReport';
import { irtCohortOfCode, IRT_REPORT_SCHEMA_VERSION } from '@/domain/assessment/irtReport';
import type { TestBlock, TwoStageDesign } from '@/domain/assessment/twoStageDesign';
import { STAGE2_BLOCKS } from '@/domain/assessment/twoStageDesign';
import type { FrozenCalibration, SittingSummary } from './anchoredScoring';
import { scoreAnchored } from './anchoredScoring';
import { testInformation } from './raschModel';
import type { ResponseRow } from './responseCsv';
import { freezeDesign } from './twoStageAssembly';

/**
 * The IRT section's report, built from exactly what the
 * analysis scripts compute: `scoreAnchored` (what `raschScore.ts` writes),
 * and, with a design, `freezeDesign`'s routing table (what `raschAssemble.ts`
 * writes beside the design) and each block's test information on a grid.
 * Nothing here estimates anything of its own.
 */

/** θ from −4 to 4 logits in steps of 0.1: the width of the Wright map's axis. */
export const CURVE_GRID: readonly number[] = Array.from({ length: 81 }, (_, i) => Math.round((-4 + i * 0.1) * 10) / 10);

/** A number Firestore and JSON keep as it is: NaN and ±∞ become null. */
const finite = (x: number | null | undefined): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

const summary = (s: SittingSummary): IrtSittingSummary => ({ n: s.n, rmse: finite(s.rmse), reliability: finite(s.reliability) });

const isPlaceholder = (id: string) => id.startsWith('PH-');

export const irtReportOf = (
  rows: readonly ResponseRow[],
  calibration: FrozenCalibration,
  design: TwoStageDesign | undefined,
  generatedAt: number,
): IrtReportDoc => {
  if (design && design.calibrationId !== calibration.calibrationId) {
    throw new Error(`design ${design.designId} was built from calibration ${design.calibrationId}, not ${calibration.calibrationId}`);
  }
  const report = scoreAnchored(rows, calibration, design);

  let routingTable: IrtReportDoc['routingTable'] = null;
  let curves: IrtInformationCurves | null = null;
  const blockOf = new Map<string, TestBlock>();
  if (design) {
    const rebuilt = freezeDesign(calibration);
    if (rebuilt.design.designId !== design.designId) {
      throw new Error(`design ${design.designId} is not the one calibration ${calibration.calibrationId} gives (${rebuilt.design.designId})`);
    }
    routingTable = rebuilt.table.map(r => ({ score: r.score, theta: r.theta, block: r.block, information: { ...r.information } }));
    const difficulty = new Map(calibration.items.filter(i => i.status === 'estimated').map(i => [i.itemId, i.difficulty as number]));
    const curve = (ids: readonly string[]) => {
      const b = ids.map(id => difficulty.get(id)).filter((d): d is number => d !== undefined);
      return CURVE_GRID.map(theta => testInformation(theta, b));
    };
    curves = {
      theta: CURVE_GRID,
      routing: curve(design.routing),
      easy: curve(design.easy),
      medium: curve(design.medium),
      hard: curve(design.hard),
    };
    for (const block of ['routing', ...STAGE2_BLOCKS] as const) for (const id of design[block]) blockOf.set(id, block);
  }

  const cohorts: Partial<Record<IrtCohort, number>> = {};
  for (const p of report.persons) {
    const cohort = irtCohortOfCode(p.playerCode);
    cohorts[cohort] = (cohorts[cohort] ?? 0) + 1;
  }

  return {
    schemaVersion: IRT_REPORT_SCHEMA_VERSION,
    generatedAt,
    placeholder: calibration.items.some(i => isPlaceholder(i.itemId)) || report.persons.some(p => isPlaceholder(p.playerCode)),
    calibrationId: calibration.calibrationId,
    method: calibration.method,
    calibrationPlayers: calibration.players,
    extremePlayers: calibration.extremePlayers,
    scaleItems: report.scaleItems,
    designId: design?.designId ?? null,
    cuts: design ? [design.cuts[0], design.cuts[1]] : null,
    designMatchesCalibration: report.designMatchesCalibration,
    cohorts,
    items: report.items.map(i => ({
      itemId: i.itemId,
      competency: i.competency,
      status: i.status,
      difficulty: finite(i.difficulty),
      se: finite(i.se),
      infit: finite(i.infit),
      outfit: finite(i.outfit),
      pctCorrectPre: finite(i.pctCorrectPre),
      nPre: i.nPre,
      pctCorrectPost: finite(i.pctCorrectPost),
      nPost: i.nPost,
      postResidual: finite(i.postResidual),
      block: blockOf.get(i.itemId) ?? null,
    })),
    kr20Pre: finite(report.kr20Pre),
    pre: summary(report.pre),
    post: report.post ? summary(report.post) : null,
    gain: report.gain
      ? {
          n: report.gain.n, mean: report.gain.mean, sd: report.gain.sd, se: report.gain.se,
          meanCi: [report.gain.meanCi[0], report.gain.meanCi[1]],
          t: report.gain.t, df: report.gain.df, p: report.gain.p, dz: report.gain.dz,
          dzCi: [report.gain.dzCi[0], report.gain.dzCi[1]],
          beyondError: report.gain.beyondError,
        }
      : null,
    persons: report.persons.map(p => ({
      playerCode: p.playerCode,
      thetaPre: p.pre.theta, sePre: p.pre.se, scorePre: p.pre.score, itemsPre: p.pre.items,
      thetaPost: p.post?.theta ?? null, sePost: p.post?.se ?? null, scorePost: p.post?.score ?? null, itemsPost: p.post?.items ?? null,
      gain: p.gain, gainSe: p.gainSe, gainBeyondError: p.gainBeyondError,
    })),
    routing: report.routing.map(r => ({
      playerCode: r.playerCode, routingScore: r.routingScore, routed: r.routed, consistent: r.consistent, mostInformative: r.mostInformative,
    })),
    revisionChanges: report.revisionChanges.length,
    routingTable,
    curves,
  };
};

/** Why the report may not be published to this project, if anything. */
export const irtPublishRefusals = (report: IrtReportDoc, target: { projectId: string | undefined; emulator: boolean }): string[] => {
  const problems: string[] = [];
  if (report.placeholder && !(target.emulator && target.projectId === 'demo-arangkada')) {
    problems.push('the report holds PH- placeholders, which go only to the emulators (--project demo-arangkada)');
  }
  if (report.designMatchesCalibration === false) problems.push('the design was not built from this calibration');
  if ((report.cohorts.other ?? 0) > 0) problems.push(`${report.cohorts.other} response code(s) are not participant codes`);
  return problems;
};

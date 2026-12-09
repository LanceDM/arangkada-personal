/**
 * What a learner's IRT result means, in words they can use.
 *
 * Read from their `LearnerIrtDoc` (the published Rasch analysis, reshaped):
 *  - a level before and after the course, from the share of the study's test
 *    questions they would be expected to answer correctly at their θ;
 *  - whether the change is real: only when the analysis found it larger than
 *    its own margin of error;
 *  - a 95% range around each estimate, θ ± 1.96·SE, shown as shares too;
 *  - per competency, the share of that competency's test questions expected
 *    correct at their latest θ: strengths and next challenges.
 *
 * The Rasch model gives one ability for the whole test, so the per-competency
 * shares come from how hard each competency's questions are for someone at
 * that ability. They say where to study next, not a separate ability per
 * competency (BKT tracks that).
 *
 * Pure: no I/O.
 */
import type { DrivingCompetency } from '@/domain/learner/competency';
import { COMPETENCIES, getCompetencyLabel } from '@/domain/learner/profile';
import { MASTERY_CUTOFFS } from '@/domain/competencyRouting/mastery';
import type { LearnerIrtDoc, LearnerIrtSitting } from '@/domain/assessment/learnerIrt';

export type IrtBand = 'beginning' | 'developing' | 'proficient' | 'advanced';

/**
 * Band cutoffs on the expected share correct. 50% and 80% are the mastery
 * levels' own cutoffs (competencyRouting/mastery); 80% is also the mock
 * exam's pass ratio (`PASS_RATIO`, mock-exam/domain/grading), so Proficient
 * means at or above the pass mark. Change one, check the other.
 */
export const IRT_BAND_CUTOFFS = {
  developing: MASTERY_CUTOFFS.developing,
  proficient: MASTERY_CUTOFFS.connecting,
  advanced: 0.9,
} as const;

/** A competency whose questions the learner would answer at least this often is a strength. */
export const STRENGTH_AT = 0.85;
/** Below this, a competency is a next challenge. */
export const CHALLENGE_BELOW = 0.7;

/** A share as a whole percent, rounded down so that a share just under a cutoff never reads as the cutoff. */
export const sharePercent = (x: number) => `${Math.floor(x * 100 + 1e-9)}%`;
const pct = sharePercent;
const PASS = pct(IRT_BAND_CUTOFFS.proficient);

export const BAND_TEXT: Record<IrtBand, { label: string; meaning: string }> = {
  beginning: { label: 'Beginning', meaning: `under ${pct(IRT_BAND_CUTOFFS.developing)} of the questions expected correct` },
  developing: { label: 'Developing', meaning: `${pct(IRT_BAND_CUTOFFS.developing)} or more expected correct, but below the ${PASS} pass mark` },
  proficient: { label: 'Proficient', meaning: `at or above the ${PASS} pass mark` },
  advanced: { label: 'Advanced', meaning: `${pct(IRT_BAND_CUTOFFS.advanced)} or more expected correct` },
};

export const IRT_BANDS: readonly IrtBand[] = ['beginning', 'developing', 'proficient', 'advanced'];

export const bandOf = (share: number): IrtBand =>
  share < IRT_BAND_CUTOFFS.developing
    ? 'beginning'
    : share < IRT_BAND_CUTOFFS.proficient
      ? 'developing'
      : share < IRT_BAND_CUTOFFS.advanced
        ? 'proficient'
        : 'advanced';

/** The Rasch probability of a correct answer: ability θ, difficulty b, in logits. */
export const raschP = (theta: number, b: number): number => 1 / (1 + Math.exp(-(theta - b)));

/** The share of these items a person at θ would be expected to answer correctly. */
export const expectedShare = (theta: number, difficulties: readonly number[]): number =>
  difficulties.length ? difficulties.reduce((s, b) => s + raschP(theta, b), 0) / difficulties.length : Number.NaN;

const Z95 = 1.96;

export interface IrtLevel {
  theta: number;
  se: number;
  /** θ ± 1.96·SE. */
  thetaLow: number;
  thetaHigh: number;
  /** Expected share correct on all the study's test questions, at θ and at each end of the range. */
  share: number;
  shareLow: number;
  shareHigh: number;
  band: IrtBand;
  bandLow: IrtBand;
  bandHigh: IrtBand;
  /** Raw score on the sitting. */
  score: number;
  items: number;
}

export type IrtChange = 'improved' | 'dropped' | 'no-measurable-change';

export type CompetencyStanding = 'strength' | 'challenge' | 'between';

export interface CompetencyIrt {
  competency: DrivingCompetency;
  label: string;
  /** Expected share correct on this competency's test questions, at the latest θ. */
  share: number;
  /** How many calibrated questions it has. */
  items: number;
  standing: CompetencyStanding;
}

export interface IrtInterpretation {
  before: IrtLevel;
  after: IrtLevel | null;
  /** Which estimate the competencies and the pass-mark check read: the post-test's when there is one. */
  latest: 'pre' | 'post';
  change: IrtChange | null;
  gain: { value: number; se: number } | null;
  /** The pass mark the expected share is compared with. */
  passAt: number;
  /** Where the latest estimate sits against the pass mark, its range included. */
  passCheck: 'clearly-above' | 'at-or-above' | 'below' | 'clearly-below';
  competencies: CompetencyIrt[];
  strengths: CompetencyIrt[];
  challenges: CompetencyIrt[];
  calibrationId: string;
  reportGeneratedAt: number;
}

const isCompetency = (c: string): c is DrivingCompetency => (COMPETENCIES as readonly string[]).includes(c);

const levelOf = (s: LearnerIrtSitting, all: readonly number[]): IrtLevel => {
  const thetaLow = s.theta - Z95 * s.se;
  const thetaHigh = s.theta + Z95 * s.se;
  const share = expectedShare(s.theta, all);
  const shareLow = expectedShare(thetaLow, all);
  const shareHigh = expectedShare(thetaHigh, all);
  return {
    theta: s.theta,
    se: s.se,
    thetaLow,
    thetaHigh,
    share,
    shareLow,
    shareHigh,
    band: bandOf(share),
    bandLow: bandOf(shareLow),
    bandHigh: bandOf(shareHigh),
    score: s.score,
    items: s.items,
  };
};

/** The interpretation of a learner's IRT result, or null when it holds no calibrated item. */
export const interpretLearnerIrt = (doc: LearnerIrtDoc): IrtInterpretation | null => {
  const all = Object.values(doc.difficulties).flat();
  if (all.length === 0) return null;
  const before = levelOf(doc.pre, all);
  const after = doc.post ? levelOf(doc.post, all) : null;
  const latest = after ?? before;

  const change: IrtChange | null = doc.gain
    ? doc.gain.beyondError
      ? doc.gain.value > 0
        ? 'improved'
        : 'dropped'
      : 'no-measurable-change'
    : null;

  const competencies = Object.entries(doc.difficulties)
    .filter((e): e is [DrivingCompetency, readonly number[]] => isCompetency(e[0]) && e[1].length > 0)
    .map(([competency, bs]): CompetencyIrt => {
      const share = expectedShare(latest.theta, bs);
      return {
        competency,
        label: getCompetencyLabel(competency),
        share,
        items: bs.length,
        standing: share >= STRENGTH_AT ? 'strength' : share < CHALLENGE_BELOW ? 'challenge' : 'between',
      };
    })
    .sort((a, b) => b.share - a.share || a.label.localeCompare(b.label));

  const passAt = IRT_BAND_CUTOFFS.proficient;
  const passCheck =
    latest.shareLow >= passAt ? 'clearly-above' : latest.share >= passAt ? 'at-or-above' : latest.shareHigh >= passAt ? 'below' : 'clearly-below';

  return {
    before,
    after,
    latest: after ? 'post' : 'pre',
    change,
    gain: doc.gain ? { value: doc.gain.value, se: doc.gain.se } : null,
    passAt,
    passCheck,
    competencies,
    strengths: competencies.filter(c => c.standing === 'strength'),
    challenges: competencies.filter(c => c.standing === 'challenge').reverse(),
    calibrationId: doc.calibrationId,
    reportGeneratedAt: doc.reportGeneratedAt,
  };
};

export const CHANGE_TEXT: Record<IrtChange, string> = {
  improved: 'Improved: the change is larger than the test’s margin of error.',
  dropped: 'Lower than before: the change is larger than the test’s margin of error.',
  'no-measurable-change': 'No measurable change: the difference is within the test’s margin of error.',
};

/** The change in words; a flat result from a high start says why that is common. */
export const changeText = (irt: Pick<IrtInterpretation, 'change' | 'before'>): string | null =>
  irt.change === null
    ? null
    : irt.change === 'no-measurable-change' && (irt.before.band === 'proficient' || irt.before.band === 'advanced')
      ? `${CHANGE_TEXT['no-measurable-change']} That is common when the starting level is already high.`
      : CHANGE_TEXT[irt.change];

/**
 * Where a share sits on a scale that gives each band the same width, so the
 * narrow upper bands stay readable: 0–50% fills the first quarter, 50–80% the
 * second, 80–90% the third and 90–100% the last.
 */
export const bandScalePosition = (share: number): number => {
  const stops = [0, IRT_BAND_CUTOFFS.developing, IRT_BAND_CUTOFFS.proficient, IRT_BAND_CUTOFFS.advanced, 1];
  const x = Math.min(1, Math.max(0, share));
  for (let i = 0; i < 4; i += 1) {
    if (x <= stops[i + 1]) return (i + (x - stops[i]) / (stops[i + 1] - stops[i])) / 4;
  }
  return 1;
};

export const PASS_CHECK_TEXT: Record<IrtInterpretation['passCheck'], string> = {
  'clearly-above': `Above the ${PASS} pass mark, even at the low end of the range.`,
  'at-or-above': `At or above the ${PASS} pass mark, though the low end of the range falls below it.`,
  below: `Below the ${PASS} pass mark, though the high end of the range reaches it.`,
  'clearly-below': `Below the ${PASS} pass mark, even at the high end of the range.`,
};

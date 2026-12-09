/**
 * A learner's own IRT result: their row of the published Rasch analysis
 * (`irt_reports/current`), reshaped so the learner can read it at
 * `users/{uid}/irtResult/summary`.
 *
 * The developers' script `publishLearnerIrt.ts` writes it from the report
 * already published, and the admin progress page builds the same shape from
 * that report directly, so a learner and an admin see the same numbers.
 * Nothing is estimated here: θ, SE and the gain are the report's, and the
 * difficulties are the frozen calibration's, kept per competency and without
 * their item ids so that no test item is exposed.
 *
 * Only the script writes the document (firestore.rules: no client writes it),
 * and it only adds documents of its own, beside the existing records.
 */
import type { IrtPersonRow, IrtReportDoc } from './irtReport';

export const LEARNER_IRT_SCHEMA_VERSION = 1;

/** Marks a document `publishLearnerIrt.ts` wrote, so a re-run replaces only its own. */
export const LEARNER_IRT_SOURCE = 'publishLearnerIrt';

export const LEARNER_IRT_COLLECTION = 'irtResult';
export const LEARNER_IRT_DOC_ID = 'summary';
export const learnerIrtPath = (uid: string) => `users/${uid}/${LEARNER_IRT_COLLECTION}/${LEARNER_IRT_DOC_ID}`;

export interface LearnerIrtSitting {
  readonly theta: number;
  readonly se: number;
  /** Correct answers, out of `items`. */
  readonly score: number;
  readonly items: number;
}

export interface LearnerIrtDoc {
  readonly schemaVersion: typeof LEARNER_IRT_SCHEMA_VERSION;
  readonly source: typeof LEARNER_IRT_SOURCE;
  /** When this document was built. */
  readonly generatedAt: number;
  /** The `irt_reports/current` it was built from. */
  readonly reportGeneratedAt: number;
  readonly calibrationId: string;
  readonly pre: LearnerIrtSitting;
  readonly post: LearnerIrtSitting | null;
  /** θ post − θ pre, its SE, and whether it is larger than 1.96 of its SE (the report's own verdict). */
  readonly gain: { readonly value: number; readonly se: number; readonly beyondError: boolean } | null;
  /** The calibrated test items' difficulties, in logits, per competency. No item ids. */
  readonly difficulties: Readonly<Record<string, readonly number[]>>;
}

const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

/**
 * The learner's document, from the published report and their row of it.
 * Items left out of the scale (an extreme score) carry no difficulty and are
 * left out here too.
 */
export const learnerIrtOf = (
  report: Pick<IrtReportDoc, 'generatedAt' | 'calibrationId' | 'items'>,
  person: IrtPersonRow,
  generatedAt: number,
): LearnerIrtDoc => {
  const difficulties: Record<string, number[]> = {};
  for (const item of report.items) {
    if (item.status !== 'estimated' || typeof item.difficulty !== 'number' || !Number.isFinite(item.difficulty)) continue;
    (difficulties[item.competency] ??= []).push(round4(item.difficulty));
  }
  for (const list of Object.values(difficulties)) list.sort((a, b) => a - b);
  const post =
    person.thetaPost !== null && person.sePost !== null && person.scorePost !== null && person.itemsPost !== null
      ? { theta: person.thetaPost, se: person.sePost, score: person.scorePost, items: person.itemsPost }
      : null;
  return {
    schemaVersion: LEARNER_IRT_SCHEMA_VERSION,
    source: LEARNER_IRT_SOURCE,
    generatedAt,
    reportGeneratedAt: report.generatedAt,
    calibrationId: report.calibrationId,
    pre: { theta: person.thetaPre, se: person.sePre, score: person.scorePre, items: person.itemsPre },
    post,
    gain:
      post && person.gain !== null && person.gainSe !== null
        ? { value: person.gain, se: person.gainSe, beyondError: person.gainBeyondError === true }
        : null,
    difficulties,
  };
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isSitting = (v: unknown): v is LearnerIrtSitting =>
  isObject(v) && isNum(v.theta) && isNum(v.se) && isNum(v.score) && isNum(v.items);

/** The document as Firestore hands it back, or null when it is not one. */
export const readLearnerIrt = (data: unknown): LearnerIrtDoc | null => {
  if (!isObject(data)) return null;
  if (data.schemaVersion !== LEARNER_IRT_SCHEMA_VERSION || data.source !== LEARNER_IRT_SOURCE) return null;
  if (!isNum(data.generatedAt) || !isNum(data.reportGeneratedAt) || typeof data.calibrationId !== 'string') return null;
  if (!isSitting(data.pre) || (data.post !== null && !isSitting(data.post))) return null;
  const gain = data.gain;
  if (gain !== null && !(isObject(gain) && isNum(gain.value) && isNum(gain.se) && typeof gain.beyondError === 'boolean')) return null;
  if (!isObject(data.difficulties)) return null;
  const difficulties: Record<string, number[]> = {};
  for (const [competency, list] of Object.entries(data.difficulties)) {
    if (!Array.isArray(list) || !list.every(isNum)) return null;
    difficulties[competency] = list as number[];
  }
  return { ...(data as unknown as LearnerIrtDoc), difficulties };
};

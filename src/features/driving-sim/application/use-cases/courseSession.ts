/**
 * The per-competency course as the game binds it:
 * its dependencies from Driving Sim's bound stores, and what is saved beside a
 * finished course drive.
 */
import type { LevelResult } from '@/domain/learner/attempt';
import type { DrivingCompetency } from '@/domain/learner/competency';
import { COMPETENCIES } from '@/domain/learner/profile';
import { buildEvidenceBKTProfile, evidenceCounts } from '@/domain/learner/mastery/evidenceBKT';
import type { LevelFsmTelemetry } from '@/features/driving-sim/domain/fsm/fsmMetrics';
import type { Language } from '@/shared/lib/localized';
import type { PlayConditions } from '@/features/driving-sim/domain/telemetry/routingTelemetry';
import { drivingSimDeps } from '../dependencies';
import type { QTableId } from '../ports';
import { completeCourseDrive, finishCourseWithoutCertificate, loadCourse, loadCourseEvidence, type CourseDeps, type CourseDriveRun } from './competencyCourse';
import type { CourseCursor, CourseFinishReason } from '@/domain/competencyRouting/course';

export interface CourseAccount {
  uid: string;
  /** The participant's code; null for an account outside the study. */
  participantCode: string | null;
  /** The shared table this account trains (the rules allow no other). */
  table: QTableId;
  /** An admin's account: its course play never changes the shared table. */
  isAdmin?: boolean;
}

/** A tab's session id, stamped on every log entry it writes. */
const SESSION_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Where the account's course stands, as the study flow reads it; null before its first step. */
export const loadCompetencyCourseCursor = (uid: string) => {
  const { competencyCourse } = drivingSimDeps();
  if (!competencyCourse) throw new Error('The course store is not bound: app/dependencies must provide it.');
  return competencyCourse.loadCursor(uid);
};

/** The study home's "Finish the study": the account's course ends without the certificate. */
export const finishCompetencyCourse = async (account: CourseAccount, reason: CourseFinishReason) => {
  const deps = courseDepsFor(account);
  await finishCourseWithoutCertificate(deps, account.uid, await loadCourse(deps, account.uid), reason);
};

export const courseDepsFor = (account: CourseAccount): CourseDeps => {
  const { competencyCourse, bktLog, quizBank } = drivingSimDeps();
  if (!competencyCourse) throw new Error('The course store is not bound: app/dependencies must provide it.');
  return {
    course: competencyCourse,
    bktLog,
    quizBank,
    participantCode: account.participantCode,
    table: account.table,
    teachesTable: account.isAdmin !== true,
    sessionId: SESSION_ID,
    appBuild: import.meta.env.VITE_APP_BUILD ?? 'unknown',
  };
};

/**
 * A course drive ended: the attempt and its step are committed, then the raw
 * FSM transition log is saved beside the attempt (`telemetry/fsm`), as every
 * drive's is: it is the thesis's record of the machine, never dropped. A
 * failure there is reported and never undoes the step.
 */
export const finishCourseDrive = async (
  account: CourseAccount,
  cursor: CourseCursor,
  run: CourseDriveRun,
  result: LevelResult,
  telemetry?: LevelFsmTelemetry,
  language?: Language,
  play?: PlayConditions
) => {
  const settled = await completeCourseDrive(courseDepsFor(account), account.uid, cursor, run, result, {
    ...(telemetry ? { fsmMetrics: telemetry.metrics, reactionLatencies: telemetry.reactionLatencies } : {}),
    ...(result.timedOut ? { timedOut: true as const } : {}),
    ...(language ? { language } : {}),
    ...(play ? { play } : {}),
  });
  if (telemetry) {
    try {
      await drivingSimDeps().storyAttempts.saveFsmTelemetry(account.uid, settled.attemptId, telemetry.transitions);
    } catch (failure) {
      console.error('Could not save the drive telemetry:', failure);
    }
  }
  return settled;
};

/** One competency on the player's own profile: BKT's P(L) now, and the answers it was read from. */
export interface MasteryRow {
  competency: DrivingCompetency;
  /** P(L) from every graded answer so far, as the course reads it. */
  p: number;
  evidence: { total: number; drive: number; quiz: number; pre_test: number };
}

/**
 * The profile page's mastery table: the same evidence, order and model the
 * course routes on (`loadCourseEvidence`). It reads and writes nothing else.
 */
export const loadMasteryReport = async (uid: string): Promise<MasteryRow[]> => {
  const deps = courseDepsFor({ uid, participantCode: null, table: 'test', isAdmin: true });
  const logs = await loadCourseEvidence(deps, uid);
  const mastery = buildEvidenceBKTProfile(logs);
  const counts = evidenceCounts(logs);
  return COMPETENCIES.map(competency => ({ competency, p: mastery[competency], evidence: counts[competency] }));
};

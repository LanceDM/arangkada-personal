/**
 * What the progress report needs from the outside world, stated as an interface.
 *
 * The Firestore implementation is bound by this feature's `composition.ts`.
 */
import type { LearnerIrtDoc } from '@/domain/assessment/learnerIrt';
import type { Audience, ProgressInput } from '@/features/progress/domain/progressReport';
import type { IrtAvailability } from '@/features/progress/domain/progressSummary';

export interface ProgressRecords {
  input: Omit<ProgressInput, 'audience'>;
  /**
   * The learner's IRT result: for a learner, their published
   * `users/{uid}/irtResult/summary`; for an admin, the same shape built from
   * their row of `irt_reports/current`.
   */
  irt: { doc: LearnerIrtDoc | null; availability: IrtAvailability };
  /** Record groups that could not be read (a failed read leaves its part empty). */
  unavailable: string[];
}

export interface ProgressRepository {
  /**
   * Every record the report reads for one account. An admin also reads the
   * account's test sittings and the published Rasch analysis; a learner can
   * read neither, and is not asked to.
   */
  load(uid: string, audience: Audience): Promise<ProgressRecords>;
}

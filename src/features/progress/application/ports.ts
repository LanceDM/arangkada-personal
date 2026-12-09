/**
 * What the progress report needs from the outside world, stated as an interface.
 *
 * The Firestore implementation is bound by this feature's `composition.ts`.
 */
import type { Audience, ProgressInput } from '@/features/progress/domain/progressReport';

export interface ProgressRecords {
  input: Omit<ProgressInput, 'audience'>;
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

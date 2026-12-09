/**
 * What Mock Exam needs from the outside world, stated as an interface.
 *
 * The Firestore implementation is bound by this feature's `composition.ts`.
 */
import type { ExamAttempt } from '@/features/mock-exam/domain/examAttempt';
import type { ExamQuestion } from '@/features/mock-exam/domain/examItems';
import type { MasteryByCompetency } from '@/features/mock-exam/domain/interpretation';

export interface ExamRepository {
  /**
   * The served question bank's quiz items (switched on, `use == 'quiz'`), as
   * exam items. An empty result is normal: the bundled bank is the fallback.
   */
  getQuestions(): Promise<ExamQuestion[]>;
  saveAttempt(uid: string, attempt: ExamAttempt): Promise<void>;
  /** The denormalized best score on the account document, for the admin report. */
  getBestScore(uid: string): Promise<number>;
  saveBestScore(uid: string, bestExamScore: number): Promise<void>;
}

/**
 * The learner's own BKT mastery per competency (`users/{uid}/bkt/profile`),
 * read for the post-exam interpretation. Null when the account has no record yet.
 */
export interface MasteryReader {
  loadMastery(uid: string): Promise<MasteryByCompetency | null>;
}

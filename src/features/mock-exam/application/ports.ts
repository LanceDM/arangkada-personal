/**
 * What Mock Exam needs from the outside world, stated as an interface.
 *
 * The Firestore implementation is bound by this feature's `composition.ts`.
 */
import type { ExamAttempt } from '@/features/mock-exam/domain/examAttempt';
import type { ExamQuestion } from '@/features/mock-exam/domain/questionBank';
import type { MasteryByCompetency } from '@/features/mock-exam/domain/interpretation';

export interface ExamRepository {
  /** Every active quiz item (`use == 'quiz'`). There is no fallback bank. */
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

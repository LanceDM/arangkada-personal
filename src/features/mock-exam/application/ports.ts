/**
 * What Mock Exam needs from the outside world, stated as an interface.
 *
 * The Firestore implementation is bound by this feature's `composition.ts`.
 */
import type { ExamAttempt } from '@/features/mock-exam/domain/examAttempt';
import type { ExamQuestion } from '@/features/mock-exam/domain/questionBank';

export interface ExamRepository {
  /** Every active quiz item (`use == 'quiz'`). There is no fallback bank. */
  getQuestions(): Promise<ExamQuestion[]>;
  saveAttempt(uid: string, attempt: ExamAttempt): Promise<void>;
  /** The denormalized best score on the account document, for the admin report. */
  getBestScore(uid: string): Promise<number>;
  saveBestScore(uid: string, bestExamScore: number): Promise<void>;
}

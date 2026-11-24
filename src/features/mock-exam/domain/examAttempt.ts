/** Mock Exam's persisted shapes. */

/** `users/{uid}/examAttempts/{id}` — one graded sitting. */
export interface ExamAttempt {
  score: number;
  passed: boolean;
  /** Quiz item ids. A sitting saved before the quiz bank was used holds numbers. */
  wrongIds: string[];
  /**
   * The ids actually presented, in order, so the sitting's response matrix
   * can be reconstructed even though the bank varies between attempts.
   */
  questionIds: string[];
  timestamp: number;
}

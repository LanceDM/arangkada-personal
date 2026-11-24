/**
 * Eksamen Mode opens once the Final Mission (Level 12, the final exam) is
 * passed. The mode menu and the exam's own route both ask this, so typing
 * `/play/eksamen` opens nothing the menu would not. An admin passes without it,
 * to test the exam.
 */
import type { LevelResult } from '@/domain/learner/attempt';

export const FINAL_MISSION_LEVEL = 12;

export const isMockExamUnlocked = (levelResults: Record<number, LevelResult>, isAdmin = false): boolean =>
  isAdmin || Boolean(levelResults[FINAL_MISSION_LEVEL]?.completed);

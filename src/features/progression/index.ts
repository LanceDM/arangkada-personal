/** Progression's public API: the ladder, its store, and the two screens over it. */
export { default as LevelMap } from './presentation/LevelMap';
export { default as LevelComplete } from './presentation/LevelComplete';
export { default as SaveProgressModal } from './presentation/SaveProgressModal';
export { useProgressStore } from './application/progressStore';
export { guestAttempts } from './application/guestAttempts';
export {
  getProgressSummary,
  saveProgressSummary,
  saveTotalScore,
} from './application/accountProgress';
export { FINAL_MISSION_LEVEL, isMockExamUnlocked } from './domain/mockExamUnlock';
export type { PersistedProgress, UserProgressSummary } from './domain/progressSummary';

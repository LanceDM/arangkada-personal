/** Daily Challenge's persisted shapes. */

/** The running streak, as both the guest record and `users/{uid}/dailyStreak/summary`. */
export interface StreakData {
  currentStreak: number;
  longestStreak: number;
  lastCompletedDate: string | null;
  completedDates: string[];
}

export type DailyStreakSummary = StreakData & { updatedAt: number };

/** `users/{uid}/dailyAttempts/{id}` — one answered scenario. */
export interface DailyAttempt {
  date: string;
  scenarioId: string;
  selectedIndex: number;
  correct: boolean;
  timestamp: number;
}

/** What a viewer picked on a given day, in the shape both sources return. */
export type DailyAnswers = Record<string, DailyAnswer>;

/**
 * A guest's answer for one day. `itemId` and `correct` are set since the
 * challenge draws from the quiz bank; an answer saved before has neither and
 * names a bundled scenario (`getDailyScenarioForDateKey`).
 */
export interface DailyAnswer {
  selectedIndex: number;
  itemId?: string;
  correct?: boolean;
}

export const EMPTY_STREAK: StreakData = {
  currentStreak: 0,
  longestStreak: 0,
  lastCompletedDate: null,
  completedDates: [],
};

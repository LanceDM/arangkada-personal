import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_STREAK, type StreakData } from './dailyAttempt';
import { getDailyKey, getDailyScenario, previousDateKey, streakAsOf, toDateKey, updateStreak } from './dailyScenarios';

const after = (...days: string[]): StreakData => days.reduce(updateStreak, EMPTY_STREAK);

afterEach(() => vi.useRealTimers());

describe('daily streak', () => {
  it('counts a day once when it is answered twice', () => {
    const once = after('2026-11-24');
    expect(updateStreak(once, '2026-11-24')).toBe(once);
    expect(once).toMatchObject({ currentStreak: 1, longestStreak: 1, completedDates: ['2026-11-24'] });
  });

  it('grows over consecutive days, across a month and a year end', () => {
    expect(after('2026-11-29', '2026-11-30', '2026-12-01').currentStreak).toBe(3);
    expect(after('2026-12-31', '2027-01-01').currentStreak).toBe(2);
    expect(after('2028-02-28', '2028-02-29', '2028-03-01').currentStreak).toBe(3);
  });

  it('restarts at 1 after a missed day and keeps the longest run', () => {
    const s = after('2026-11-20', '2026-11-21', '2026-11-22', '2026-11-24');
    expect(s).toMatchObject({ currentStreak: 1, longestStreak: 3, lastCompletedDate: '2026-11-24' });
  });

  it('reads "yesterday" from the key, not the wall clock (page left open past midnight)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 25, 0, 0, 5)); // just after local midnight
    // Rendered on the 24th, answered now: recorded under the 24th, continuing the 23rd.
    expect(updateStreak(after('2026-11-22', '2026-11-23'), '2026-11-24').currentStreak).toBe(3);
  });

  it('shows a broken run as 0 until the next answer', () => {
    const s = after('2026-11-21', '2026-11-22');
    expect(streakAsOf(s, '2026-11-22').currentStreak).toBe(2);
    expect(streakAsOf(s, '2026-11-23').currentStreak).toBe(2); // still answerable today
    expect(streakAsOf(s, '2026-11-24')).toMatchObject({ currentStreak: 0, longestStreak: 2 });
  });

  it('steps back over month, year and leap-day boundaries', () => {
    expect(previousDateKey('2026-12-01')).toBe('2026-11-30');
    expect(previousDateKey('2027-01-01')).toBe('2026-12-31');
    expect(previousDateKey('2028-03-01')).toBe('2028-02-29');
  });
});

describe('the day boundary', () => {
  it('is local midnight on the device clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 24, 23, 59, 59));
    const before = { key: getDailyKey(), id: getDailyScenario().id };
    vi.setSystemTime(new Date(2026, 10, 25, 0, 0, 0));
    expect(before.key).toBe('2026-11-24');
    expect(getDailyKey()).toBe('2026-11-25');
    expect(getDailyScenario().id).not.toBe(before.id);
  });

  it('never repeats a scenario on two consecutive days over a year', () => {
    for (let d = new Date(2026, 0, 1); d.getFullYear() < 2028; d.setDate(d.getDate() + 1)) {
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      expect(getDailyScenario(next).id, toDateKey(d)).not.toBe(getDailyScenario(d).id);
    }
  });
});

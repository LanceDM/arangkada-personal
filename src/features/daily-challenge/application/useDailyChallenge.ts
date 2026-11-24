/**
 * One day's challenge: which quiz item it is, whether it has been answered, and
 * what answering it does to the streak.
 *
 * Both storage paths are handled here so the screen never branches on who is
 * signed in: a guest's record is localStorage, a signed-in player's is
 * Firestore, and the two are read into the same shape.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuthSession } from '@/features/auth';
import { orderChoices, seedForQuestion } from '@/features/driving-sim';
import { useLanguage } from '@/shared/i18n/useText';
import { getDailyKey, streakAsOf, updateStreak, type DailyScenario } from '../domain/dailyScenarios';
import { dayNumber, itemForDate, scenarioOf, type DailyItem } from '../domain/dailyItem';
import { EMPTY_STREAK, type DailyAnswers, type StreakData } from '../domain/dailyAttempt';
import { dailyDeps } from './dependencies';

/** `error`: the bank could not be read; `empty`: it holds no item. Neither shows a challenge. */
export type DailyBankStatus = 'loading' | 'ready' | 'empty' | 'error';

export interface DailyChallengeState {
  status: DailyBankStatus;
  /** Today's item as shown, in the language chosen; null until the bank is read. */
  scenario: DailyScenario | null;
  streak: StreakData;
  selectedIndex: number | null;
  /** True once the answer and its explanation are on screen. */
  revealed: boolean;
  /** True when today has already been answered, in this session or a previous one. */
  alreadyDone: boolean;
  answer: (choiceIndex: number) => void;
  retry: () => void;
}

/**
 * The day's choice order: the Short Quiz's seeded shuffle, seeded by the day,
 * so the same day shows the same order everywhere and a stored index still
 * names the choice it named when it was picked.
 */
export const dailyChoiceOrder = (item: DailyItem, dateKey: string): number[] =>
  orderChoices(item.choices.map((_, i) => i), seedForQuestion(dayNumber(dateKey), item.id));

export const useDailyChallenge = (): DailyChallengeState => {
  const { user, isLoggedIn } = useAuthSession();
  const { language } = useLanguage();
  const todayKey = getDailyKey();

  const [bank, setBank] = useState<DailyItem[]>([]);
  const [status, setStatus] = useState<DailyBankStatus>('loading');
  const [loadNonce, setLoadNonce] = useState(0);
  const [streak, setStreak] = useState<StreakData>(EMPTY_STREAK);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [answersByDate, setAnswersByDate] = useState<DailyAnswers>({});

  useEffect(() => {
    let live = true;
    dailyDeps()
      .bank.getItems()
      .then(items => {
        if (!live) return;
        setBank(items);
        setStatus(items.length > 0 ? 'ready' : 'empty');
      })
      .catch(error => {
        console.error('Failed to load the daily item:', error);
        if (live) setStatus('error');
      });
    return () => {
      live = false;
    };
  }, [loadNonce]);

  const item = useMemo(() => itemForDate(bank, todayKey), [bank, todayKey]);
  const order = useMemo(() => (item ? dailyChoiceOrder(item, todayKey) : []), [item, todayKey]);
  const scenario = item ? scenarioOf(item, order, language) : null;

  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      const { remote, local: localStore } = dailyDeps();

      if (!isLoggedIn || !user) {
        const local = localStore.loadStreak();
        const today = localStore.loadAnswer(todayKey);
        if (cancelled) return;

        setStreak(local);
        setAnswersByDate(today ? { [todayKey]: today } : {});
        setSelectedIndex(today?.selectedIndex ?? null);
        setRevealed(Boolean(today));
        return;
      }

      try {
        const [remoteStreak, remoteAttempts] = await Promise.all([
          remote.getStreak(user.uid),
          remote.myAttempts(user.uid),
        ]);
        if (cancelled) return;

        const answers = Object.fromEntries(
          remoteAttempts.map(a => [a.date, { selectedIndex: a.selectedIndex }])
        );
        setStreak(remoteStreak ?? EMPTY_STREAK);
        setAnswersByDate(answers);
        setSelectedIndex(answers[todayKey]?.selectedIndex ?? null);
        setRevealed(Boolean(answers[todayKey]));
      } catch (error) {
        console.error('Failed to load daily progress:', error);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, user, todayKey]);

  const alreadyDone = streak.completedDates.includes(todayKey) || Boolean(answersByDate[todayKey]);

  const answer = useCallback(
    (choiceIndex: number) => {
      if (revealed || alreadyDone || !item) return;
      const correct = order[choiceIndex] === item.correctIndex;

      setSelectedIndex(choiceIndex);
      setRevealed(true);
      const nextStreak = updateStreak(streak, todayKey);
      setStreak(nextStreak);
      setAnswersByDate(prev => ({ ...prev, [todayKey]: { selectedIndex: choiceIndex } }));

      const { remote, local: localStore } = dailyDeps();

      if (isLoggedIn && user) {
        const now = Date.now();
        void Promise.all([
          remote.saveStreak(user.uid, { ...nextStreak, updatedAt: now }),
          remote.saveAttempt(user.uid, {
            date: todayKey,
            scenarioId: item.id,
            selectedIndex: choiceIndex,
            correct,
            timestamp: now,
          }),
          nextStreak.longestStreak > streak.longestStreak
            ? remote.saveLongestStreak(user.uid, nextStreak.longestStreak)
            : Promise.resolve(),
        ]).catch(error => console.error('Failed to save daily progress:', error));
      } else {
        localStore.saveAnswer(todayKey, { selectedIndex: choiceIndex, itemId: item.id, correct });
        localStore.saveStreak(nextStreak);
      }
    },
    [alreadyDone, isLoggedIn, item, order, revealed, streak, todayKey, user]
  );

  return {
    status,
    scenario,
    streak: streakAsOf(streak, todayKey),
    selectedIndex,
    revealed,
    alreadyDone,
    answer,
    retry: () => {
      setStatus('loading');
      setLoadNonce(n => n + 1);
    },
  };
};

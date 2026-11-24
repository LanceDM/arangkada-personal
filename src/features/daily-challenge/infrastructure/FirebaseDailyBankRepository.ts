import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/shared/infrastructure/firebase/client';
import { localizeQuizItem, readQuizItem, type QuizItemDoc } from '@/features/driving-sim';
import type { DailyBankRepository } from '@/features/daily-challenge/application/ports';
import type { DailyItem } from '@/features/daily-challenge/domain/dailyItem';

/** The Filipino as the Short Quiz would show it (all or nothing; a draft only in a development build). */
// Draft Filipino is shown in every build, unmarked (the team's decision, 2026-11-24).
const filipinoOf = (item: QuizItemDoc): DailyItem['fil'] => {
  const shown = localizeQuizItem(item, 'fil', { showDrafts: true });
  return shown === item ? undefined : { question: shown.question, choices: shown.options, explanation: shown.explanation };
};

/**
 * Every active quiz item. The query names `use == 'quiz'`: the rules allow a
 * list only when its filters prove that of every result, and it keeps a
 * pre/post-test item out of the challenge.
 */
export const firebaseDailyBankRepository: DailyBankRepository = {
  async getItems() {
    const snap = await getDocs(query(collection(db, 'quiz_items'), where('use', '==', 'quiz')));
    return snap.docs
      .map(d => readQuizItem(d.id, d.data()))
      .filter((item): item is QuizItemDoc => item !== null && item.isActive && item.use === 'quiz')
      .map(item => ({
        id: item.id,
        question: item.question,
        choices: item.options,
        correctIndex: item.correctIndex,
        explanation: item.explanation,
        lawCitation: item.source,
        fil: filipinoOf(item),
      }));
  },
};

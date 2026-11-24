import { addDoc, collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { db } from '@/shared/infrastructure/firebase/client';
import { localizeQuizItem, readQuizItem, type QuizItemDoc } from '@/features/driving-sim';
import type { ExamRepository } from '@/features/mock-exam/application/ports';
import type { ExamAttempt } from '@/features/mock-exam/domain/examAttempt';
import type { ExamQuestion } from '@/features/mock-exam/domain/questionBank';

/**
 * The Short Quiz's bank, every module's active items. The query names
 * `use == 'quiz'`: the rules allow a list only when its filters prove that of
 * every result, and it is what keeps a pre/post-test item out of the exam.
 */
/**
 * The item's Filipino as the Short Quiz would show it (all or nothing, a stale
 * review hidden; a draft only in a development build), or none.
 */
// Draft Filipino is shown in every build, unmarked (the team's decision, 2026-11-24).
const filipinoOf = (item: QuizItemDoc): ExamQuestion['fil'] => {
  const shown = localizeQuizItem(item, 'fil', { showDrafts: true });
  return shown === item ? undefined : { question: shown.question, choices: shown.options };
};

const getExamQuestions = async (): Promise<ExamQuestion[]> => {
  const snap = await getDocs(query(collection(db, 'quiz_items'), where('use', '==', 'quiz')));
  return snap.docs
    .map(d => readQuizItem(d.id, d.data()))
    .filter((item): item is QuizItemDoc => item !== null && item.isActive && item.use === 'quiz')
    .map(item => ({
      id: item.id,
      question: item.question,
      choices: item.options,
      correctIndex: item.correctIndex,
      lawCitation: item.source,
      competency: item.competency,
      image: item.image,
      fil: filipinoOf(item),
    }));
};

const saveExamAttempt = async (uid: string, attempt: ExamAttempt) => {
  await addDoc(collection(db, 'users', uid, 'examAttempts'), attempt);
};

/**
 * Mock Exam's denormalized copy of the best score on the account document, for
 * the admin report. Merged so the fields Progression and Daily Challenge own
 * are untouched, and read back rather than taken from the cached session
 * profile so a second sitting in the same tab compares against the real high
 * score instead of whatever was current at sign-in.
 */
const getBestExamScore = async (uid: string): Promise<number> => {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? ((snap.data() as { bestExamScore?: number }).bestExamScore ?? 0) : 0;
};

const saveBestExamScore = async (uid: string, bestExamScore: number) => {
  await setDoc(doc(db, 'users', uid), { bestExamScore }, { merge: true });
};

export const firebaseExamRepository: ExamRepository = {
  getQuestions: getExamQuestions,
  saveAttempt: saveExamAttempt,
  getBestScore: getBestExamScore,
  saveBestScore: saveBestExamScore,
};

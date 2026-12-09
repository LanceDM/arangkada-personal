/**
 * One sitting of the mock exam: where the questions came from, what has been
 * answered, how long is left, and what the finished paper is worth.
 *
 * The exam is deliberately not adaptive: 40 items drawn from the question
 * bank, spread over the levels (drawExam), and the finished paper is worth its
 * raw score. Every answer is saved per item, which is what the bank's wider
 * calibration counts.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthSession } from '@/features/auth';
import { BUNDLED_EXAM_POOL, drawExam, type ExamQuestion } from '../domain/examItems';
import { EXAM_TIME_SECONDS, getWeakAreas, passingScoreFor, scoreExam, wrongQuestionIds, type WeakArea } from '../domain/grading';
import { interpretExam, type ExamInterpretation, type MasteryByCompetency } from '../domain/interpretation';
import { mockExamDeps } from './dependencies';

export type ExamPhase = 'intro' | 'exam' | 'results';
/** Where this sitting's items came from — shown on the intro card. */
export type QuestionBankStatus = 'loading' | 'firebase' | 'fallback';
/** Whether the learner's BKT mastery could be read for the interpretation. */
export type MasteryStatus = 'idle' | 'loading' | 'loaded' | 'none' | 'unavailable';

export interface MockExamState {
  phase: ExamPhase;
  questions: ExamQuestion[];
  bankSize: number;
  bankStatus: QuestionBankStatus;
  answers: (number | null)[];
  currentIndex: number;
  timeLeft: number;
  score: number;
  passed: boolean;
  requiredScore: number;
  weakAreas: WeakArea[];
  /** Per-competency interpretation of the finished sitting (results phase). */
  interpretation: ExamInterpretation;
  masteryStatus: MasteryStatus;
  goTo: (index: number) => void;
  answer: (choiceIndex: number) => void;
  start: () => void;
  submit: () => void;
  restart: () => void;
}

export const useMockExam = (): MockExamState => {
  const { user, isLoggedIn } = useAuthSession();
  const [phase, setPhase] = useState<ExamPhase>('intro');
  const [bank, setBank] = useState<readonly ExamQuestion[]>(BUNDLED_EXAM_POOL);
  const [bankStatus, setBankStatus] = useState<QuestionBankStatus>('loading');
  const [questions, setQuestions] = useState(() => drawExam(BUNDLED_EXAM_POOL, Math.random));
  const [answers, setAnswers] = useState<(number | null)[]>(() => new Array(questions.length).fill(null));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(EXAM_TIME_SECONDS);
  const [mastery, setMastery] = useState<MasteryByCompetency | null>(null);
  const [masteryStatus, setMasteryStatus] = useState<MasteryStatus>('idle');

  useEffect(() => {
    let live = true;

    const loadBank = async () => {
      let next: readonly ExamQuestion[] = BUNDLED_EXAM_POOL;
      let status: QuestionBankStatus = 'fallback';
      try {
        const remote = await mockExamDeps().exam.getQuestions();
        if (remote.length > 0) {
          next = remote;
          status = 'firebase';
        }
      } catch {
        // An unreadable collection is not an error the learner needs to see:
        // the bundled bank is a complete exam on its own.
      }
      if (!live) return;
      const drawn = drawExam(next, Math.random);
      setBank(next);
      setQuestions(drawn);
      setAnswers(new Array(drawn.length).fill(null));
      setBankStatus(status);
    };

    void loadBank();
    return () => {
      live = false;
    };
  }, []);

  const submit = useCallback(() => setPhase('results'), []);

  useEffect(() => {
    if (phase !== 'exam') return;
    const timer = setInterval(() => {
      setTimeLeft(remaining => {
        if (remaining <= 1) {
          clearInterval(timer);
          submit();
          return 0;
        }
        return remaining - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, submit]);

  const score = scoreExam(questions, answers);
  const wrongIds = wrongQuestionIds(questions, answers);
  const requiredScore = passingScoreFor(questions.length);
  const passed = score >= requiredScore;

  // Persisted once per sitting, signed-in players only, with the ids presented
  // in order so each response can be read back against its item.
  const savedRef = useRef(false);
  useEffect(() => {
    if (phase !== 'results') {
      savedRef.current = false;
      return;
    }
    if (savedRef.current || !isLoggedIn || !user) return;
    savedRef.current = true;

    void (async () => {
      try {
        const { exam } = mockExamDeps();
        await exam.saveAttempt(user.uid, {
          score,
          passed,
          wrongIds,
          questionIds: questions.map(q => q.id),
          responses: questions.map((q, i) => ({ itemId: q.id, level: q.level, chosen: answers[i], correct: answers[i] === q.correctIndex })),
          bank: bankStatus === 'firebase' ? 'served' : 'bundled',
          timestamp: Date.now(),
        });
        if (score > (await exam.getBestScore(user.uid))) await exam.saveBestScore(user.uid, score);
      } catch (error) {
        console.error('Failed to save exam attempt:', error);
      }
    })();
    // Fires once on the transition into results, not on every recompute of the
    // derived score/wrongIds above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // The learner's BKT mastery, read once per results screen for the interpretation.
  // A guest, or an account without a BKT record, gets the answers-only version.
  useEffect(() => {
    if (phase !== 'results') return;
    const reader = mockExamDeps().mastery;
    if (!isLoggedIn || !user || !reader) {
      setMastery(null);
      setMasteryStatus('unavailable');
      return;
    }
    let live = true;
    setMasteryStatus('loading');
    reader
      .loadMastery(user.uid)
      .then(m => {
        if (!live) return;
        setMastery(m);
        setMasteryStatus(m ? 'loaded' : 'none');
      })
      .catch(error => {
        console.error('Could not read BKT mastery for the exam interpretation:', error);
        if (live) {
          setMastery(null);
          setMasteryStatus('unavailable');
        }
      });
    return () => {
      live = false;
    };
  }, [phase, isLoggedIn, user]);

  const reset = useCallback(
    (next: ExamPhase) => {
      const drawn = drawExam(bank, Math.random);
      setQuestions(drawn);
      setAnswers(new Array(drawn.length).fill(null));
      setCurrentIndex(0);
      setTimeLeft(EXAM_TIME_SECONDS);
      setPhase(next);
    },
    [bank]
  );

  return {
    phase,
    questions,
    // The sitting's length (40), which the intro card shows.
    bankSize: questions.length,
    bankStatus,
    answers,
    currentIndex,
    timeLeft,
    score,
    passed,
    requiredScore,
    weakAreas: getWeakAreas(questions, answers),
    // IRT inputs (item difficulties, ability) are not passed yet: the bank's
    // quiz items have no learner-readable calibration, so the unexpected-miss
    // check stays off and the tags use mastery and the answers (see interpretation.ts).
    interpretation: interpretExam(questions, answers, mastery, null),
    masteryStatus,
    goTo: setCurrentIndex,
    answer: choiceIndex =>
      setAnswers(previous => previous.map((a, i) => (i === currentIndex ? choiceIndex : a))),
    start: () => reset('exam'),
    submit,
    restart: () => reset('intro'),
  };
};

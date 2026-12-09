/**
 * One sitting of the mock exam: the bank it draws from, what has been
 * answered, how long is left, and what the finished paper is worth.
 *
 * The exam is deliberately not adaptive — each sitting is a uniform shuffle of
 * the quiz bank cut to 60 items, and the finished paper is worth its raw score.
 * Like the LTO's exam it moves forward only: an item once left is not shown
 * again.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthSession } from '@/features/auth';
import type { ExamQuestion } from '../domain/questionBank';
import {
  drawSitting,
  EXAM_LENGTH,
  EXAM_TIME_SECONDS,
  getWeakAreas,
  passingScoreFor,
  scoreExam,
  wrongQuestionIds,
  type WeakArea,
} from '../domain/grading';
import { interpretExam, type ExamInterpretation, type MasteryByCompetency } from '../domain/interpretation';
import { mockExamDeps } from './dependencies';

export type ExamPhase = 'intro' | 'exam' | 'results';
/**
 * The bank's state, shown on the intro card. `short` read but holds fewer than
 * 60 items; `error` could not be read. Neither opens a sitting.
 */
export type QuestionBankStatus = 'loading' | 'ready' | 'short' | 'error';
/** Whether the learner's BKT mastery could be read for the interpretation. */
export type MasteryStatus = 'idle' | 'loading' | 'loaded' | 'none' | 'unavailable';

export interface MockExamState {
  phase: ExamPhase;
  questions: ExamQuestion[];
  bankSize: number;
  bankStatus: QuestionBankStatus;
  sittingSize: number;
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
  /** Moves to the next item. There is no way back. */
  next: () => void;
  answer: (choiceIndex: number) => void;
  start: () => void;
  submit: () => void;
  restart: () => void;
  retryBank: () => void;
}

export const useMockExam = (): MockExamState => {
  const { user, isLoggedIn } = useAuthSession();
  const [phase, setPhase] = useState<ExamPhase>('intro');
  const [bank, setBank] = useState<ExamQuestion[]>([]);
  const [bankStatus, setBankStatus] = useState<QuestionBankStatus>('loading');
  const [loadNonce, setLoadNonce] = useState(0);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(EXAM_TIME_SECONDS);
  const [mastery, setMastery] = useState<MasteryByCompetency | null>(null);
  const [masteryStatus, setMasteryStatus] = useState<MasteryStatus>('idle');

  useEffect(() => {
    let live = true;
    setBankStatus('loading');
    mockExamDeps()
      .exam.getQuestions()
      .then(next => {
        if (!live) return;
        setBank(next);
        setBankStatus(next.length >= EXAM_LENGTH ? 'ready' : 'short');
      })
      .catch(error => {
        console.error('Failed to load the exam bank:', error);
        if (live) setBankStatus('error');
      });
    return () => {
      live = false;
    };
  }, [loadNonce]);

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
  const requiredScore = passingScoreFor(EXAM_LENGTH);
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

  const start = useCallback(() => {
    const sitting = drawSitting(bank);
    if (!sitting) return;
    setQuestions(sitting);
    setAnswers(new Array(sitting.length).fill(null));
    setCurrentIndex(0);
    setTimeLeft(EXAM_TIME_SECONDS);
    setPhase('exam');
  }, [bank]);

  return {
    phase,
    questions,
    bankSize: bank.length,
    bankStatus,
    sittingSize: EXAM_LENGTH,
    answers,
    currentIndex,
    timeLeft,
    score,
    passed,
    requiredScore,
    weakAreas: getWeakAreas(questions, answers),
    // IRT inputs (item difficulties, ability) are not passed yet: the quiz
    // bank's items have no learner-readable calibration, so the unexpected-miss
    // check stays off and the tags use mastery and the answers (see interpretation.ts).
    interpretation: interpretExam(questions, answers, mastery, null),
    masteryStatus,
    next: () => setCurrentIndex(i => Math.min(i + 1, questions.length - 1)),
    answer: choiceIndex =>
      setAnswers(previous => previous.map((a, i) => (i === currentIndex ? choiceIndex : a))),
    start,
    submit,
    restart: () => setPhase('intro'),
    retryBank: () => setLoadNonce(n => n + 1),
  };
};

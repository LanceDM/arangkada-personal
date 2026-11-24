import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useLanguage } from '@/shared/i18n/useText';
import type { Language, Localized } from '@/shared/lib/localized';
import type { ActionLog, LevelResult } from '@/domain/learner/attempt';
import { competencyText } from '@/domain/learner/profile';
import { mistakesIn, starsForMistakes } from '@/domain/learner/stars';
import { DRIVE_ITEMS_PER_COMPETENCY, QUIZ_PASS_CORRECT, STAGE_COMPETENCIES, isCompetencyStage } from '@/domain/learner/stageCompetencies';
import { STUDY_LAST_LEVEL, phaseLevel, reviewsDue, type CourseCursor } from '@/domain/competencyRouting/course';
import { useProgressStore } from '@/features/progression';
import {
  LEVELS,

  competencyCourseProgressOf,
  CourseConflictError,
  courseDepsFor,
  finishCourseDrive,
  finishCourseQuizReview,
  loadCourse,
  markCourseLessonsRead,
  markCourseReviewShown,
  openCourseQuiz,
  planCourseDrive,
  playableLevel,
  submitCourseQuiz,
  type BriefingCourse,
  type CourseAccount,
  type CourseDriveRun,
  type CourseNote,
  type LevelConfig,
  type LevelFsmTelemetry,
  type PlayConditions,
  type QuizItemDoc,
  type QuizSittingDoc,

} from '@/features/driving-sim';
import { storyMessages as m } from './messages';
import type { StoryCourse, StoryRouting, StoryRunContext } from './storyRunContext';

const NO_PRIOR_LOGS: readonly ActionLog[] = [];

/** A stage's topics the course has not finished: what a repeat drive asks. */
const stillOpen = (cursor: CourseCursor): string[] =>
  Object.entries(cursor.stage).filter(([, progress]) => progress && !progress.done).map(([competency]) => competency);

/** How long opening a quiz may take before the briefing offers Retry: a slow connection otherwise shows "Loading" with no end. */
const QUIZ_LOAD_TIMEOUT_MS = 20_000;

const withTimeout = <T,>(work: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    work.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });

const topicsOf = (competencies: readonly string[]) => competencies.map(c => competencyText(c).en).join(', ');

/**
 * Why each topic of a stage is asked again, or why the course moved on
 * without it: the reason the results screen gives under its next step. A
 * pass that is repeated is said to be one, never put down to chance.
 */
const repeatReasons = (before: CourseCursor, after: CourseCursor, levelId: number, unasked: ReadonlySet<string>): Localized[] => {
  const reasons: Localized[] = [];
  if (after.phase.kind === 'REPEAT') {
    for (const competency of stillOpen(after)) {
      const progress = after.stage[competency as keyof CourseCursor['stage']];
      if (!progress) continue;
      const name = competencyText(competency).en;
      const next = progress.attempts + 1;
      if (unasked.has(competency)) {
        reasons.push(m.courseRepeatUnasked(name, next));
      } else if (progress.lastResult === 'passed') reasons.push(m.courseRepeatPassed(name, next));
      else reasons.push(m.courseRepeatFailed(name, next));
    }
  }
  const capped = after.flagged.filter(f => f.levelId === levelId && !before.flagged.some(b => b.levelId === f.levelId && b.competency === f.competency));
  if (capped.length > 0) reasons.push(m.courseCapReached(topicsOf(capped.map(f => f.competency))));
  return reasons;
};

/** The course's quiz rule, read the way the course grades it: 2 of 3 for every competency asked. */
/** A stage's quiz is behind the participant once its drive or a repeat is reached. */
const quizBehind = (cursor: CourseCursor | null, level: number | null): boolean =>
  cursor !== null && level !== null && level !== 0 && level !== 12 &&
  (cursor.phase.kind === 'DRIVE' || cursor.phase.kind === 'REPEAT') && phaseLevel(cursor.phase) === level;

const passesCourseQuiz = (answers: Readonly<Record<string, number>>, items: readonly QuizItemDoc[]) => {
  const correct = new Map<string, number>();
  for (const item of items) correct.set(item.competency, (correct.get(item.competency) ?? 0) + (answers[item.id] === item.correctIndex ? 1 : 0));
  return [...correct.values()].every(n => n >= QUIZ_PASS_CORRECT);
};

interface PlannedDrive {
  levelId: number;
  /** The cursor the drive was planned at: the one its completion commits from. */
  cursor: CourseCursor;
  drive: CourseDriveRun;
  language: Language;
  attempt: number;
  /** An admin's free replay: outside the course, so it moves no cursor and trains no table. */
  free?: boolean;
}

type QuizState = BriefingCourse['quiz'];

interface CompetencyStoryRunProps {
  routing: StoryRouting;
  account: CourseAccount;
}

/**
 * Story Mode as the per-competency course: Continue
 * takes the participant to wherever their course stands. A stage is its module,
 * its Short Quiz (the gate: 2 of 3 per competency, three attempts, then the
 * module again), its drive and the repeat drives the course decides, then the
 * next stage; after the study's last level (STUDY_LAST_LEVEL), the final exam. No free replay: the course is the
 * whole of Story Mode for an account on it.
 */
const CompetencyStoryRun = ({ routing, account }: CompetencyStoryRunProps) => {
  const { levelId: levelIdParam } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const requestedLevelId = levelIdParam === undefined ? null : Number(levelIdParam);
  const isValidLevel =
    requestedLevelId !== null && Number.isInteger(requestedLevelId) && LEVELS.some(level => level.id === requestedLevelId);
  const activeLevel = isValidLevel ? requestedLevelId : null;

  const { saveLevelResult, totalScore, levelResults } = useProgressStore();
  const { language } = useLanguage();
  const deps = useMemo(() => courseDepsFor(account), [account]);
  const uid = account.uid;

  const [cursor, setCursor] = useState<CourseCursor | null>(null);
  const [error, setError] = useState<Localized | null>(null);
  const [briefed, setBriefed] = useState<{ levelId: number; note: CourseNote } | null>(null);
  const [run, setRun] = useState<PlannedDrive | null>(null);
  const [quiz, setQuiz] = useState<QuizState>({ kind: 'loading' });
  // The open quiz's draw seed, recorded with the sitting (what was shown).
  const quizDrawSeed = useRef<number | null>(null);
  const [finished, setFinished] = useState<{ levelId: number; level: LevelConfig; topics?: string[] } | null>(null);
  const [levelResult, setLevelResult] = useState<LevelResult | null>(null);
  const [resultNote, setResultNote] = useState<Localized | null>(null);
  const [verdicts, setVerdicts] = useState<StoryCourse['verdicts']>(null);
  const [coursePassed, setCoursePassed] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [startedRun, setStartedRun] = useState<number | null>(null);
  const attempts = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    loadCourse(deps, uid)
      .then(loaded => !cancelled && setCursor(loaded))
      .catch(failure => {
        console.error('Failed to load the course:', failure);
        if (!cancelled) setError(m.courseNotLoaded);
      });
    return () => {
      cancelled = true;
    };
  }, [deps, uid]);

  const note = (lines: Localized[]): CourseNote => ({ heading: m.courseHeading, lines });

  /** Plans the drive the cursor is at and opens its briefing. */
  const planDrive = useCallback(
    async (at: CourseCursor, lines: Localized[]) => {
      const drive = await planCourseDrive(deps, uid, at);
      setRun({ levelId: drive.levelId, cursor: at, drive, language, attempt: ++attempts.current });
      setBriefed({ levelId: drive.levelId, note: note(lines) });
      setQuiz({ kind: 'no-quiz' });
      setStartedRun(null);
      navigate(`/play/story/${drive.levelId}/briefing`);
    },
    [deps, uid, language, navigate]
  );

  /** Takes the participant to wherever their course stands, moving it only through its own steps. */
  const enter = useCallback(
    async (from: CourseCursor) => {
      const { phase } = from;
      if (phase.kind === 'CERTIFIED') return setResultNote(m.courseDone);
      if (phase.kind === 'FINAL') return planDrive(from, [m.courseFinal]);
      if (phase.kind === 'MODULE' && phase.level === 0) {
        const next = await markCourseLessonsRead(deps, uid, from);
        setCursor(next);
        return planDrive(next, [m.courseTutorial]);
      }
      if (phase.kind === 'DRIVE' && phase.level === 0) return planDrive(from, [m.courseTutorial]);
      if (phase.kind === 'MODULE' || phase.kind === 'QUIZ') {
        setRun(null);
        setQuiz({ kind: 'loading' });
        setBriefed({ levelId: phase.level, note: note([m.courseModuleThenQuiz]) });
        setStartedRun(null);
        navigate(`/play/story/${phase.level}/briefing`);
        return;
      }
      if (phase.kind === 'QUIZ_REVIEW') {
        const next = await finishCourseQuizReview(deps, uid, from);
        setCursor(next);
        return planDrive(next, [m.courseQuizReview]);
      }
      // DRIVE or REPEAT: any module section the course chose to review is shown first.
      const due = reviewsDue(from);
      const ready = due.length > 0 ? await markCourseReviewShown(deps, uid, from) : from;
      if (ready !== from) setCursor(ready);
      const lines = [phase.kind === 'REPEAT' ? m.courseRepeat(topicsOf(stillOpen(ready))) : m.courseDriveNow];
      if (due.length > 0) lines.push(m.courseReview(topicsOf(due)));
      return planDrive(ready, lines);
    },
    [deps, uid, navigate, planDrive]
  );

  const guarded = useCallback(async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      setError(null);
      await work();
    } catch (failure) {
      console.error('Course step failed:', failure);
      setError(m.levelNotPrepared);
      setCursor(await loadCourse(deps, uid).catch(() => null));
    } finally {
      busy.current = false;
    }
  }, [deps, uid]);

  const continueCourse = useCallback(
    () => void guarded(async () => enter(cursor ?? (await loadCourse(deps, uid)))),
    [guarded, enter, cursor, deps, uid]
  );

  const continueOnArrival = Boolean((location.state as { continueCourse?: boolean } | null)?.continueCourse);
  const arrivalTaken = useRef(false);
  useEffect(() => {
    if (!continueOnArrival || cursor === null || activeLevel !== null || arrivalTaken.current) return;
    arrivalTaken.current = true;
    navigate(location.pathname, { replace: true, state: null });
    continueCourse();
  }, [continueOnArrival, cursor, activeLevel, continueCourse, navigate, location.pathname]);

  // The quiz of a stage being briefed: lessons are marked read as the briefing opens, then the draw is made.
  const quizPhase = cursor && (cursor.phase.kind === 'MODULE' || cursor.phase.kind === 'QUIZ') && cursor.phase.level !== 0;
  // A reload of a run screen has no plan in memory: re-enter the course,
  // which opens the briefing it stands at (with its own quiz) or the map.
  const reentryTaken = useRef(false);
  const reentering = activeLevel !== null && cursor !== null && (!briefed || briefed.levelId !== activeLevel) && !run;
  useEffect(() => {
    if (!reentering || reentryTaken.current || continueOnArrival) return;
    reentryTaken.current = true;
    continueCourse();
  }, [reentering, continueOnArrival, continueCourse]);

  // One quiz load at a time. It runs outside `guarded`: a load dropped
  // because another course step was busy left the quiz loading for ever.
  const quizInFlight = useRef(false);
  const loadQuiz = useCallback(
    (at: CourseCursor, level: LevelConfig) => {
      if (quizInFlight.current) return;
      quizInFlight.current = true;
      void (async () => {
        setQuiz({ kind: 'loading' });
        try {
          const ready = at.phase.kind === 'MODULE' ? await markCourseLessonsRead(deps, uid, at) : at;
          if (ready !== at) setCursor(ready);
          const draw = await withTimeout(openCourseQuiz(deps, uid, ready, level), QUIZ_LOAD_TIMEOUT_MS);
          quizDrawSeed.current = draw.seed;
          if (draw.items.length === 0) {
            // The bank serves no item for any topic still to pass: nothing can
            // be asked, so the course closes those topics for the quiz and
            // goes on to the drive. Shown as a load failure before, it held
            // the drive shut for good (2026-11-18, Level 9).
            const { cursor: next } = await submitCourseQuiz(deps, uid, ready, [], []);
            setCursor(next);
            if (next.phase.kind === 'DRIVE') await planDrive(next, [m.courseDriveNow]);
            else setQuiz({ kind: 'failed' });
            return;
          }
          setQuiz(
            {
                  kind: 'quiz',
                  // The course passes each topic at 2 of its 3 (passesCourseQuiz);
                  // the least that can pass the whole sitting is that per topic,
                  // never every item.
                  quiz: {
                    moduleId: level.moduleId,
                    items: draw.items,
                    itemsPerSitting: draw.items.length,
                    passingScore: QUIZ_PASS_CORRECT * new Set(draw.items.map(item => item.competency)).size,
                  },
                }
          );
        } catch (failure) {
          // The briefing's quiz step shows the retry.
          console.error('Failed to open the course quiz:', failure);
          setQuiz({ kind: 'failed' });
          if (failure instanceof CourseConflictError) setCursor(failure.stored);
        } finally {
          quizInFlight.current = false;
        }
      })();
    },
    [deps, uid, planDrive]
  );

  const briefedLevel = useMemo(() => {
    if (!briefed || briefed.levelId !== activeLevel) return null;
    if (run && run.levelId === activeLevel) return run.drive.level;
    return LEVELS.find(level => level.id === activeLevel) ?? null;
  }, [briefed, run, activeLevel]);

  useEffect(() => {
    if (!quizPhase || !cursor || !briefedLevel || run || quiz.kind !== 'loading') return;
    loadQuiz(cursor, briefedLevel);
  }, [quizPhase, cursor, briefedLevel, run, quiz.kind, loadQuiz]);

  const onQuizFinish = (sitting: QuizSittingDoc) => {
    if (!cursor || quiz.kind !== 'quiz') return;
    const items = quiz.quiz.items;
    const chosen = new Map(sitting.answers.map(answer => [answer.itemId, answer.chosen]));
    void guarded(async () => {
      const { cursor: next } = await submitCourseQuiz(deps, uid, cursor, items, items.map(item => chosen.get(item.id) ?? null),
        quizDrawSeed.current === null ? undefined : { drawSeed: quizDrawSeed.current, sitting });
      setCursor(next);
      if (next.phase.kind === 'DRIVE') await planDrive(next, [m.courseDriveNow]);
      else if (next.phase.kind === 'QUIZ_REVIEW') {
        const reviewed = await finishCourseQuizReview(deps, uid, next);
        setCursor(reviewed);
        await planDrive(reviewed, [m.courseQuizReview]);
      }
    });
  };

  const onQuizRetry = () => {
    if (cursor && briefedLevel && cursor.phase.kind === 'QUIZ') loadQuiz(cursor, briefedLevel);
  };

  const completeRun = (result: LevelResult, telemetry?: LevelFsmTelemetry, play?: PlayConditions) => {
    setLevelResult(result);
    saveLevelResult(result);
    if (!run) return;
    if (run.free) {
      setFinished({ levelId: run.levelId, level: run.drive.level });
      setResultNote(m.replayOutside);
      return;
    }
    setFinished({ levelId: run.levelId, level: run.drive.level, topics: run.drive.composed ? [...new Set(run.drive.composed.items.map(item => item.competency))] : undefined });
    setSaving(true);
    setResultNote(null);
    setVerdicts(null);
    setCoursePassed(null);
    finishCourseDrive(account, run.cursor, run.drive, result, telemetry, run.language, play)
      .then(settled => {
        setCursor(settled.cursor);
        setVerdicts(settled.verdicts.map(v => ({ competency: v.competency, correct: v.correct, total: v.total, passed: v.passed })));
        setCoursePassed(settled.passed);
        // The map keeps the stars the course's own verdict gives, by the one rule.
        saveLevelResult({ ...result, stars: starsForMistakes(settled.passed, mistakesIn(result.logs)) });
        const { phase } = settled.cursor;
        const next =
          phase.kind === 'CERTIFIED' ? m.courseCertified
          : phase.kind === 'FINAL' ? (run.levelId === 12 ? m.courseFinalAgain : m.courseNextFinal)
          : phase.kind === 'REPEAT' ? m.courseNextRepeat(topicsOf(stillOpen(settled.cursor)))
          : m.courseNextStage(phaseLevel(phase) ?? 0);
        // An ended drive's unasked topic is reported with total > 0 and every scenario ungraded.
        const unasked = new Set(settled.verdicts.filter(v => 'ungraded' in v && (v as { ungraded: number }).ungraded >= v.total).map(v => v.competency));
        const reasons = repeatReasons(run.cursor, settled.cursor, run.levelId, unasked);
        setResultNote(reasons.length === 0 ? next : { en: [next.en, ...reasons.map(r => r.en)].join(' ') });
      })
      .catch(async failure => {
        console.error('Failed to save the course drive:', failure);
        setResultNote(m.resultNotSaved);
        setCursor(await loadCourse(deps, uid).catch(() => null));
      })
      .finally(() => setSaving(false));
  };

  const current = run && run.levelId === activeLevel ? run : null;
  const rolled = current?.drive.level ?? (finished && finished.levelId === activeLevel ? finished.level : briefedLevel);
  const shownLanguage = current?.language ?? language;
  const levelConfig = useMemo(() => (rolled ? playableLevel(rolled, shownLanguage) : null), [rolled, shownLanguage]);

  if (levelIdParam !== undefined && !isValidLevel) return <Navigate to="/play/story" replace />;

  const progress = competencyCourseProgressOf(cursor);
  const finishedTopics = finished && finished.levelId === activeLevel ? finished.topics : undefined;
  const course: StoryCourse = {
    frontierLevelId: progress.frontierLevel,
    certified: progress.endReason === 'certified',
    loading: cursor === null,
    openAll: routing.openAll,
    note: briefed && briefed.levelId === activeLevel ? briefed.note : null,
    resultNote,
    saving,
    error,
    continueCourse,
    topics: current?.drive.composed ? [...new Set(current.drive.composed.items.map(item => item.competency))] : finishedTopics,
    verdicts,
    passed: coursePassed,
    // Only a study account's course stops at the study's scope; any other account plays the whole course.
    studyLastLevel: routing.participant ? STUDY_LAST_LEVEL : undefined,
    playFreeReplay: (levelId: number) => {
      // Developers and admins replay anything; any other account outside the study the levels the map opens to it.
      if (!routing.openAll && routing.participant) return;
      const level = LEVELS.find(entry => entry.id === levelId) ?? null;
      if (!level || !cursor) return;
      setRun({ levelId, cursor, drive: { levelId, level, composed: null, attemptSeed: Date.now() }, language, attempt: ++attempts.current, free: true });
      setBriefed({ levelId, note: { heading: m.courseHeading, lines: [m.replayOutside] } });
      setQuiz({ kind: 'no-quiz' });
      setStartedRun(null);
      navigate(`/play/story/${levelId}/briefing`);
    },
  };

  const courseBriefing: BriefingCourse | null =
    briefed && briefed.levelId === activeLevel
      ? {
          quiz,
          passes: passesCourseQuiz,
          onQuizFinish,
          onQuizRetry,
          retryLoad: () => setQuiz({ kind: 'loading' }),
          driveReady: current !== null,
          quizDone: quizBehind(cursor, activeLevel),
          // Before the drive is planned (during the quiz), the count it will
          // have: 3 for each of the stage's topics not yet done, as
          // `driveCompetencies` gives them to `composeDrive`.
          countedScenarios:
            current?.drive.composed?.items.length ??
            (cursor && activeLevel !== null && isCompetencyStage(activeLevel)
              ? STAGE_COMPETENCIES[activeLevel].filter(c => !cursor.stage[c]?.done).length * DRIVE_ITEMS_PER_COMPETENCY
              : null),
          quizAttempt: cursor?.phase.kind === 'QUIZ' && cursor.quiz ? { attempt: cursor.quiz.attempt, remaining: cursor.quiz.remaining } : null,
          topicName: competencyText,
        }
      : null;

  const context: StoryRunContext = {
    activeLevel,
    levelConfig,
    weakArea: null,
    practice: null,
    support: 'full',
    attemptSeed: current?.drive.attemptSeed ?? null,
    priorLogs: NO_PRIOR_LOGS,
    decisionSettled: current !== null,
    levelResult,
    recommendation: null,
    showSaveModal: false,
    dismissSaveModal: () => {},
    startedRun,
    rollNonce: current?.attempt ?? 0,
    totalScore,
    completedLevels: Object.values(levelResults).filter(r => r.completed).length,
    nextLevelId: null,
    beginDrive: setStartedRun,
    completeRun,
    restartAttempt: () => {},
    routing,
    course,
    liveReroll: false,
    courseBriefing,
    courseReentering: reentering,
  };

  return <Outlet context={context} />;
};

export default CompetencyStoryRun;

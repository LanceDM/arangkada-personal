/**
 * The state one pass through story mode carries, shared from `StoryModeLayout`
 * down to the four screens that make up a run.
 *
 * Its own file rather than beside the layout component because a module that
 * exports both a component and a hook trips `react-refresh/only-export-components`.
 */
import type { Localized } from '@/shared/lib/localized';
import { useOutletContext } from 'react-router-dom';
import type { ActionLog, LevelResult } from '@/domain/learner/attempt';
import type { SupportLevel, WeakArea } from '@/domain/learner/competency';
import type {
  BriefingCourse,
  CourseNote,
  LevelConfig,
  LevelFsmTelemetry,
  PlayConditions,
  LevelRecommendation,
  PracticeChoice,
  RoutingGroupResolution,
} from '@/features/driving-sim';

/**
 * Which game this Story Mode runs as. Admin test mode, which may change it,
 * is set in the admin area.
 */
export interface StoryRouting {
  resolution: RoutingGroupResolution;
  /** Every level open as a free replay: a developer build or an admin, never a study participant. */
  openAll: boolean;
  /**
   * A study participant: the course and nothing else, no
   * free replay, and the study's home in place of the map's menu.
   */
  participant: boolean;
}

/** A New group's course: the routing FSM decides each course entry. */
export interface StoryCourse {
  /** The level Continue plays next; null once certified or while loading. */
  frontierLevelId: number | null;
  certified: boolean;
  loading: boolean;
  /** Every level open as a free replay: developers and admins. */
  openAll: boolean;
  /** Why the entry being briefed is the one it is; null for a free replay. */
  note: CourseNote | null;
  /** What Continue leads to, once the finished attempt is saved. */
  resultNote: Localized | null;
  /** The finished attempt is still being saved; Continue waits for it. */
  saving: boolean;
  /** The per-competency course: the topics the drive counted and, once saved, each one's verdict. */
  topics?: readonly string[];
  verdicts?: readonly { competency: string; correct: number; total: number; passed: boolean }[] | null;
  /** The course's own verdict on the drive once saved (every topic 2 of 3; the final's 70%); null until then. */
  passed?: boolean | null;
  /** Something went wrong loading or entering the course. */
  error: Localized | null;
  continueCourse: () => void;
  playFreeReplay: (levelId: number) => void;
  /** The study's scope (STUDY_LAST_LEVEL) on the per-competency course; absent on the frozen design's runs. */
  studyLastLevel?: number;
}

export interface StoryRunContext {
  /** The level named by the URL, already validated against the catalogue. */
  activeLevel: number | null;
  /**
   * The rolled config for this attempt. Built once and held stable across
   * briefing → drive → complete, so a pooled level keeps one roll for all three.
   */
  levelConfig: LevelConfig | null;
  weakArea: WeakArea | null;
  /** The scenario the adaptive layer chose to inject, and the FSM θ it picked. */
  practice: PracticeChoice | null;
  /** How much of the answer every scenario in this attempt shows. */
  support: SupportLevel;
  /** This attempt's seed, once its plan has settled. */
  attemptSeed: number | null;
  /** The graded history the plan read, oldest first; the drive's live estimate reads it too. */
  priorLogs: readonly ActionLog[];
  /**
   * Whether the asynchronous adaptive decision has resolved *for the level the
   * URL currently names*. The drive must not mount until this is true: the
   * decision feeds `levelConfig`, and a config that changes under a running
   * simulation swaps the events array mid-drive.
   */
  decisionSettled: boolean;
  levelResult: LevelResult | null;
  recommendation: LevelRecommendation | null;
  showSaveModal: boolean;
  dismissSaveModal: () => void;
  /** The level whose drive has been legitimately entered from its briefing. */
  startedRun: number | null;
  /** Identifies this attempt; changes on retry so a pooled level re-rolls. */
  rollNonce: number;
  totalScore: number;
  completedLevels: number;
  /** The level after the one the URL names, or null at the end of the ladder. */
  nextLevelId: number | null;

  /** Called by the briefing when the player commits to driving. */
  beginDrive: (levelId: number) => void;
  /**
   * Called by the drive when the run ends. Telemetry is a separate argument
   * rather than a field on the result: the raw transition log is large and must
   * reach persistence without passing through React state or the progress store.
   */
  completeRun: (result: LevelResult, telemetry?: LevelFsmTelemetry, play?: PlayConditions) => void;
  /**
   * Discards the finished attempt so a fresh one can be rolled. Retry, Next and
   * the practice suggestion all mean "that attempt is over, plan another one".
   */
  restartAttempt: () => void;

  routing: StoryRouting;
  /** Null in Legacy, today's game. */
  course: StoryCourse | null;
  /** Whether the drive re-rolls toward a weak competency: Legacy's game only. */
  liveReroll: boolean;
  /** The per-competency course's quiz and drive readiness in the briefing; null in every other run. */
  courseBriefing?: BriefingCourse | null;
  /**
   * The per-competency course has no plan for this route yet (a reload of a
   * run screen): it is re-entering the course, so the briefing waits rather
   * than falling back to a quiz outside the course.
   */
  courseReentering?: boolean;
}

export const useStoryRun = () => useOutletContext<StoryRunContext>();

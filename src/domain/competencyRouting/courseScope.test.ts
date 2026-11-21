import { describe, expect, it } from 'vitest';
import { ALL_COMPETENCIES, COMPETENCY_STAGES, STAGE_COMPETENCIES, type CompetencyStage } from '@/domain/learner/stageCompetencies';
import type { DrivingCompetency } from '@/domain/learner/competency';
import {
  FINAL_STAGE,
  STUDY_LAST_LEVEL,
  driveCompetencies,
  driveCompleted,
  finalCompleted,
  finalMeasured,
  inStudyScope,
  lessonsRead,
  quizSubmitted,
  reviewShown,
  reviewsDue,
  startingCourse,
  unrewardedAtEnd,
  type CompetencyMeasurement,
  type CourseCursor,
} from './course';
import { emptyQTable, type QTable } from './qLearning';

const measured = (competency: DrivingCompetency, correct: number, masteryP: number): CompetencyMeasurement => ({
  competency, accuracy: correct / 3, passed: correct >= 2, masteryP, driveEvidence: 6,
});

/**
 * Plays the whole course from the start through the pure machine: every quiz
 * passed, every drive scored by `score` (so some decisions are practice or
 * review and repeat drives follow), then one final exam measuring all 11
 * competencies, passed. Returns what an analysis counts.
 */
const playCourse = (lastLevel: number, seed: number) => {
  let state = seed;
  const rng = () => ((state = (state * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
  let cursor: CourseCursor = lessonsRead(startingCourse(), lastLevel);
  let table: QTable = emptyQTable();
  let now = 0;
  let decisions = 0;
  let rewards = 0;
  const levelsPlayed: number[] = [];
  cursor = driveCompleted(cursor, { measurements: [], scenarioIds: [], table, rng, now: now++, lastLevel }).cursor;
  for (let guard = 0; guard < 500 && cursor.phase.kind !== 'FINAL'; guard++) {
    const { phase } = cursor;
    if (phase.kind === 'MODULE') {
      cursor = lessonsRead(cursor, lastLevel);
    } else if (phase.kind === 'QUIZ') {
      levelsPlayed.push(phase.level);
      cursor = quizSubmitted(cursor, cursor.quiz!.remaining.flatMap(c => [0, 1, 2].map(i => ({ itemId: `${c}-${phase.level}-${i}`, competency: c, correct: true }))));
    } else if (phase.kind === 'DRIVE' || phase.kind === 'REPEAT') {
      if (reviewsDue(cursor).length > 0) cursor = reviewShown(cursor);
      const measurements = driveCompetencies(cursor).map(c => {
        const correct = Math.floor(rng() * 4);
        return measured(c, correct, 0.3 + 0.6 * rng());
      });
      const outcome = driveCompleted(cursor, { measurements, scenarioIds: [], table, rng, now: now++, lastLevel });
      decisions += outcome.decisions.length;
      rewards += outcome.rewards.length;
      cursor = outcome.cursor;
      table = outcome.table;
    } else {
      throw new Error(`unexpected ${phase.kind}`);
    }
  }
  expect(cursor.phase).toEqual({ kind: 'FINAL' });
  const final = finalMeasured(cursor, ALL_COMPETENCIES.map(c => measured(c, 1, 0.7)), table, now++);
  rewards += final.rewards.length;
  cursor = finalCompleted(final.cursor, true, []);
  // Forced decisions at the attempt cap are logged but never rewarded: they are not the policy's.
  return { cursor, decisions, rewards, levelsPlayed, unrewarded: unrewardedAtEnd(cursor).length };
};

describe("the study's scope (STUDY_LAST_LEVEL)", () => {
  it('is Levels 1-6, and those levels teach and grade all 11 competencies', () => {
    expect(STUDY_LAST_LEVEL).toBe(6);
    const taught = new Set(COMPETENCY_STAGES.filter(stage => stage <= STUDY_LAST_LEVEL).flatMap(stage => STAGE_COMPETENCIES[stage as CompetencyStage]));
    expect([...taught].sort()).toEqual([...ALL_COMPETENCIES].sort());
  });

  it('keeps the tutorial, Levels 1-6 and the final exam in scope, and leaves Levels 7-11 out', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter(level => inStudyScope(level))).toEqual([0, 1, 2, 3, 4, 5, 6, FINAL_STAGE]);
    expect([0, 7, 11, 12].every(level => inStudyScope(level, 11))).toBe(true);
  });

  it('goes from a finished Level 6 to the final exam, not Level 7', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const run = playCourse(STUDY_LAST_LEVEL, seed);
      expect(run.levelsPlayed).toEqual([1, 2, 3, 4, 5, 6]);
      expect(run.cursor.phase).toEqual({ kind: 'CERTIFIED' });
    }
  });

  it('leaves 0 decisions unrewarded through Level 6 and the final exam', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const run = playCourse(STUDY_LAST_LEVEL, seed);
      expect(run.decisions).toBeGreaterThan(0);
      expect(run.unrewarded).toBe(0);
    }
  });

  it('set to 11, plays every level and still settles every decision at the final, as before', () => {
    const run = playCourse(11, 7);
    expect(run.levelsPlayed).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(run.unrewarded).toBe(0);
  });

  it('sends a cursor already past the scope (saved under the longer course) to the final exam', () => {
    const at7: CourseCursor = { ...startingCourse(), phase: { kind: 'MODULE', level: 7 } };
    expect(lessonsRead(at7).phase).toEqual({ kind: 'FINAL' });
    expect(lessonsRead(at7, 11).phase).toEqual({ kind: 'QUIZ', level: 7 });
    // A stage past the scope that was already open ends at the final when it is done.
    const drive8: CourseCursor = { ...startingCourse(), phase: { kind: 'DRIVE', level: 8 }, stage: {} };
    const outcome = driveCompleted(drive8, {
      measurements: STAGE_COMPETENCIES[8].map(c => measured(c, 3, 0.95)), scenarioIds: [], table: emptyQTable(), rng: () => 0.01, now: 0,
    });
    if (driveCompetencies(outcome.cursor).length === 0) expect(outcome.cursor.phase).toEqual({ kind: 'FINAL' });
  });
});

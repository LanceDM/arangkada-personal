/** How a sitting is drawn and scored, and what a failed one points the learner at. */
import type { DrivingCompetency } from '@/domain/learner/competency';
import { getCompetencyLabel } from '@/domain/learner/profile';
import type { ExamQuestion } from './questionBank';
import { fisherYatesShuffle } from './shuffle';

/**
 * A sitting's length: the LTO non-professional written exam's 60 items, as the
 * team states it. Unverified: no source the team holds records the LTO's
 * length or pass mark.
 */
export const EXAM_LENGTH = 60;
/** The team's choice, 1 hour 30 minutes, with no LTO source. */
export const EXAM_TIME_SECONDS = 90 * 60;
/** The team's choice, with no LTO source. */
export const PASS_RATIO = 0.8;

/** The bar for a sitting of this many items: 48 of 60. */
export const passingScoreFor = (questionCount: number): number => Math.ceil(questionCount * PASS_RATIO);

/** The item with its choices in a Fisher–Yates order, `correctIndex` following the right one. */
export const shuffleChoices = (question: ExamQuestion): ExamQuestion => {
  const order = fisherYatesShuffle(question.choices.map((_, i) => i));
  return {
    ...question,
    choices: order.map(i => question.choices[i]),
    correctIndex: order.indexOf(question.correctIndex),
    ...(question.fil && {
      fil: { question: question.fil.question, choices: order.map(i => question.fil!.choices[i]) },
    }),
  };
};

/**
 * One sitting: a uniform Fisher–Yates order of the bank, cut to `EXAM_LENGTH`,
 * each item's choices shuffled too. A bank shorter than that opens no sitting
 * (`null`): nothing is padded and nothing is bundled to stand in.
 */
export const drawSitting = (bank: readonly ExamQuestion[]): ExamQuestion[] | null =>
  bank.length < EXAM_LENGTH ? null : fisherYatesShuffle(bank).slice(0, EXAM_LENGTH).map(shuffleChoices);

export const scoreExam = (questions: ExamQuestion[], answers: (number | null)[]): number =>
  questions.reduce((total, q, i) => (answers[i] === q.correctIndex ? total + 1 : total), 0);

export const wrongQuestionIds = (questions: ExamQuestion[], answers: (number | null)[]): string[] =>
  questions.filter((q, i) => answers[i] !== q.correctIndex).map(q => q.id);

export interface WeakArea {
  competency: DrivingCompetency;
  label: string;
  wrong: number;
  total: number;
}

/** Competencies the learner got wrong, worst first, counted over this sitting. */
export const getWeakAreas = (questions: ExamQuestion[], answers: (number | null)[]): WeakArea[] => {
  const counts = new Map<DrivingCompetency, { wrong: number; total: number }>();
  questions.forEach((q, i) => {
    const c = counts.get(q.competency) ?? { wrong: 0, total: 0 };
    c.total += 1;
    if (answers[i] !== q.correctIndex) c.wrong += 1;
    counts.set(q.competency, c);
  });
  return [...counts.entries()]
    .filter(([, v]) => v.wrong > 0)
    .sort((a, b) => b[1].wrong - a[1].wrong)
    .map(([competency, v]) => ({ competency, label: getCompetencyLabel(competency), ...v }));
};

/**
 * Which story level teaches a competency, for the "practice this" shortcut:
 * the old category map carried over by name, so no new claim is made.
 */
export const COMPETENCY_TO_LEVEL: Partial<Record<DrivingCompetency, number>> = {
  traffic_signals: 1,
  right_of_way: 2,
  pedestrians: 2,
  speed_control: 4,
  road_signs: 3,
  lane_discipline: 4,
  hazard_awareness: 3,
  general_rules: 5,
};

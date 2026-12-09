import { describe, expect, it } from 'vitest';
import type { LearnerIrtDoc } from '@/domain/assessment/learnerIrt';
import { buildProgressReport, type ProgressInput } from './progressReport';
import { interpretLearnerIrt } from './irtInterpretation';
import { summarizeProgress } from './progressSummary';

const input = (over: Partial<ProgressInput> = {}): ProgressInput => ({
  audience: 'learner',
  profile: {
    driver_legality: { p: 0.97, level: 4 },
    road_signs: { p: 0.98, level: 4 },
    traffic_signals: { p: 0.96, level: 4 },
    speed_control: { p: 0.3 },
    parking: { p: 0.65 },
    pedestrians: { p: 0.4 },
  },
  updates: [],
  drives: [
    {
      id: 'drive_DRIVE-1_a',
      levelId: 1,
      timestamp: 200,
      logs: [
        { result: 'correct', competency: 'driver_legality', scenarioId: 'a' },
        { result: 'violation', competency: 'speed_control', scenarioId: 'b' },
      ],
    },
  ],
  quizzes: [{ id: 'quiz_QUIZ-1-a1_x', levelId: 1, attempt: 1, timestamp: 150, answers: [{ result: 'correct', competency: 'driver_legality', itemId: 'i1' }] }],
  preTestSeed: { counts: { driver_legality: { correct: 3, total: 5 } }, timestamp: 100 },
  mockExams: [{ id: 'm1', timestamp: 500, score: 2, passed: false, questionIds: ['q1', 'q2', 'q3'], wrongIds: ['q1'] }],
  itemCompetency: new Map([
    ['q1', 'traffic_signals'],
    ['q2', 'road_signs'],
    ['q3', 'driver_legality'],
  ]),
  tests: { pre: { status: 'finished', finishedAt: 100 }, post: { status: 'finished', finishedAt: 600, block: 'hard' } },
  ...over,
});

const irtDoc: LearnerIrtDoc = {
  schemaVersion: 1,
  source: 'publishLearnerIrt',
  generatedAt: 2000,
  reportGeneratedAt: 1000,
  calibrationId: 'cal-1',
  pre: { theta: 0.5, se: 0.35, score: 35, items: 59 },
  post: { theta: 3, se: 0.4, score: 26, items: 30 },
  gain: { value: 2.5, se: 0.53, beyondError: true },
  difficulties: {
    road_signs: [-2, -1.5],
    driver_legality: [-1, -1.2],
    pedestrians: [-2.5, -2],
    traffic_signals: [2.5, 3],
    speed_control: [2, 2.6],
  },
};

const summarize = (over: Partial<ProgressInput> = {}, withIrt = true) => {
  const report = buildProgressReport(input(over));
  const irt = withIrt ? interpretLearnerIrt(irtDoc) : null;
  return summarizeProgress({ report, irt, irtAvailability: irt ? 'ready' : 'not-published', audience: report.irt.audience });
};

const point = (s: ReturnType<typeof summarize>, id: string) => s.points.find(p => p.id === id);

describe('the summary of every interpretation', () => {
  it('opens with the IRT level, the course mastery and the first thing to work on', () => {
    const s = summarize();
    expect(s.headline).toBe('Proficient overall and 3 of 11 competencies mastered; focus next on Speed Control.');
  });

  it('counts the course mastery levels from BKT', () => {
    expect(point(summarize(), 'course')!.text).toBe('3 of 11 competencies mastered, 1 developing, 2 not yet mastered.');
  });

  it('gives the IRT level before and after, and the change only as the analysis judged it', () => {
    const level = point(summarize(), 'level')!;
    expect(level.text).toMatch(/^Proficient after the course, Developing before: an improvement larger than the margin of error\./);
    expect(level.text).toMatch(/pass mark is 80%/);
    expect(level.sources).toEqual(['IRT', 'Pre-test', 'Post-test']);
  });

  it('says a learner\'s IRT result is not published yet, rather than leaving it out', () => {
    const level = point(summarize({}, false), 'level')!;
    expect(level.text).toMatch(/^Not published yet/);
  });

  it('lists as strengths only what the course, the mock exam and IRT agree on', () => {
    const s = summarize();
    // Traffic Signals is mastered, but missed in the mock exam and a next challenge by IRT.
    expect(s.strengths).toEqual(['Driver Legality', 'Road Signs']);
  });

  it('puts the competency with the most signs first, and says where each sign comes from', () => {
    const s = summarize();
    expect(s.focus[0].competency).toBe('speed_control');
    expect(s.focus[0].reasons.map(r => r.source)).toEqual(['BKT', 'IRT']);
    expect(s.focus[0].action).toBe('review');
    const parking = s.focus.find(f => f.competency === 'parking')!;
    expect(parking.action).toBe('practise');
  });

  it('names where the course and the checks outside it disagree', () => {
    const s = summarize();
    const traffic = s.mixed.find(m => m.competency === 'traffic_signals')!;
    expect(traffic.text).toBe('strong in the course (BKT), but missed in the latest mock exam and a next challenge by IRT');
    const pedestrians = s.mixed.find(m => m.competency === 'pedestrians')!;
    expect(pedestrians.sources).toEqual(['BKT', 'IRT']);
  });

  it('ends with one next step', () => {
    expect(point(summarize(), 'next')!.text).toBe('Review Speed Control first, then review Pedestrian Safety.');
  });

  it('has nothing to flag for an account with no records', () => {
    const s = summarize(
      { profile: null, drives: [], quizzes: [], preTestSeed: null, mockExams: [], tests: { pre: null, post: null } },
      false
    );
    expect(s.headline).toBe('No records yet.');
    expect(point(s, 'next')!.text).toBe('Start with the pre-test, then the course.');
    expect(point(s, 'level')).toBeUndefined();
  });
});

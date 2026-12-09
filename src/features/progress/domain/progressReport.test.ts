import { describe, expect, it } from 'vitest';
import { buildProgressReport, driveKindOf, type ProgressInput } from './progressReport';

const base = (over: Partial<ProgressInput> = {}): ProgressInput => ({
  audience: 'learner',
  profile: {
    driver_legality: { p: 0.97, level: 4, capped: false, startP: 0.4 },
    traffic_signals: { p: 0.62, level: 2, startP: 0.9 },
    speed_control: { p: 0.3 },
  },
  updates: [
    { userSeq: 2, competency: 'driver_legality', source: 'drive', correct: true, pBefore: 0.4, pAfter: 0.8, answeredAt: 20, levelId: 1, scenarioId: 's1', itemId: null },
    { userSeq: 1, competency: 'driver_legality', source: 'pre_test', correct: false, pBefore: 0.3, pAfter: 0.4, answeredAt: 10, levelId: null, scenarioId: null, itemId: null },
    { userSeq: 3, competency: 'driver_legality', source: 'quiz', correct: true, pBefore: 0.8, pAfter: 0.97, answeredAt: 30, levelId: 1, scenarioId: null, itemId: 'L1-DL-01' },
  ],
  drives: [
    {
      id: 'drive_DRIVE-1_abc',
      levelId: 1,
      timestamp: 200,
      logs: [
        { result: 'correct', competency: 'driver_legality', scenarioId: 'a' },
        { result: 'violation', competency: 'driver_legality', scenarioId: 'a' }, // same scenario: counts once, wrong
        { result: 'correct', competency: 'traffic_signals', scenarioId: 'b' },
        { result: 'violation', competency: 'speed_control', standing: true }, // a standing penalty is not a scenario
        { result: 'neutral', competency: 'traffic_signals', scenarioId: 'c' },
      ],
    },
    { id: 'drive_REPEAT-1_def', levelId: 1, timestamp: 300, logs: [{ result: 'correct', competency: 'driver_legality', scenarioId: 'd' }] },
    { id: 'final_FINAL_xyz', levelId: 12, timestamp: 400, logs: [{ result: 'violation', competency: 'speed_control', scenarioId: 'e' }] },
  ],
  quizzes: [
    {
      id: 'quiz_QUIZ-1-a1_c47',
      levelId: 1,
      attempt: 1,
      timestamp: 150,
      answers: [
        { result: 'violation', competency: 'driver_legality', itemId: 'L1-DL-05' },
        { result: 'correct', competency: 'driver_legality', itemId: 'L1-DL-02' },
      ],
    },
  ],
  preTestSeed: { counts: { driver_legality: { correct: 3, total: 5 }, traffic_signals: { correct: 5, total: 5 } }, timestamp: 100 },
  mockExams: [
    { id: 'm1', timestamp: 500, score: 2, passed: false, questionIds: ['q1', 'q2', 'q3', 'q4'], wrongIds: ['q2', 'q4'] },
  ],
  itemCompetency: new Map([
    ['q1', 'traffic_signals'],
    ['q2', 'traffic_signals'],
    ['q3', 'driver_legality'],
    ['q4', 'unknown'],
  ]),
  tests: { pre: { status: 'finished', finishedAt: 100 }, post: { status: 'finished', finishedAt: 600, block: 'medium' } },
  ...over,
});

describe('the progress report', () => {
  it('tells drives, repeat drives and the Final Mission apart by their record id', () => {
    expect(driveKindOf('drive_DRIVE-3_x', 3)).toBe('drive');
    expect(driveKindOf('drive_REPEAT-3_x', 3)).toBe('repeat');
    expect(driveKindOf('final_FINAL_x', 12)).toBe('final');
  });

  it('lists every assessment in time order, each scored per competency', () => {
    const r = buildProgressReport(base());
    expect(r.activities.map(a => a.kind)).toEqual(['pre_test', 'quiz', 'drive', 'repeat', 'final', 'mock_exam', 'post_test']);
    const drive = r.activities.find(a => a.kind === 'drive')!;
    expect(drive.byCompetency).toEqual({ driver_legality: { correct: 0, total: 1 }, traffic_signals: { correct: 1, total: 1 } });
    expect(drive.items.map(i => i.id)).toEqual(['a', 'b']);
    const mock = r.activities.find(a => a.kind === 'mock_exam')!;
    expect([mock.correct, mock.total]).toEqual([2, 4]);
    expect(mock.byCompetency).toEqual({ traffic_signals: { correct: 1, total: 2 }, driver_legality: { correct: 1, total: 1 } });
    expect(r.activities.find(a => a.kind === 'post_test')!.note).toBe('Finished, routed to the medium block');
  });

  it('sums each competency per kind and orders its BKT trajectory by sequence', () => {
    const r = buildProgressReport(base());
    const dl = r.competencies.find(c => c.competency === 'driver_legality')!;
    expect(dl.byKind).toEqual({
      pre_test: { correct: 3, total: 5 },
      quiz: { correct: 1, total: 2 },
      drive: { correct: 0, total: 1 },
      repeat: { correct: 1, total: 1 },
      mock_exam: { correct: 1, total: 1 },
    });
    expect(dl.overall).toEqual({ correct: 6, total: 10 });
    expect(dl.trajectory.map(p => p.p)).toEqual([0.3, 0.4, 0.8, 0.97]);
    expect(dl.trajectory.map(p => p.source)).toEqual(['start', 'pre_test', 'drive', 'quiz']);
  });

  it('tags each competency from mastery and the latest mock exam', () => {
    const r = buildProgressReport(base());
    const tag = (c: string) => r.competencies.find(x => x.competency === c)!;
    expect(tag('driver_legality').tag).toBe('neutral'); // mastered, nothing missed in the mock exam
    expect(tag('traffic_signals').tag).toBe('minor'); // developing, one missed
    expect(tag('traffic_signals').tagBasis).toBe('latest-mock-exam');
    expect(tag('speed_control').tag).toBe('major'); // mastery below 0.50
    expect(tag('speed_control').tagBasis).toBe('mastery');
    expect(r.masteredCount).toBe(1);
    expect(r.meanMastery).toBeCloseTo((0.97 + 0.62 + 0.3) / 3);
  });

  it('shows a learner the post-test block only, never the Rasch analysis', () => {
    const r = buildProgressReport(
      base({ irtPerson: { playerCode: 'P-1', thetaPre: 0, sePre: 0.4, scorePre: 30, itemsPre: 60, thetaPost: 1, sePost: 0.4, scorePost: 20, itemsPost: 30, gain: 1, gainSe: 0.5, gainBeyondError: true } })
    );
    expect(r.irt.person).toBeNull();
    expect(r.irt.postBlock).toBe('medium');
    expect(r.competencies.every(c => c.unexpectedMisses === null)).toBe(true);
  });

  it('gives an admin the sittings, abilities and unexpected misses', () => {
    const r = buildProgressReport(
      base({
        audience: 'admin',
        sittings: {
          pre: { finishedAt: 100, responses: [{ itemId: 't1', competency: 'traffic_signals', correct: false }] },
          post: {
            finishedAt: 600,
            routing: { score: 7, block: 'hard' },
            responses: [
              { itemId: 't2', competency: 'traffic_signals', correct: false },
              { itemId: 't3', competency: 'traffic_signals', correct: false },
              { itemId: 't4', competency: 'driver_legality', correct: true },
            ],
          },
        },
        irtPerson: { playerCode: 'P-1', thetaPre: -0.5, sePre: 0.4, scorePre: 30, itemsPre: 60, thetaPost: 0.5, sePost: 0.4, scorePost: 20, itemsPost: 30, gain: 1, gainSe: 0.5, gainBeyondError: true },
        itemDifficulty: new Map([
          ['t1', -1],
          ['t2', -0.2],
          ['t3', 1.4],
        ]),
      })
    );
    const pre = r.activities.find(a => a.kind === 'pre_test')!;
    expect(pre.items[0]).toMatchObject({ id: 't1', difficulty: -1, unexpected: true });
    const post = r.activities.find(a => a.kind === 'post_test')!;
    expect(post.items.map(i => [i.id, i.unexpected])).toEqual([
      ['t2', true],
      ['t3', false],
      ['t4', null],
    ]);
    const ts = r.competencies.find(c => c.competency === 'traffic_signals')!;
    expect(ts.unexpectedMisses).toBe(1);
    expect(ts.tag).toBe('major');
    expect(r.irt).toMatchObject({ postBlock: 'hard', routingScore: 7 });
    expect(r.irt.person?.gain).toBe(1);
  });

  it('works for an account with nothing taken yet', () => {
    const r = buildProgressReport({
      audience: 'learner',
      profile: null,
      updates: [],
      drives: [],
      quizzes: [],
      preTestSeed: null,
      mockExams: [],
      itemCompetency: new Map(),
      tests: { pre: null, post: null },
    });
    expect(r.activities).toEqual([]);
    expect(r.meanMastery).toBeNull();
    expect(r.competencies).toHaveLength(11);
    expect(r.competencies.every(c => c.tag === 'neutral' && c.mastery === null)).toBe(true);
  });
});

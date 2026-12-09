import { describe, expect, it } from 'vitest';
import { BUNDLED_EXAM_POOL, type ExamQuestion } from './examItems';
import { interpretExam, masteryFromProfile, priorityTag, type MissedItem } from './interpretation';

const q = (id: string, competency: ExamQuestion['competency'], level = 1): ExamQuestion => ({
  id,
  question: `question ${id}`,
  choices: ['a', 'b', 'c', 'd'],
  correctIndex: 0,
  level,
  competency,
  lawCitation: '',
});

const miss = (over: Partial<MissedItem> = {}): MissedItem => ({
  itemId: 'x',
  position: 1,
  question: '',
  level: 1,
  difficulty: null,
  expectedP: null,
  unexpected: null,
  ...over,
});

describe('the priority tag (Table H)', () => {
  it('is major below 0.50 mastery, even with no misses', () => {
    expect(priorityTag({ p: 0.3, level: 1 }, [])).toEqual({ tag: 'major', reasons: ['low-mastery'] });
  });

  it('is major for an unexpected miss, even at high mastery', () => {
    expect(priorityTag({ p: 0.97, level: 4 }, [miss({ unexpected: true })]).tag).toBe('major');
  });

  it('is minor for developing mastery or for misses that were not unexpected', () => {
    expect(priorityTag({ p: 0.6, level: 2 }, []).reasons).toEqual(['developing-mastery']);
    expect(priorityTag({ p: 0.9, level: 3 }, [miss({ unexpected: false })])).toEqual({ tag: 'minor', reasons: ['missed-items'] });
  });

  it('is neutral at 0.80 or higher with nothing missed', () => {
    expect(priorityTag({ p: 0.8, level: 3 }, [])).toEqual({ tag: 'neutral', reasons: ['mastered-no-miss'] });
  });

  it('uses the answers alone when there is no mastery', () => {
    expect(priorityTag(null, []).tag).toBe('neutral');
    expect(priorityTag(null, [miss()]).tag).toBe('minor');
  });
});

describe('the exam interpretation', () => {
  const questions = [
    q('L1-DL-01', 'driver_legality'),
    q('L1-DL-02', 'driver_legality'),
    q('L3-TS-01', 'traffic_signals', 3),
    q('L3-TS-02', 'traffic_signals', 3),
    q('L5-RW-01', 'right_of_way', 5),
    q('OLD-1', undefined),
  ];
  // DL: 2/2, TS: 0/2, RW: 0/1, untagged item ignored
  const answers = [0, 0, 1, null, 2, 0];
  const mastery = masteryFromProfile({
    driver_legality: { p: 0.96 },
    traffic_signals: { p: 0.85, level: 3 },
    right_of_way: { p: 0.4 },
  });

  it('groups by competency, orders major first, and flags a mastery-exam disagreement', () => {
    const out = interpretExam(questions, answers, mastery);
    expect(out.untagged).toBe(1);
    expect(out.usedMastery).toBe(true);
    expect(out.usedIrt).toBe(false);
    expect(out.rows.map(r => [r.competency, r.tag, `${r.correct}/${r.total}`])).toEqual([
      ['right_of_way', 'major', '0/1'],
      ['traffic_signals', 'minor', '0/2'],
      ['driver_legality', 'neutral', '2/2'],
    ]);
    const ts = out.rows.find(r => r.competency === 'traffic_signals')!;
    expect(ts.disagrees).toBe(true);
    expect(ts.missed.map(m => m.position)).toEqual([3, 4]);
  });

  it('with IRT, marks a miss below the ability as unexpected and lists the easiest first', () => {
    const b: Record<string, number> = { 'L3-TS-01': 0.8, 'L3-TS-02': -1.2 };
    const out = interpretExam(questions, answers, mastery, { ability: 0.5, difficulty: id => b[id] ?? null });
    const ts = out.rows.find(r => r.competency === 'traffic_signals')!;
    expect(out.usedIrt).toBe(true);
    expect(ts.tag).toBe('major');
    expect(ts.reasons).toContain('unexpected-miss');
    expect(ts.missed.map(m => [m.itemId, m.unexpected])).toEqual([
      ['L3-TS-02', true],
      ['L3-TS-01', false],
    ]);
    expect(ts.missed[0].expectedP).toBeGreaterThan(0.5);
  });

  it('works for a guest with no mastery record', () => {
    const out = interpretExam(questions, answers, null);
    expect(out.usedMastery).toBe(false);
    expect(out.rows.find(r => r.competency === 'driver_legality')!.tag).toBe('neutral');
    expect(out.rows.find(r => r.competency === 'traffic_signals')!.tag).toBe('minor');
  });

  it('every bundled exam item carries a competency', () => {
    expect(BUNDLED_EXAM_POOL.every(item => item.competency)).toBe(true);
  });
});

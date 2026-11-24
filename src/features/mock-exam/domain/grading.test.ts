import { describe, expect, it } from 'vitest';
import { drawSitting, EXAM_LENGTH, getWeakAreas, passingScoreFor, shuffleChoices } from './grading';
import { questionIn, type ExamQuestion } from './questionBank';

const bankOf = (n: number): ExamQuestion[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `Q${i + 1}`,
    question: `Question ${i + 1}`,
    choices: ['right', 'wrong a', 'wrong b', 'wrong c'],
    correctIndex: 0,
    lawCitation: 'RA 4136',
    competency: i % 2 ? 'road_signs' : 'right_of_way',
    image: '',
  }));

describe('a mock-exam sitting', () => {
  it('asks 60 distinct items from a larger bank, passing at 48 (80%)', () => {
    const sitting = drawSitting(bankOf(226))!;
    expect(EXAM_LENGTH).toBe(60);
    expect(sitting).toHaveLength(60);
    expect(new Set(sitting.map(q => q.id)).size).toBe(60);
    expect(passingScoreFor(sitting.length)).toBe(48);
  });

  it('opens nothing from a bank under 60, and never pads it', () => {
    expect(drawSitting(bankOf(59))).toBeNull();
    expect(drawSitting([])).toBeNull();
    expect(drawSitting(bankOf(60))).toHaveLength(60);
  });
});

describe('choice order', () => {
  it('keeps every item answerable: the right choice survives every shuffle', () => {
    for (let run = 0; run < 50; run += 1) {
      for (const q of drawSitting(bankOf(60))!) {
        expect([...q.choices].sort()).toEqual(['right', 'wrong a', 'wrong b', 'wrong c']);
        expect(q.choices[q.correctIndex]).toBe('right');
      }
    }
  });

  it('moves the right answer around', () => {
    const q = bankOf(1)[0];
    const seen = new Set(Array.from({ length: 200 }, () => shuffleChoices(q).correctIndex));
    expect(seen.size).toBe(q.choices.length);
  });
});

describe('weak areas', () => {
  it('counts over the sitting, worst first', () => {
    const qs = bankOf(4); // right_of_way, road_signs, right_of_way, road_signs
    const areas = getWeakAreas(qs, [1, 1, 1, 0]);
    expect(areas).toEqual([
      { competency: 'right_of_way', label: 'Right of Way', wrong: 2, total: 2 },
      { competency: 'road_signs', label: 'Road Signs', wrong: 1, total: 2 },
    ]);
  });
});

describe('the Filipino text', () => {
  it('keeps its choices in step with the English through the shuffle', () => {
    const q = { ...bankOf(1)[0], fil: { question: 'FIL question', choices: ['FIL right', 'FIL a', 'FIL b', 'FIL c'] } };
    for (let run = 0; run < 50; run += 1) {
      const s = shuffleChoices(q);
      expect(s.fil!.choices[s.correctIndex]).toBe('FIL right');
      s.choices.forEach((c, i) => expect(s.fil!.choices[i]).toBe(`FIL ${c === 'right' ? 'right' : c.slice(-1)}`));
      expect(questionIn(s, 'fil').choices).toBe(s.fil!.choices);
    }
    expect(questionIn(bankOf(1)[0], 'fil').question).toBe('Question 1');
  });
});

import { describe, expect, it } from 'vitest';
import { dayNumber, itemForDate, scenarioOf, type DailyItem } from './dailyItem';

const item = (id: string, fil = false): DailyItem => ({
  id,
  question: `Q ${id}`,
  choices: ['right', 'wrong a', 'wrong b'],
  correctIndex: 0,
  explanation: 'why',
  lawCitation: 'RA 4136',
  ...(fil && { fil: { question: `FIL ${id}`, choices: ['FIL right', 'FIL a', 'FIL b'], explanation: 'FIL why' } }),
});

describe("the day's item", () => {
  const bank = ['C3', 'A1', 'B2', 'D4'].map(id => item(id));

  it('is the same for a day whatever order the bank arrives in', () => {
    expect(itemForDate(bank, '2026-11-24')).toBe(itemForDate([...bank].reverse(), '2026-11-24'));
  });

  it('steps through the whole bank before repeating, across month and year ends', () => {
    expect(dayNumber('2027-01-01') - dayNumber('2026-12-31')).toBe(1);
    const days = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map(d => itemForDate(bank, d)!.id);
    expect(new Set(days).size).toBe(4);
    expect(itemForDate(bank, '2027-01-03')!.id).toBe(days[0]);
  });

  it('is none from an empty bank', () => {
    expect(itemForDate([], '2026-11-24')).toBeNull();
  });
});

describe('the item as shown', () => {
  it('follows the given choice order and keeps which one is correct', () => {
    const shown = scenarioOf(item('A1'), [2, 0, 1], 'en');
    expect(shown.choices.map(c => c.label)).toEqual(['wrong b', 'right', 'wrong a']);
    expect(shown.choices.map(c => c.correct)).toEqual([false, true, false]);
    expect(shown.lawCitation).toBe('RA 4136');
  });

  it('shows the Filipino when chosen and written, English otherwise', () => {
    const fil = scenarioOf(item('A1', true), [1, 0, 2], 'fil');
    expect(fil.scenario).toBe('FIL A1');
    expect(fil.choices.map(c => c.label)).toEqual(['FIL a', 'FIL right', 'FIL b']);
    expect(fil.choices[1]).toMatchObject({ correct: true, explanation: 'FIL why' });
    expect(scenarioOf(item('A1'), [0, 1, 2], 'fil').scenario).toBe('Q A1');
    expect(scenarioOf(item('A1', true), [0, 1, 2], 'en').scenario).toBe('Q A1');
  });
});

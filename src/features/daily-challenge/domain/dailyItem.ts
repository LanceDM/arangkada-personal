/**
 * The day's item, drawn from the Short Quiz's bank (`quiz_items`,
 * `use == 'quiz'` only): never a pre/post-test item, and nothing
 * bundled to stand in for it.
 */
import type { DailyScenario } from './dailyScenarios';

export interface DailyItem {
  id: string;
  question: string;
  choices: string[];
  correctIndex: number;
  /** The bank's explanation, which may be empty. */
  explanation: string;
  lawCitation: string;
  /** The team's Filipino where it may be shown, choices in the English's order. */
  fil?: { question: string; choices: string[]; explanation: string };
}

/** Days since 1970-01-01 for a YYYY-MM-DD key: consecutive days differ by one. */
export const dayNumber = (dateKey: string): number => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000);
};

/**
 * The item a day shows: the bank in id order, stepped one item per day, so the
 * same day is the same item for everyone and no item repeats until the bank has
 * gone round. Adding or switching off an item can move the days after it.
 */
export const itemForDate = (bank: readonly DailyItem[], dateKey: string): DailyItem | null => {
  if (bank.length === 0) return null;
  const ordered = [...bank].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return ordered[((dayNumber(dateKey) % ordered.length) + ordered.length) % ordered.length];
};

/**
 * The item as the screen shows it, in the language chosen and with its choices
 * in `order` (indices into the authored choices). English where it has no
 * Filipino. The one explanation is shown whichever choice was picked.
 */
export const scenarioOf = (item: DailyItem, order: readonly number[], language: 'en' | 'fil'): DailyScenario => {
  const text = language === 'fil' && item.fil ? item.fil : item;
  return {
    id: item.id,
    scenario: text.question,
    choices: order.map(i => ({ label: text.choices[i], correct: i === item.correctIndex, explanation: text.explanation })),
    lawCitation: item.lawCitation,
  };
};

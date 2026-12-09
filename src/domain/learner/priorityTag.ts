/**
 * Which competencies a learner should work on first (panel comment, final
 * defense 2026-12-04), shared by the post-exam interpretation and the progress
 * report so both tag the same way.
 *
 *  - major: mastery below 0.50, or an unexpected miss (IRT: an item whose
 *    difficulty is below the learner's ability, answered wrong);
 *  - minor: mastery 0.50 to 0.79, or any other missed item;
 *  - neutral: mastery 0.80 or higher and nothing missed.
 *
 * The cutoffs are the Q-state's mastery levels (competencyRouting/mastery).
 */
import { MASTERY_CUTOFFS } from '@/domain/competencyRouting/mastery';

export type PriorityTag = 'major' | 'minor' | 'neutral';

export type TagReason =
  | 'low-mastery'
  | 'unexpected-miss'
  | 'developing-mastery'
  | 'missed-items'
  | 'mastered-no-miss'
  | 'no-miss';

/**
 * The tag for one competency. `p` is its BKT mastery (null when unknown),
 * `missed` how many of its items were answered wrong in the sitting read, and
 * `unexpected` whether any of those was an unexpected miss.
 */
export const priorityFor = (
  p: number | null,
  missed: number,
  unexpected: boolean
): { tag: PriorityTag; reasons: TagReason[] } => {
  const reasons: TagReason[] = [];
  if (p !== null && p < MASTERY_CUTOFFS.developing) reasons.push('low-mastery');
  if (unexpected) reasons.push('unexpected-miss');
  if (reasons.length) return { tag: 'major', reasons };

  if (p !== null && p < MASTERY_CUTOFFS.connecting) reasons.push('developing-mastery');
  if (missed > 0) reasons.push('missed-items');
  if (reasons.length) return { tag: 'minor', reasons };

  return { tag: 'neutral', reasons: [p !== null ? 'mastered-no-miss' : 'no-miss'] };
};

/** What a reason means, in the learner's words. */
export const REASON_TEXT: Record<TagReason, string> = {
  'low-mastery': 'Your mastery of this competency is still low (below 0.50).',
  'unexpected-miss': 'You missed an item that was easy for your level, a sign of a real gap.',
  'developing-mastery': 'Your mastery is still developing (0.50 to 0.79).',
  'missed-items': 'You missed some items in this competency.',
  'mastered-no-miss': 'Strong mastery and no misses.',
  'no-miss': 'No misses in this sitting.',
};

export const TAG_TEXT: Record<PriorityTag, { label: string; advice: string }> = {
  major: { label: 'Major', advice: 'Review first' },
  minor: { label: 'Minor', advice: 'Practise further' },
  neutral: { label: 'Neutral', advice: 'No action needed' },
};

/** Rasch (1PL): the chance a learner of ability theta answers an item of difficulty b. */
export const raschProbability = (theta: number, b: number): number => 1 / (1 + Math.exp(-(theta - b)));

/**
 * The learner's interpretation of a finished mock exam, per competency
 * (panel comment, final defense 2026-12-04): which competencies to work on
 * first, and why.
 *
 * Three things the system already has are read together:
 *  - the exam answers: each bank item carries one competency, so a sitting
 *    gives items correct out of asked per competency;
 *  - BKT: the learner's mastery P(L) of each competency, from their own record
 *    (`users/{uid}/bkt/profile`). The mock exam is not BKT evidence, so the
 *    answers here are an independent check of that estimate;
 *  - IRT, when item difficulties and an ability estimate are supplied: under
 *    Rasch a learner is more likely than not to answer an item whose difficulty
 *    is below their ability, so missing one is an unexpected miss.
 *
 * Priority tags (staging doc, Table H):
 *  - major: mastery below 0.50, or an unexpected miss (IRT);
 *  - minor: mastery 0.50 to 0.79, or any other missed item;
 *  - neutral: mastery 0.80 or higher and nothing missed.
 * The cutoffs are the Q-state's mastery levels (competencyRouting/mastery).
 *
 * Pure: no I/O. The hook supplies the mastery and, when available, the IRT inputs.
 */
import type { DrivingCompetency } from '@/domain/learner/competency';
import { getCompetencyLabel } from '@/domain/learner/profile';
import { MASTERY_CUTOFFS, masteryLevel, type MasteryLevel } from '@/domain/competencyRouting/mastery';
import type { ExamQuestion } from './questionBank';
import { COMPETENCY_TO_LEVEL } from './grading';

/** Rasch (1PL): the chance a learner of ability theta answers an item of difficulty b. */
const raschProbability = (theta: number, b: number): number => 1 / (1 + Math.exp(-(theta - b)));

export type PriorityTag = 'major' | 'minor' | 'neutral';

/** A competency's mastery as the learner's BKT record holds it. */
export interface CompetencyMastery {
  p: number;
  /** The Q-state's level (already capped by the drive-evidence rule on the record). */
  level: MasteryLevel;
}

export type MasteryByCompetency = Partial<Record<DrivingCompetency, CompetencyMastery>>;

/** IRT inputs: the learner's ability and each item's Rasch difficulty, both in logits. */
export interface IrtInputs {
  ability: number;
  /** null for an item with no calibrated difficulty. */
  difficulty: (itemId: string) => number | null;
}

export interface MissedItem {
  itemId: string;
  /** 1-based position on the paper. */
  position: number;
  question: string;
  /** The story level that teaches its competency, for the practice shortcut; null when none does. */
  level: number | null;
  difficulty: number | null;
  /** P(correct) under Rasch at the learner's ability; null without IRT. */
  expectedP: number | null;
  /** Expected to be answered correctly (difficulty below ability); null without IRT. */
  unexpected: boolean | null;
}

export type TagReason =
  | 'low-mastery'
  | 'unexpected-miss'
  | 'developing-mastery'
  | 'missed-items'
  | 'mastered-no-miss'
  | 'no-miss';

export interface CompetencyInterpretation {
  competency: DrivingCompetency;
  label: string;
  correct: number;
  total: number;
  mastery: CompetencyMastery | null;
  tag: PriorityTag;
  reasons: TagReason[];
  /** Missed items, easiest first when difficulties are known, otherwise in paper order. */
  missed: MissedItem[];
  /**
   * High mastery (0.80 or more) but at most half of this sitting's items correct:
   * the exam disagrees with the estimate, worth flagging to the learner.
   */
  disagrees: boolean;
}

export interface ExamInterpretation {
  rows: CompetencyInterpretation[];
  /** Whether mastery and IRT were part of it, so the page can say what it used. */
  usedMastery: boolean;
  usedIrt: boolean;
  /** Items without a competency tag (an old served item), left out of the rows. */
  untagged: number;
}

const TAG_ORDER: Record<PriorityTag, number> = { major: 0, minor: 1, neutral: 2 };

/** The tag and its reasons for one competency (Table H). */
export const priorityTag = (
  mastery: CompetencyMastery | null,
  missed: readonly MissedItem[]
): { tag: PriorityTag; reasons: TagReason[] } => {
  const p = mastery?.p ?? null;
  const reasons: TagReason[] = [];
  if (p !== null && p < MASTERY_CUTOFFS.developing) reasons.push('low-mastery');
  if (missed.some(m => m.unexpected === true)) reasons.push('unexpected-miss');
  if (reasons.length) return { tag: 'major', reasons };

  if (p !== null && p < MASTERY_CUTOFFS.connecting) reasons.push('developing-mastery');
  if (missed.length) reasons.push('missed-items');
  if (reasons.length) return { tag: 'minor', reasons };

  return { tag: 'neutral', reasons: [p !== null ? 'mastered-no-miss' : 'no-miss'] };
};

export const interpretExam = (
  questions: readonly ExamQuestion[],
  answers: readonly (number | null)[],
  mastery: MasteryByCompetency | null,
  irt: IrtInputs | null = null
): ExamInterpretation => {
  const groups = new Map<DrivingCompetency, { correct: number; total: number; missed: MissedItem[] }>();
  let untagged = 0;

  questions.forEach((q, i) => {
    if (!q.competency) {
      untagged += 1;
      return;
    }
    const g = groups.get(q.competency) ?? { correct: 0, total: 0, missed: [] };
    g.total += 1;
    if (answers[i] === q.correctIndex) {
      g.correct += 1;
    } else {
      const b = irt ? irt.difficulty(q.id) : null;
      const expectedP = irt && b !== null ? raschProbability(irt.ability, b) : null;
      g.missed.push({
        itemId: q.id,
        position: i + 1,
        question: q.question,
        level: COMPETENCY_TO_LEVEL[q.competency] ?? null,
        difficulty: b,
        expectedP,
        unexpected: irt && b !== null ? b < irt.ability : null,
      });
    }
    groups.set(q.competency, g);
  });

  const rows = [...groups.entries()].map(([competency, g]): CompetencyInterpretation => {
    const m = mastery?.[competency] ?? null;
    // Easiest first: a known difficulty sorts before an unknown one; ties keep paper order.
    const missed = [...g.missed].sort(
      (a, b) =>
        (a.difficulty === null ? 1 : 0) - (b.difficulty === null ? 1 : 0) ||
        (a.difficulty ?? 0) - (b.difficulty ?? 0) ||
        a.position - b.position
    );
    const { tag, reasons } = priorityTag(m, missed);
    return {
      competency,
      label: getCompetencyLabel(competency),
      correct: g.correct,
      total: g.total,
      mastery: m,
      tag,
      reasons,
      missed,
      disagrees: m !== null && m.p >= MASTERY_CUTOFFS.connecting && g.correct * 2 <= g.total && g.total >= 2,
    };
  });

  rows.sort(
    (a, b) =>
      TAG_ORDER[a.tag] - TAG_ORDER[b.tag] ||
      a.correct / a.total - b.correct / b.total ||
      (a.mastery?.p ?? 1) - (b.mastery?.p ?? 1) ||
      a.label.localeCompare(b.label)
  );

  return {
    rows,
    usedMastery: mastery !== null && rows.some(r => r.mastery !== null),
    usedIrt: irt !== null && rows.some(r => r.missed.some(m => m.difficulty !== null)),
    untagged,
  };
};

/** A BKT record's competencies as this module reads them; a P(L) alone is levelled here. */
export const masteryFromProfile = (
  competencies: Partial<Record<DrivingCompetency, { p: number; level?: MasteryLevel }>> | null | undefined
): MasteryByCompetency | null => {
  if (!competencies) return null;
  const out: MasteryByCompetency = {};
  for (const [c, v] of Object.entries(competencies) as [DrivingCompetency, { p: number; level?: MasteryLevel }][]) {
    if (v && Number.isFinite(v.p)) out[c] = { p: v.p, level: v.level ?? masteryLevel(v.p) };
  }
  return Object.keys(out).length ? out : null;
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

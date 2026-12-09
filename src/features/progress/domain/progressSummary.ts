/**
 * One summary of every interpretation the progress report makes: BKT mastery,
 * the priority tags (mastery with the latest mock exam, and for an admin the
 * post-test's unexpected misses), the scores of each kind of assessment, and
 * the IRT level and per-competency standing.
 *
 * It adds no new measure. It reads what the report and the IRT
 * interpretation already say, puts them side by side, and names where they
 * agree (strengths, what to focus on) and where they do not (mixed signals).
 *
 * Pure: no I/O.
 */
import type { DrivingCompetency } from '@/domain/learner/competency';
import { MASTERY_CUTOFFS, type MasteryLevel } from '@/domain/competencyRouting/mastery';
import type { PriorityTag } from '@/domain/learner/priorityTag';
import type { Activity, ActivityKind, Audience, CompetencyProgress, ProgressReport } from './progressReport';
import { BAND_TEXT, sharePercent, type CompetencyIrt, type IrtInterpretation } from './irtInterpretation';

export type SummarySource = 'BKT' | 'IRT' | 'Pre-test' | 'Short quizzes' | 'Drives' | 'Final Mission' | 'Mock exam' | 'Post-test';

/** Whether the IRT part has anything to read. */
export type IrtAvailability = 'ready' | 'not-published' | 'not-analysed';

export interface FocusEntry {
  competency: DrivingCompetency;
  label: string;
  tag: PriorityTag;
  /** Why it is listed, each with the source that says so. */
  reasons: { source: SummarySource; text: string }[];
  /** Review first (a major sign) or practise. */
  action: 'review' | 'practise';
}

export interface MixedSignal {
  competency: DrivingCompetency;
  label: string;
  text: string;
  sources: SummarySource[];
}

export type SummaryPointId = 'course' | 'level' | 'scores' | 'strengths' | 'focus' | 'mixed' | 'next';

export interface SummaryPoint {
  id: SummaryPointId;
  title: string;
  text: string;
  sources: SummarySource[];
}

export interface ProgressSummary {
  headline: string;
  points: SummaryPoint[];
  strengths: string[];
  focus: FocusEntry[];
  mixed: MixedSignal[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;


const listText = (labels: readonly string[], max = 4): string =>
  labels.length <= max ? joinAnd(labels) : `${labels.slice(0, max).join(', ')} and ${labels.length - max} more`;

const joinAnd = (xs: readonly string[]): string =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

const latestOf = (activities: readonly Activity[], kind: ActivityKind): Activity | null =>
  [...activities].reverse().find(a => a.kind === kind && a.total > 0) ?? null;

const scoresText = (activities: readonly Activity[]): { text: string; sources: SummarySource[] } => {
  const parts: string[] = [];
  const sources: SummarySource[] = [];
  const pre = latestOf(activities, 'pre_test');
  if (pre) {
    parts.push(`Pre-test ${pre.correct}/${pre.total}`);
    sources.push('Pre-test');
  }
  const sumOf = (kinds: readonly ActivityKind[]) =>
    activities.filter(a => kinds.includes(a.kind)).reduce((t, a) => ({ correct: t.correct + a.correct, total: t.total + a.total }), { correct: 0, total: 0 });
  const quizzes = sumOf(['quiz']);
  if (quizzes.total) {
    parts.push(`short quizzes ${pct(quizzes.correct / quizzes.total)} of ${quizzes.total} answers`);
    sources.push('Short quizzes');
  }
  const drives = sumOf(['drive', 'repeat']);
  if (drives.total) {
    parts.push(`drives ${pct(drives.correct / drives.total)} of ${drives.total} scenarios`);
    sources.push('Drives');
  }
  const final = latestOf(activities, 'final');
  if (final) {
    parts.push(`Final Mission ${final.correct}/${final.total}`);
    sources.push('Final Mission');
  }
  const mock = latestOf(activities, 'mock_exam');
  if (mock) {
    parts.push(`latest mock exam ${mock.correct}/${mock.total}${mock.note ? `, ${mock.note.toLowerCase()}` : ''}`);
    sources.push('Mock exam');
  }
  const post = latestOf(activities, 'post_test');
  if (post) {
    parts.push(`post-test ${post.correct}/${post.total}`);
    sources.push('Post-test');
  }
  const text = parts.join(' · ');
  return { text: text ? text.charAt(0).toUpperCase() + text.slice(1) + '.' : '', sources };
};

const masteryCounts = (rows: readonly CompetencyProgress[]) => {
  const counts: Record<MasteryLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  rows.forEach(r => r.mastery && (counts[r.mastery.level] += 1));
  return counts;
};

export interface SummaryInput {
  report: ProgressReport;
  irt: IrtInterpretation | null;
  irtAvailability: IrtAvailability;
  audience: Audience;
}

export const summarizeProgress = ({ report, irt, irtAvailability, audience }: SummaryInput): ProgressSummary => {
  const learner = audience === 'learner';
  const points: SummaryPoint[] = [];
  const irtByCompetency = new Map<DrivingCompetency, CompetencyIrt>((irt?.competencies ?? []).map(c => [c.competency, c]));
  const latestMock = latestOf(report.activities, 'mock_exam');
  const total = report.competencies.length;

  // Course mastery (BKT).
  const counts = masteryCounts(report.competencies);
  const tracked = counts[1] + counts[2] + counts[3] + counts[4];
  points.push({
    id: 'course',
    title: 'Course mastery (BKT)',
    text: tracked
      ? `${counts[4]} of ${total} competencies mastered` +
        [
          counts[3] ? `${counts[3]} nearly mastered` : null,
          counts[2] ? `${counts[2]} developing` : null,
          counts[1] ? `${counts[1]} not yet mastered` : null,
        ]
          .filter(Boolean)
          .map(s => `, ${s}`)
          .join('') +
        '.'
      : 'No mastery record yet. Mastery starts from the pre-test and grows with each short quiz and drive.',
    sources: ['BKT'],
  });

  // Knowledge level (IRT).
  if (irt) {
    const latest = irt.after ?? irt.before;
    const changeShort =
      irt.change === 'improved'
        ? 'an improvement larger than the margin of error'
        : irt.change === 'dropped'
          ? 'lower than before, beyond the margin of error'
          : irt.change === 'no-measurable-change'
            ? 'no measurable change'
            : null;
    const levelText = irt.after
      ? `${BAND_TEXT[irt.after.band].label} after the course, ${BAND_TEXT[irt.before.band].label} before${changeShort ? `: ${changeShort}` : ''}.`
      : `${BAND_TEXT[irt.before.band].label} on the pre-test. The post-test result is not in yet.`;
    points.push({
      id: 'level',
      title: 'Knowledge level (IRT)',
      text: `${levelText} Expected to answer about ${sharePercent(latest.share)} of the study's test questions correctly (likely ${sharePercent(latest.shareLow)} to ${sharePercent(latest.shareHigh)}); the pass mark is ${sharePercent(irt.passAt)}.`,
      sources: ['IRT', ...(irt.after ? (['Pre-test', 'Post-test'] as const) : (['Pre-test'] as const))],
    });
  } else if (irtAvailability === 'not-published' && report.irt.preStatus) {
    points.push({
      id: 'level',
      title: 'Knowledge level (IRT)',
      text: learner
        ? 'Not published yet. The research team publishes it once the tests are scored with the Rasch model.'
        : 'This account has no row in the published Rasch analysis yet.',
      sources: ['IRT'],
    });
  } else if (irtAvailability === 'not-analysed' && report.irt.preStatus) {
    points.push({
      id: 'level',
      title: 'Knowledge level (IRT)',
      text: 'This account has no row in the published Rasch analysis (no study code, or not yet analysed).',
      sources: ['IRT'],
    });
  }

  // Scores of each kind of assessment.
  const scores = scoresText(report.activities);
  if (scores.text) points.push({ id: 'scores', title: 'Assessments', text: scores.text, sources: scores.sources });

  // Strengths: mastered in the course, nothing missed, and not a next challenge by IRT.
  const strengths = report.competencies
    .filter(c => c.mastery?.level === 4 && c.tag === 'neutral' && irtByCompetency.get(c.competency)?.standing !== 'challenge')
    .map(c => c.label);
  if (strengths.length) {
    points.push({
      id: 'strengths',
      title: 'Strengths',
      text: `${listText(strengths)}: mastered in the course${latestMock ? ', none missed in the latest mock exam' : ''}${irt ? ', and not a next challenge by IRT' : ''}.`,
      sources: ['BKT', ...(latestMock ? (['Mock exam'] as const) : []), ...(irt ? (['IRT'] as const) : [])],
    });
  }

  // Focus: every sign that a competency needs work, strongest first.
  const focus: (FocusEntry & { weight: number; p: number })[] = [];
  for (const c of report.competencies) {
    const reasons: FocusEntry['reasons'] = [];
    let weight = 0;
    const p = c.mastery?.p ?? null;
    if (p !== null && p < MASTERY_CUTOFFS.developing) {
      reasons.push({ source: 'BKT', text: 'mastery below 0.50' });
      weight += 2;
    } else if (p !== null && p < MASTERY_CUTOFFS.connecting) {
      reasons.push({ source: 'BKT', text: 'mastery still developing' });
      weight += 1;
    }
    const mockTally = latestMock?.byCompetency[c.competency];
    const missed = mockTally ? mockTally.total - mockTally.correct : 0;
    if (missed > 0) {
      reasons.push({ source: 'Mock exam', text: `${missed} missed in the latest mock exam` });
      weight += 1;
    }
    if ((c.unexpectedMisses ?? 0) > 0) {
      reasons.push({ source: 'Post-test', text: `${c.unexpectedMisses} post-test question${c.unexpectedMisses === 1 ? '' : 's'} missed though easy for their level` });
      weight += 2;
    }
    if (irtByCompetency.get(c.competency)?.standing === 'challenge') {
      reasons.push({ source: 'IRT', text: 'a next challenge by IRT' });
      weight += 1;
    }
    if (reasons.length) {
      focus.push({
        competency: c.competency,
        label: c.label,
        tag: c.tag,
        reasons,
        action: c.tag === 'major' ? 'review' : 'practise',
        weight,
        p: p ?? 1,
      });
    }
  }
  // The priority tag first (Major: review first), then how many signs, and how strong.
  const TAG_RANK: Record<PriorityTag, number> = { major: 0, minor: 1, neutral: 2 };
  focus.sort(
    (a, b) =>
      TAG_RANK[a.tag] - TAG_RANK[b.tag] || b.weight - a.weight || b.reasons.length - a.reasons.length || a.p - b.p || a.label.localeCompare(b.label)
  );
  if (focus.length) {
    const shown = focus.slice(0, 4);
    points.push({
      id: 'focus',
      title: 'Focus on',
      text:
        shown.map(f => `${f.label} (${f.reasons.map(r => r.text).join('; ')})`).join(' · ') +
        (focus.length > shown.length ? ` · and ${focus.length - shown.length} more` : '') +
        '.',
      sources: [...new Set(shown.flatMap(f => f.reasons.map(r => r.source)))],
    });
  }

  // Mixed signals: where the course and a check outside it disagree.
  const mixed: MixedSignal[] = [];
  for (const c of report.competencies) {
    const p = c.mastery?.p ?? null;
    if (p === null) continue;
    const standing = irtByCompetency.get(c.competency)?.standing;
    const mockTally = latestMock?.byCompetency[c.competency];
    const missed = mockTally ? mockTally.total - mockTally.correct : 0;
    if (p >= MASTERY_CUTOFFS.connecting) {
      const checks: { source: SummarySource; text: string }[] = [];
      if (missed > 0) checks.push({ source: 'Mock exam', text: 'missed in the latest mock exam' });
      if ((c.unexpectedMisses ?? 0) > 0) checks.push({ source: 'Post-test', text: 'missed post-test questions that were easy for their level' });
      if (standing === 'challenge') checks.push({ source: 'IRT', text: 'a next challenge by IRT' });
      if (checks.length) {
        mixed.push({
          competency: c.competency,
          label: c.label,
          text: `strong in the course (BKT), but ${joinAnd(checks.map(x => x.text))}`,
          sources: ['BKT', ...checks.map(x => x.source)],
        });
      }
    } else if (p < MASTERY_CUTOFFS.developing && standing === 'strength') {
      mixed.push({
        competency: c.competency,
        label: c.label,
        text: 'low in the course (BKT), though its test questions are well within the current level (IRT); more correct answers in the course would raise it',
        sources: ['BKT', 'IRT'],
      });
    }
  }
  if (mixed.length) {
    points.push({
      id: 'mixed',
      title: 'Mixed signals',
      text: mixed.slice(0, 3).map(m => `${m.label}: ${m.text}`).join(' · ') + (mixed.length > 3 ? ` · and ${mixed.length - 3} more` : '') + '.',
      sources: [...new Set(mixed.flatMap(m => m.sources))],
    });
  }

  // One next step.
  const anything = report.activities.length > 0 || tracked > 0;
  const [first, second] = focus;
  const verb = (f: FocusEntry, lead: boolean) => `${f.action === 'review' ? 'review' : 'practise'} ${f.label}${lead && f.action === 'review' ? ' first' : ''}`;
  const nextText = !anything
    ? learner
      ? 'Start with the pre-test, then the course.'
      : 'Nothing recorded yet.'
    : first
      ? `${verb(first, true)}${second ? `, then ${verb(second, false)}` : ''}.`
      : 'Nothing needs attention right now.';
  points.push({
    id: 'next',
    title: learner ? 'Next step' : 'Suggested next step',
    text: nextText.charAt(0).toUpperCase() + nextText.slice(1),
    sources: [...new Set([first, second].filter((f): f is (typeof focus)[number] => !!f).flatMap(f => f.reasons.map(r => r.source)))],
  });

  // Headline.
  const lead: string[] = [];
  if (irt) lead.push(`${BAND_TEXT[(irt.after ?? irt.before).band].label} overall`);
  if (tracked) lead.push(`${counts[4]} of ${total} competencies mastered`);
  const headline = !anything
    ? 'No records yet.'
    : `${lead.length ? joinAnd(lead) : `${report.activities.length} assessment${report.activities.length === 1 ? '' : 's'} so far`}${first ? `; focus next on ${first.label}` : '; nothing flagged'}.`;

  return {
    headline: headline.charAt(0).toUpperCase() + headline.slice(1),
    points,
    strengths,
    focus: focus.map(f => ({ competency: f.competency, label: f.label, tag: f.tag, reasons: f.reasons, action: f.action })),
    mixed,
  };
};


/**
 * A learner's progress report: every assessment they took, per competency,
 * with their BKT mastery and, where the records allow, IRT.
 *
 * Built from records the system already keeps; nothing is recomputed and no
 * model is re-run:
 *  - BKT: the course's profile (`users/{uid}/bkt/profile`) for mastery now,
 *    and its update log (`bktUpdates`) for how each competency's P(L) moved,
 *    answer by answer;
 *  - pre-test: the per-competency counts the course was seeded with
 *    (`course/preTestSeed`), or, for an admin, the sitting itself;
 *  - short quizzes: `courseQuizSittings`; drives, repeat drives and the Final
 *    Mission: `attempts`, scenario by scenario;
 *  - mock exams (Eksamen Mode): `examAttempts`, each item's competency read
 *    from the quiz bank;
 *  - post-test: its status and the block IRT routed the learner to
 *    (`testStatus/post`), and, for an admin, the sitting and the published
 *    Rasch analysis (ability before and after, item difficulties).
 *
 * A learner cannot read their own test sittings or the Rasch report (the rules
 * keep them for admins), so their report shows IRT as the routing block only.
 *
 * Pure: no I/O.
 */
import type { DrivingCompetency } from '@/domain/learner/competency';
import { COMPETENCIES, getCompetencyLabel } from '@/domain/learner/profile';
import { masteryLevel, type MasteryLevel } from '@/domain/competencyRouting/mastery';
import { priorityFor, type PriorityTag, type TagReason } from '@/domain/learner/priorityTag';

export type Audience = 'learner' | 'admin';

export type ActivityKind = 'pre_test' | 'quiz' | 'drive' | 'repeat' | 'final' | 'mock_exam' | 'post_test';

export const ACTIVITY_KINDS: readonly ActivityKind[] = ['pre_test', 'quiz', 'drive', 'repeat', 'final', 'mock_exam', 'post_test'];

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  pre_test: 'Pre-test',
  quiz: 'Short quiz',
  drive: 'Drive',
  repeat: 'Repeat drive',
  final: 'Final Mission',
  mock_exam: 'Mock exam',
  post_test: 'Post-test',
};

export type EvidenceSource = 'drive' | 'quiz' | 'pre_test';

export interface Tally {
  correct: number;
  total: number;
}

// ── Inputs: the records as stored, reduced to what the report reads. ──────────

/** One graded answer of a drive or a quiz (an ActionLog, as saved). */
export interface GradedAnswer {
  timestamp?: number;
  result?: 'correct' | 'violation' | 'neutral' | string;
  competency?: string;
  scenarioId?: string;
  itemId?: string;
  standing?: boolean;
  unanswered?: boolean;
}

export interface DriveRecord {
  id: string;
  levelId: number;
  timestamp: number | null;
  logs: readonly GradedAnswer[];
}

export interface QuizRecord {
  id: string;
  levelId: number;
  attempt: number | null;
  timestamp: number | null;
  answers: readonly GradedAnswer[];
}

export interface MockExamRecord {
  id: string;
  timestamp: number | null;
  score: number;
  passed: boolean;
  questionIds: readonly string[];
  wrongIds: readonly string[];
}

export interface MasteryRecord {
  p: number;
  level?: MasteryLevel;
  capped?: boolean;
  startP?: number | null;
  answers?: Partial<Record<EvidenceSource, number>>;
  correct?: Partial<Record<EvidenceSource, number>>;
}

export interface BktUpdateRecord {
  userSeq: number;
  competency: string;
  source: EvidenceSource | string;
  correct: boolean;
  pBefore: number;
  pAfter: number;
  answeredAt: number | null;
  levelId: number | null;
  scenarioId: string | null;
  itemId: string | null;
}

export interface TestStatusRecord {
  status: 'open' | 'finished' | string;
  finishedAt: number | null;
  /** Post-test only: the stage-2 block IRT routed to. */
  block?: string | null;
}

export interface TestSittingRecord {
  finishedAt: number | null;
  responses: readonly { itemId: string; competency: string; correct: boolean; stage?: string; block?: string | null }[];
  routing?: { score: number; block: string } | null;
}

export interface IrtPersonRecord {
  playerCode: string;
  thetaPre: number;
  sePre: number;
  scorePre: number;
  itemsPre: number;
  thetaPost: number | null;
  sePost: number | null;
  scorePost: number | null;
  itemsPost: number | null;
  gain: number | null;
  gainSe: number | null;
  gainBeyondError: boolean | null;
}

export interface ProgressInput {
  audience: Audience;
  profile: Partial<Record<string, MasteryRecord>> | null;
  updates: readonly BktUpdateRecord[];
  drives: readonly DriveRecord[];
  quizzes: readonly QuizRecord[];
  preTestSeed: { counts: Partial<Record<string, Tally>>; timestamp: number | null } | null;
  mockExams: readonly MockExamRecord[];
  /** A bank item's competency, for the mock exam's items. */
  itemCompetency: ReadonlyMap<string, string>;
  tests: { pre: TestStatusRecord | null; post: TestStatusRecord | null };
  /** Admin only. */
  sittings?: { pre: TestSittingRecord | null; post: TestSittingRecord | null };
  irtPerson?: IrtPersonRecord | null;
  /** Admin only: the frozen Rasch difficulty of each test item. */
  itemDifficulty?: ReadonlyMap<string, number>;
}

// ── Output ───────────────────────────────────────────────────────────────────

export interface ActivityItem {
  /** A scenario id (drive) or a bank item id (quiz, exam, test). */
  id: string;
  competency: DrivingCompetency;
  correct: boolean;
  /** Admin only, test items: the item's Rasch difficulty. */
  difficulty: number | null;
  /** Admin only, test items: answered wrong although its difficulty is below the learner's ability. */
  unexpected: boolean | null;
}

export interface Activity {
  id: string;
  kind: ActivityKind;
  label: string;
  at: number | null;
  levelId: number | null;
  correct: number;
  total: number;
  byCompetency: Partial<Record<DrivingCompetency, Tally>>;
  /** Scenarios or items, when the record keeps them. */
  items: ActivityItem[];
  /** A line the record adds: the post-test's block, a pass or fail. */
  note: string | null;
}

export interface TrajectoryPoint {
  seq: number;
  at: number | null;
  p: number;
  source: string;
  correct: boolean;
}

export interface CompetencyProgress {
  competency: DrivingCompetency;
  label: string;
  mastery: { p: number; level: MasteryLevel; capped: boolean; startP: number | null } | null;
  /** P(L) before the first answer and after each one, in order. */
  trajectory: TrajectoryPoint[];
  /** Correct out of asked, per kind of assessment. */
  byKind: Partial<Record<ActivityKind, Tally>>;
  overall: Tally;
  tag: PriorityTag;
  reasons: TagReason[];
  /** What the tag was read from: the latest mock exam, or mastery alone. */
  tagBasis: 'latest-mock-exam' | 'mastery';
  /** Admin: post-test items of this competency answered wrong though easier than the learner's ability. */
  unexpectedMisses: number | null;
}

export interface IrtSummary {
  audience: Audience;
  preStatus: string | null;
  postStatus: string | null;
  postBlock: string | null;
  /** Admin only. */
  person: IrtPersonRecord | null;
  routingScore: number | null;
}

export interface ProgressReport {
  competencies: CompetencyProgress[];
  activities: Activity[];
  irt: IrtSummary;
  counts: Partial<Record<ActivityKind, number>>;
  masteredCount: number;
  meanMastery: number | null;
  lastActivityAt: number | null;
}

// ── Building ─────────────────────────────────────────────────────────────────

const isCompetency = (c: string | undefined | null): c is DrivingCompetency =>
  !!c && (COMPETENCIES as readonly string[]).includes(c);

const add = (map: Partial<Record<DrivingCompetency, Tally>>, c: DrivingCompetency, correct: boolean) => {
  const t = (map[c] ??= { correct: 0, total: 0 });
  t.total += 1;
  if (correct) t.correct += 1;
};

const sum = (map: Partial<Record<DrivingCompetency, Tally>>): Tally =>
  Object.values(map).reduce<Tally>((acc, t) => ({ correct: acc.correct + (t?.correct ?? 0), total: acc.total + (t?.total ?? 0) }), { correct: 0, total: 0 });

/** A drive's kind from its record id: `drive_DRIVE-3_…`, `drive_REPEAT-3_…`, `final_FINAL_…`. */
export const driveKindOf = (id: string, levelId: number): ActivityKind => {
  if (/^final_/i.test(id) || /FINAL/.test(id)) return 'final';
  if (/REPEAT/i.test(id)) return 'repeat';
  return levelId === 12 ? 'final' : 'drive';
};

/** A graded drive decision: a scenario answer, not a standing penalty, not a neutral event. */
const isGraded = (log: GradedAnswer): boolean =>
  isCompetency(log.competency) && (log.result === 'correct' || log.result === 'violation') && !log.standing;

const driveActivity = (d: DriveRecord): Activity => {
  const kind = driveKindOf(d.id, d.levelId);
  const byCompetency: Activity['byCompetency'] = {};
  // A scenario counts once: correct when every graded decision in it was.
  const scenarios = new Map<string, { competency: DrivingCompetency; correct: boolean }>();
  d.logs.filter(isGraded).forEach((log, i) => {
    const competency = log.competency as DrivingCompetency;
    const key = log.scenarioId ?? `decision-${i}`;
    const prev = scenarios.get(key);
    const ok = log.result === 'correct';
    scenarios.set(key, { competency: prev?.competency ?? competency, correct: (prev?.correct ?? true) && ok });
  });
  const items: ActivityItem[] = [...scenarios.entries()].map(([id, s]) => {
    add(byCompetency, s.competency, s.correct);
    return { id, competency: s.competency, correct: s.correct, difficulty: null, unexpected: null };
  });
  const t = sum(byCompetency);
  const label =
    kind === 'final' ? 'Final Mission (Level 12)' : `${kind === 'repeat' ? 'Repeat drive' : 'Drive'}, Level ${d.levelId}`;
  return { id: d.id, kind, label, at: d.timestamp, levelId: d.levelId, ...t, byCompetency, items, note: null };
};

const quizActivity = (q: QuizRecord): Activity => {
  const byCompetency: Activity['byCompetency'] = {};
  const items: ActivityItem[] = [];
  q.answers.forEach(a => {
    if (!isCompetency(a.competency) || (a.result !== 'correct' && a.result !== 'violation')) return;
    const ok = a.result === 'correct';
    add(byCompetency, a.competency, ok);
    items.push({ id: a.itemId ?? `answer-${items.length + 1}`, competency: a.competency, correct: ok, difficulty: null, unexpected: null });
  });
  const t = sum(byCompetency);
  const at = q.timestamp ?? q.answers.reduce<number | null>((m, a) => (a.timestamp && (m === null || a.timestamp > m) ? a.timestamp : m), null);
  return {
    id: q.id,
    kind: 'quiz',
    label: `Short quiz, Level ${q.levelId}${q.attempt ? `, try ${q.attempt}` : ''}`,
    at,
    levelId: q.levelId,
    ...t,
    byCompetency,
    items,
    note: null,
  };
};

const mockExamActivity = (e: MockExamRecord, itemCompetency: ReadonlyMap<string, string>): Activity => {
  const wrong = new Set(e.wrongIds);
  const byCompetency: Activity['byCompetency'] = {};
  const items: ActivityItem[] = [];
  e.questionIds.forEach(id => {
    const c = itemCompetency.get(id);
    if (!isCompetency(c)) return;
    const ok = !wrong.has(id);
    add(byCompetency, c, ok);
    items.push({ id, competency: c, correct: ok, difficulty: null, unexpected: null });
  });
  return {
    id: e.id,
    kind: 'mock_exam',
    label: 'Mock exam (Eksamen Mode)',
    at: e.timestamp,
    levelId: null,
    // The paper's own score, which counts items whose competency is not known too.
    correct: e.score,
    total: e.questionIds.length,
    byCompetency,
    items,
    note: e.passed ? 'Passed' : 'Not passed',
  };
};

const testActivity = (
  kind: 'pre_test' | 'post_test',
  sitting: TestSittingRecord | null | undefined,
  status: TestStatusRecord | null,
  theta: number | null,
  itemDifficulty: ReadonlyMap<string, number> | undefined
): Activity | null => {
  const byCompetency: Activity['byCompetency'] = {};
  const items: ActivityItem[] = [];
  if (sitting) {
    sitting.responses.forEach(r => {
      if (!isCompetency(r.competency)) return;
      add(byCompetency, r.competency, r.correct);
      const b = itemDifficulty?.get(r.itemId) ?? null;
      items.push({
        id: r.itemId,
        competency: r.competency,
        correct: r.correct,
        difficulty: b,
        unexpected: !r.correct && b !== null && theta !== null ? b < theta : null,
      });
    });
  }
  if (!sitting && !status) return null;
  const t = sum(byCompetency);
  const block = kind === 'post_test' ? sitting?.routing?.block ?? status?.block ?? null : null;
  const finished = status?.status === 'finished' || !!sitting;
  return {
    id: kind,
    kind,
    label: kind === 'pre_test' ? 'Pre-test' : 'Post-test',
    at: sitting?.finishedAt ?? status?.finishedAt ?? null,
    levelId: null,
    ...t,
    byCompetency,
    items,
    note: [finished ? 'Finished' : 'Not finished', block ? `routed to the ${block} block` : null].filter(Boolean).join(', '),
  };
};

const preTestFromSeed = (seed: NonNullable<ProgressInput['preTestSeed']>, status: TestStatusRecord | null): Activity => {
  const byCompetency: Activity['byCompetency'] = {};
  for (const [c, t] of Object.entries(seed.counts)) if (isCompetency(c) && t) byCompetency[c] = { correct: t.correct, total: t.total };
  return {
    id: 'pre_test',
    kind: 'pre_test',
    label: 'Pre-test',
    at: seed.timestamp ?? status?.finishedAt ?? null,
    levelId: null,
    ...sum(byCompetency),
    byCompetency,
    items: [],
    note: 'Finished',
  };
};

export const buildProgressReport = (input: ProgressInput): ProgressReport => {
  const person = input.audience === 'admin' ? input.irtPerson ?? null : null;
  const activities: Activity[] = [];

  const pre =
    input.audience === 'admin' && input.sittings?.pre
      ? testActivity('pre_test', input.sittings.pre, input.tests.pre, person?.thetaPre ?? null, input.itemDifficulty)
      : input.preTestSeed
        ? preTestFromSeed(input.preTestSeed, input.tests.pre)
        : testActivity('pre_test', null, input.tests.pre, null, undefined);
  if (pre) activities.push(pre);
  input.quizzes.forEach(q => activities.push(quizActivity(q)));
  input.drives.forEach(d => activities.push(driveActivity(d)));
  input.mockExams.forEach(e => activities.push(mockExamActivity(e, input.itemCompetency)));
  const post = testActivity(
    'post_test',
    input.audience === 'admin' ? input.sittings?.post ?? null : null,
    input.tests.post,
    person?.thetaPost ?? null,
    input.itemDifficulty
  );
  if (post) activities.push(post);

  activities.sort((a, b) => (a.at ?? Number.MAX_SAFE_INTEGER) - (b.at ?? Number.MAX_SAFE_INTEGER) || a.label.localeCompare(b.label));

  const latestMock = [...activities].reverse().find(a => a.kind === 'mock_exam') ?? null;
  const postActivity = activities.find(a => a.kind === 'post_test') ?? null;

  const competencies = COMPETENCIES.map((competency): CompetencyProgress => {
    const rec = input.profile?.[competency];
    const mastery = rec && Number.isFinite(rec.p)
      ? { p: rec.p, level: rec.level ?? masteryLevel(rec.p), capped: rec.capped ?? false, startP: rec.startP ?? null }
      : null;
    const updates = input.updates.filter(u => u.competency === competency).sort((a, b) => a.userSeq - b.userSeq);
    const trajectory: TrajectoryPoint[] = updates.length
      ? [
          { seq: 0, at: null, p: updates[0].pBefore, source: 'start', correct: true },
          ...updates.map(u => ({ seq: u.userSeq, at: u.answeredAt, p: u.pAfter, source: u.source, correct: u.correct })),
        ]
      : [];
    const byKind: CompetencyProgress['byKind'] = {};
    for (const a of activities) {
      const t = a.byCompetency[competency];
      if (!t) continue;
      const k = (byKind[a.kind] ??= { correct: 0, total: 0 });
      k.correct += t.correct;
      k.total += t.total;
    }
    const overall = Object.values(byKind).reduce<Tally>((acc, t) => ({ correct: acc.correct + (t?.correct ?? 0), total: acc.total + (t?.total ?? 0) }), { correct: 0, total: 0 });
    const mockTally = latestMock?.byCompetency[competency];
    const missed = mockTally ? mockTally.total - mockTally.correct : 0;
    const unexpectedMisses = postActivity && input.audience === 'admin'
      ? postActivity.items.filter(i => i.competency === competency && i.unexpected === true).length
      : null;
    const { tag, reasons } = priorityFor(mastery?.p ?? null, missed, (unexpectedMisses ?? 0) > 0);
    return {
      competency,
      label: getCompetencyLabel(competency),
      mastery,
      trajectory,
      byKind,
      overall,
      tag,
      reasons,
      tagBasis: mockTally ? 'latest-mock-exam' : 'mastery',
      unexpectedMisses,
    };
  });

  const counts: ProgressReport['counts'] = {};
  activities.forEach(a => (counts[a.kind] = (counts[a.kind] ?? 0) + 1));
  const withMastery = competencies.filter(c => c.mastery);
  const lastActivityAt = activities.reduce<number | null>((m, a) => (a.at !== null && (m === null || a.at > m) ? a.at : m), null);

  return {
    competencies,
    activities,
    irt: {
      audience: input.audience,
      preStatus: input.tests.pre?.status ?? (input.preTestSeed ? 'finished' : null),
      postStatus: input.tests.post?.status ?? (input.sittings?.post ? 'finished' : null),
      postBlock: input.sittings?.post?.routing?.block ?? input.tests.post?.block ?? null,
      person,
      routingScore: input.audience === 'admin' ? input.sittings?.post?.routing?.score ?? null : null,
    },
    counts,
    masteredCount: withMastery.filter(c => c.mastery!.level === 4).length,
    meanMastery: withMastery.length ? withMastery.reduce((s, c) => s + c.mastery!.p, 0) / withMastery.length : null,
    lastActivityAt,
  };
};

/**
 * The progress report's reads. Reads only: nothing here writes.
 *
 * A learner reads their own records, all of which the rules give the owner:
 * `users/{uid}/bkt/profile`, `bktUpdates`, `attempts`, `courseQuizSittings`,
 * `course/preTestSeed`, `examAttempts`, `testStatus/{pre|post}`, and the quiz
 * bank's quiz items for the mock exam's competencies. An admin also reads
 * `testSittings/{pre|post}`, the account's study code (`study/enrolment`) and
 * the published Rasch analysis (`irt_reports/current`). A learner reads their
 * own IRT result instead, `users/{uid}/irtResult/summary`, once the developers
 * publish it; until then (the document missing, or the rule for it not yet
 * deployed) the report says it is not published yet.
 *
 * Each group is read on its own: one that fails is reported and left empty,
 * and the rest of the report still shows.
 */
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/shared/infrastructure/firebase/client';
import { readIrtReport } from '@/domain/assessment/irtReport';
import { LEARNER_IRT_COLLECTION, LEARNER_IRT_DOC_ID, learnerIrtOf, readLearnerIrt, type LearnerIrtDoc } from '@/domain/assessment/learnerIrt';
import type { ProgressRecords, ProgressRepository } from '@/features/progress/application/ports';
import type {
  Audience,
  BktUpdateRecord,
  DriveRecord,
  GradedAnswer,
  IrtPersonRecord,
  MasteryRecord,
  MockExamRecord,
  QuizRecord,
  TestSittingRecord,
  Tally,
  TestStatusRecord,
} from '@/features/progress/domain/progressReport';

type Data = Record<string, unknown>;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
/** A Firestore timestamp, an ISO string or epoch ms, as epoch ms. */
const ms = (v: unknown): number | null => {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (v && typeof v === 'object' && 'toMillis' in v && typeof (v as { toMillis: unknown }).toMillis === 'function') {
    return (v as { toMillis: () => number }).toMillis();
  }
  return null;
};

const userDoc = (uid: string, ...path: string[]) => doc(db, 'users', uid, ...(path as [string, ...string[]]));
const userCollection = (uid: string, name: string) => collection(db, 'users', uid, name);

const readDoc = async (uid: string, ...path: string[]): Promise<Data | null> => {
  const snap = await getDoc(userDoc(uid, ...path));
  return snap.exists() ? (snap.data() as Data) : null;
};

const answers = (v: unknown): GradedAnswer[] => (Array.isArray(v) ? (v as GradedAnswer[]) : []);

const loadProfile = async (uid: string) => {
  const data = await readDoc(uid, 'bkt', 'profile');
  return (data?.competencies as Record<string, MasteryRecord> | undefined) ?? null;
};

const loadUpdates = async (uid: string): Promise<BktUpdateRecord[]> => {
  const snap = await getDocs(userCollection(uid, 'bktUpdates'));
  return snap.docs.map(d => {
    const x = d.data() as Data;
    const origin = (x.origin ?? {}) as Data;
    return {
      userSeq: num(x.userSeq) ?? 0,
      competency: str(x.competency) ?? '',
      source: str(x.source) ?? 'drive',
      correct: x.correct === true,
      pBefore: num(x.pBefore) ?? 0,
      pAfter: num(x.pAfter) ?? 0,
      answeredAt: ms(x.answeredAt),
      levelId: num(origin.levelId),
      scenarioId: str(x.scenarioId),
      itemId: str(x.itemId),
    };
  });
};

const loadDrives = async (uid: string): Promise<DriveRecord[]> => {
  const snap = await getDocs(userCollection(uid, 'attempts'));
  return snap.docs.map(d => {
    const x = d.data() as Data;
    return { id: d.id, levelId: num(x.levelId) ?? 0, timestamp: ms(x.timestamp), logs: answers(x.logs) };
  });
};

const loadQuizzes = async (uid: string): Promise<QuizRecord[]> => {
  const snap = await getDocs(userCollection(uid, 'courseQuizSittings'));
  return snap.docs.map(d => {
    const x = d.data() as Data;
    const fromId = /QUIZ-(\d+)/.exec(d.id);
    return {
      id: d.id,
      levelId: num(x.levelId) ?? (fromId ? Number(fromId[1]) : 0),
      attempt: num(x.attempt),
      timestamp: ms(x.timestamp),
      answers: answers(x.answers),
    };
  });
};

const loadPreTestSeed = async (uid: string) => {
  const data = await readDoc(uid, 'course', 'preTestSeed');
  return data ? { counts: (data.counts ?? {}) as Partial<Record<string, Tally>>, timestamp: ms(data.timestamp) } : null;
};

const loadMockExams = async (uid: string): Promise<MockExamRecord[]> => {
  const snap = await getDocs(userCollection(uid, 'examAttempts'));
  return snap.docs.map(d => {
    const x = d.data() as Data;
    return {
      id: d.id,
      timestamp: ms(x.timestamp),
      score: num(x.score) ?? 0,
      passed: x.passed === true,
      questionIds: Array.isArray(x.questionIds) ? (x.questionIds as string[]) : [],
      wrongIds: Array.isArray(x.wrongIds) ? (x.wrongIds as string[]) : [],
    };
  });
};

/** The quiz bank's items (`use == 'quiz'`, the only ones a learner may read) and their competencies. */
const loadQuizItemCompetencies = async (): Promise<Map<string, string>> => {
  const snap = await getDocs(query(collection(db, 'quiz_items'), where('use', '==', 'quiz')));
  return new Map(snap.docs.map(d => [d.id, str((d.data() as Data).competency) ?? '']));
};

const testStatus = (data: Data | null): TestStatusRecord | null =>
  data ? { status: str(data.status) ?? 'open', finishedAt: ms(data.finishedAt), block: str(data.block) } : null;

const testSitting = (data: Data | null): TestSittingRecord | null => {
  if (!data) return null;
  const routing = (data.routing ?? null) as Data | null;
  return {
    finishedAt: ms(data.finishedAt),
    responses: Array.isArray(data.responses) ? (data.responses as TestSittingRecord['responses']) : [],
    routing: routing ? { score: num(routing.score) ?? 0, block: str(routing.block) ?? '' } : null,
  };
};

/**
 * Admin only: the account's study code and its row of the published Rasch
 * analysis, with the items' difficulties, and the learner's IRT result built
 * from that row exactly as the developers' script publishes it.
 */
const loadIrt = async (uid: string) => {
  const [enrolment, snapshot] = await Promise.all([readDoc(uid, 'study', 'enrolment'), getDoc(doc(db, 'irt_reports', 'current'))]);
  const code = str(enrolment?.code);
  const data = snapshot.exists() ? (snapshot.data() as Data) : null;
  const persons = Array.isArray(data?.persons) ? (data!.persons as IrtPersonRecord[]) : [];
  const items = Array.isArray(data?.items) ? (data!.items as { itemId: string; difficulty: number | null }[]) : [];
  const person = code ? persons.find(p => p.playerCode === code) ?? null : null;
  const report = readIrtReport(data);
  const learnerIrt: LearnerIrtDoc | null = report && person ? learnerIrtOf(report, person, report.generatedAt) : null;
  return {
    person,
    itemDifficulty: new Map(items.filter(i => typeof i.difficulty === 'number').map(i => [i.itemId, i.difficulty as number])),
    learnerIrt,
  };
};

const isPermissionDenied = (failure: unknown) =>
  !!failure && typeof failure === 'object' && 'code' in failure && (failure as { code: unknown }).code === 'permission-denied';

/**
 * A learner's own IRT result. Missing until the developers publish it; a
 * permission error means the rule that lets them read it is not deployed
 * yet, which is the same thing to the learner.
 */
const loadOwnIrt = async (uid: string): Promise<{ doc: LearnerIrtDoc | null; denied: boolean }> => {
  try {
    return { doc: readLearnerIrt(await readDoc(uid, LEARNER_IRT_COLLECTION, LEARNER_IRT_DOC_ID)), denied: false };
  } catch (failure) {
    if (isPermissionDenied(failure)) return { doc: null, denied: true };
    throw failure;
  }
};

export const firebaseProgressRepository: ProgressRepository = {
  async load(uid: string, audience: Audience): Promise<ProgressRecords> {
    const unavailable: string[] = [];
    const settle = async <T>(label: string, read: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await read();
      } catch (failure) {
        console.error(`Progress report: could not read ${label}:`, failure);
        unavailable.push(label);
        return fallback;
      }
    };

    const [profile, updates, drives, quizzes, preTestSeed, mockExams, pre, post, ownIrt] = await Promise.all([
      settle('BKT mastery', () => loadProfile(uid), null),
      settle('BKT history', () => loadUpdates(uid), [] as BktUpdateRecord[]),
      settle('drives', () => loadDrives(uid), [] as DriveRecord[]),
      settle('short quizzes', () => loadQuizzes(uid), [] as QuizRecord[]),
      settle('pre-test results', () => loadPreTestSeed(uid), null),
      settle('mock exams', () => loadMockExams(uid), [] as MockExamRecord[]),
      settle('pre-test status', async () => testStatus(await readDoc(uid, 'testStatus', 'pre')), null),
      settle('post-test status', async () => testStatus(await readDoc(uid, 'testStatus', 'post')), null),
      audience === 'admin'
        ? Promise.resolve({ doc: null, denied: false })
        : settle('IRT result', () => loadOwnIrt(uid), { doc: null as LearnerIrtDoc | null, denied: false }),
    ]);

    const itemCompetency = mockExams.length
      ? await settle('mock exam items', loadQuizItemCompetencies, new Map<string, string>())
      : new Map<string, string>();

    if (audience !== 'admin') {
      return {
        input: { profile, updates, drives, quizzes, preTestSeed, mockExams, itemCompetency, tests: { pre, post } },
        irt: { doc: ownIrt.doc, availability: ownIrt.doc ? 'ready' : 'not-published' },
        unavailable,
      };
    }

    const [sittingPre, sittingPost, irt] = await Promise.all([
      settle('pre-test sitting', async () => testSitting(await readDoc(uid, 'testSittings', 'pre')), null),
      settle('post-test sitting', async () => testSitting(await readDoc(uid, 'testSittings', 'post')), null),
      settle('IRT analysis', () => loadIrt(uid), { person: null, itemDifficulty: new Map<string, number>(), learnerIrt: null as LearnerIrtDoc | null }),
    ]);
    return {
      input: {
        profile,
        updates,
        drives,
        quizzes,
        preTestSeed,
        mockExams,
        itemCompetency,
        tests: { pre, post },
        sittings: { pre: sittingPre, post: sittingPost },
        irtPerson: irt.person,
        itemDifficulty: irt.itemDifficulty,
      },
      irt: { doc: irt.learnerIrt, availability: irt.learnerIrt ? 'ready' : 'not-analysed' },
      unavailable,
    };
  },
};

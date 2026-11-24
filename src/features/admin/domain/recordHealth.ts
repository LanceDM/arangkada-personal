/**
 * The health of the pilot's records, from each account's export row: the
 * export's own flags, so the dashboard and the export can never disagree on
 * what is missing, plus the checks the analysis runs on the treatment and the
 * instrument.
 *
 * - **Records:** a record missing or cut to fit, or saved without what the
 *   analysis needs to tell penalties apart or how the drive was played. A
 *   course drive is held to its own records: its FSM
 *   log, its course log entry and its BKT updates; the routing and decision
 *   records are the frozen design's, and only its attempts are held to them.
 *   "Pending" is an attempt saved moments ago whose records are still on
 *   their way; it becomes missing only once the store stops waiting.
 * - **Device lag:** an attempt in which the device lost a second or more of
 *   real time (`fell-behind`).
 * - **Procedure:** something about how a session was run that the analysis
 *   handles, a run that ended with time's up among them.
 * - **Instrument:** a post-test that was not the final exam on its fixed roll.
 * - **Fidelity:** a Conventional account given a practice item or a review,
 *   which its routing never adds.
 *
 * `no-attempts`, `no-post-test`, `manual-assignment`, `not-enrolled` and
 * `unassigned` describe where an account is, not a fault, and are left to
 * the overview.
 */
import { POST_TEST_SEED, type ParticipantExport } from '@/features/driving-sim';

export type HealthKind = 'records' | 'device' | 'procedure' | 'instrument' | 'fidelity';

export interface HealthCheck {
  id: string;
  /** What the Overview shows in place of the id. */
  label: string;
  kind: HealthKind;
  meaning: string;
}

/** Every check, in the order the overview lists them. */
export const HEALTH_CHECKS: readonly HealthCheck[] = [
  { id: 'missing-fsm-record', label: 'Driving log missing', kind: 'records', meaning: 'An attempt saved without its FSM transition log.' },
  { id: 'missing-course-log', label: 'Course log entry missing', kind: 'records', meaning: 'A course drive saved without its entry in the course log.' },
  { id: 'missing-bkt-record', label: 'BKT update missing', kind: 'records', meaning: 'A course drive with graded answers and no BKT update from it.' },
  { id: 'missing-routing-record', label: 'Routing record missing (old design)', kind: 'records', meaning: 'A frozen-design attempt saved without its routing record.' },
  { id: 'missing-decision-record', label: 'Decision record missing (old design)', kind: 'records', meaning: 'A frozen-design attempt saved without its per-decision record.' },
  { id: 'truncated-telemetry', label: 'Record cut to fit', kind: 'records', meaning: 'A record was cut to fit one document.' },
  { id: 'penalties-unknown', label: 'Penalties unclear (old design)', kind: 'records', meaning: 'Standing penalties cannot be told apart from decisions in some frozen-design attempt.' },
  { id: 'play-unrecorded', label: 'Play setup not recorded', kind: 'records', meaning: 'An attempt saved without how it was played.' },
  { id: 'fell-behind', label: 'Device lag', kind: 'device', meaning: 'The device lost a second or more of real time in some attempt.' },
  { id: 'group-mismatch', label: 'Wrong group (old design)', kind: 'procedure', meaning: 'An attempt played in a group other than the assigned one, with no override.' },
  { id: 'override', label: 'Admin override (old design)', kind: 'procedure', meaning: "An attempt played under an admin's test-mode override." },
  { id: 'legacy-attempts', label: 'Legacy build', kind: 'procedure', meaning: 'An attempt from a Legacy build.' },
  { id: 'played-before-assignment', label: 'Played before assignment (old design)', kind: 'procedure', meaning: 'An attempt saved before the account was assigned.' },
  { id: 'repeat-post-test', label: 'Repeated post-test (old design)', kind: 'procedure', meaning: 'More than one post-test; the first is the one used.' },
  { id: 'played-after-post-test', label: 'Played after post-test (old design)', kind: 'procedure', meaning: 'Story attempts after the post-test; they are not training.' },
  { id: 'mock-exam-during-play', label: 'Mock Exam used', kind: 'procedure', meaning: 'The Mock Exam was used during the play time.' },
  { id: 'daily-challenge-during-play', label: 'Daily Challenge used', kind: 'procedure', meaning: 'The Daily Challenge was used during the play time.' },
  { id: 'timed-out', label: 'Ran out of time', kind: 'procedure', meaning: "An attempt ended with time's up: the level's driving time ran out." },
  { id: 'post-test-not-final-exam', label: 'Post-test not the final exam (old design)', kind: 'instrument', meaning: 'The attempt recorded as the post-test is not the final exam.' },
  { id: 'post-test-seed', label: 'Post-test roll differs (old design)', kind: 'instrument', meaning: `The post-test was not played on the fixed roll (seed ${POST_TEST_SEED}).` },
  { id: 'conventional-add-on', label: 'Conventional given extra (old design)', kind: 'fidelity', meaning: 'A Conventional account was given a practice item or a review.' },
];

/** One account as the store read it. */
export interface AccountHealthInput {
  code: string;
  exported: ParticipantExport | null;
  attempts: number;
  pending: number;
  error: string | null;
}

export interface HealthIssue extends HealthCheck {
  /** The accounts it applies to, in code order. */
  codes: string[];
}

export interface RecordHealth {
  accountsRead: number;
  attemptsRead: number;
  /** Only the checks that found something, in `HEALTH_CHECKS` order. */
  issues: HealthIssue[];
  pending: Array<{ code: string; attempts: number }>;
  unreadable: Array<{ code: string; error: string }>;
}

/** The checks one account's row fails. */
export const failedChecks = ({ row }: ParticipantExport): Set<string> => {
  const failed = new Set(row.flags ? row.flags.split(';') : []);
  if (row.postTestSeed !== null && row.postTestSeed !== POST_TEST_SEED) failed.add('post-test-seed');
  if (row.group === 'conventional' && (row.practiceItems > 0 || row.reviews > 0)) failed.add('conventional-add-on');
  return failed;
};

export const recordHealth = (accounts: readonly AccountHealthInput[]): RecordHealth => {
  const read = accounts.filter(account => account.exported !== null);
  const failed = new Map(read.map(account => [account.code, failedChecks(account.exported!)]));
  return {
    accountsRead: read.length,
    attemptsRead: read.reduce((sum, account) => sum + account.attempts, 0),
    issues: HEALTH_CHECKS.flatMap(check => {
      const codes = read.filter(account => failed.get(account.code)!.has(check.id)).map(account => account.code);
      return codes.length > 0 ? [{ ...check, codes }] : [];
    }),
    pending: accounts.filter(account => account.pending > 0).map(account => ({ code: account.code, attempts: account.pending })),
    unreadable: accounts.flatMap(account => (account.error ? [{ code: account.code, error: account.error }] : [])),
  };
};

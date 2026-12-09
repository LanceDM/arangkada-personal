/**
 * The progress report: every assessment one account took, per competency,
 * with BKT mastery and IRT. A learner sees their own; an admin sees any
 * account's, with the test sittings and the Rasch analysis besides.
 */
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ClipboardList, Gauge, ListChecks, RefreshCw, Sigma, TrendingUp } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { MASTERY_DESCRIPTORS } from '@/domain/competencyRouting/mastery';
import { REASON_TEXT, TAG_TEXT, type PriorityTag } from '@/domain/learner/priorityTag';
import { getCompetencyLabel } from '@/domain/learner/profile';
import { useProgressReport } from '../application/useProgressReport';
import {
  ACTIVITY_KINDS,
  ACTIVITY_LABEL,
  type Activity,
  type ActivityKind,
  type Audience,
  type CompetencyProgress,
  type ProgressReport,
  type Tally,
} from '../domain/progressReport';
import type { IrtInterpretation } from '../domain/irtInterpretation';
import type { IrtAvailability } from '../domain/progressSummary';
import { IrtLearnerPanel } from './IrtLearnerPanel';
import { ProgressSummaryCard } from './ProgressSummaryCard';
import { TrajectoryChart } from './TrajectoryChart';

const TAG_STYLE: Record<PriorityTag, string> = {
  major: 'bg-destructive/15 text-destructive border-destructive/40',
  minor: 'bg-signal-amber/15 text-signal-amber border-signal-amber/40',
  neutral: 'bg-accent/15 text-accent border-accent/40',
};

const pct = (t: Tally | undefined) => (t && t.total ? Math.round((100 * t.correct) / t.total) : null);
const tallyText = (t: Tally | undefined) => (t && t.total ? `${t.correct}/${t.total}` : '–');
const dateText = (at: number | null) =>
  at === null ? 'date not recorded' : new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const Tile = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="rounded-xl border border-border bg-card p-4">
    <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
    <p className="mt-1 font-display text-2xl font-bold">{value}</p>
    {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
);

const Section = ({ icon: Icon, title, description, children }: { icon: typeof Gauge; title: string; description: string; children: React.ReactNode }) => (
  <section className="space-y-3">
    <div>
      <h2 className="flex items-center gap-2 font-display text-sm font-bold tracking-wide">
        <Icon className="h-4 w-4" /> {title.toUpperCase()}
      </h2>
      <p className="text-xs text-muted-foreground">{description}</p>
    </div>
    {children}
  </section>
);

const MasteryBar = ({ p }: { p: number }) => {
  const percent = Math.round(p * 100);
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full bg-primary" style={{ width: `${Math.max(2, percent)}%` }} />
    </div>
  );
};

const KindTallies = ({ row, kinds }: { row: CompetencyProgress; kinds: readonly ActivityKind[] }) => (
  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
    {kinds.map(k => (
      <div key={k} className="flex justify-between gap-2">
        <dt className="text-muted-foreground">{ACTIVITY_LABEL[k]}</dt>
        <dd className="font-semibold tabular-nums">{tallyText(row.byKind[k])}</dd>
      </div>
    ))}
  </dl>
);

const CompetencyCard = ({
  row,
  kinds,
  activities,
  audience,
}: {
  row: CompetencyProgress;
  kinds: readonly ActivityKind[];
  activities: readonly Activity[];
  audience: Audience;
}) => {
  const [open, setOpen] = useState(false);
  const touching = activities.filter(a => a.byCompetency[row.competency]);
  return (
    <li className="rounded-xl border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">{row.label}</p>
          <p className="text-xs text-muted-foreground">
            {row.mastery
              ? `Mastery: ${MASTERY_DESCRIPTORS[row.mastery.level]} (${row.mastery.p.toFixed(2)})${row.mastery.startP !== null ? `, after the pre-test ${row.mastery.startP.toFixed(2)}` : ''}${row.mastery.capped ? ', held below Mastered until 3 drive answers' : ''}`
              : 'No mastery record yet'}
          </p>
        </div>
        <span className={cn('rounded-full border px-2 py-0.5 text-xs font-semibold', TAG_STYLE[row.tag])}>
          {TAG_TEXT[row.tag].label} · {TAG_TEXT[row.tag].advice}
        </span>
      </div>
      {row.mastery && <MasteryBar p={row.mastery.p} />}
      <KindTallies row={row} kinds={kinds} />
      <ul className="text-xs text-muted-foreground">
        {row.reasons.map(r => (
          <li key={r}>{REASON_TEXT[r]}</li>
        ))}
        <li>{row.tagBasis === 'latest-mock-exam' ? 'Tag read from mastery and the latest mock exam.' : 'Tag read from mastery (no mock exam yet).'}</li>
        {audience === 'admin' && row.unexpectedMisses !== null && (
          <li>Post-test items missed below the learner's ability (IRT): {row.unexpectedMisses}</li>
        )}
      </ul>
      <button type="button" onClick={() => setOpen(o => !o)} className="flex items-center gap-1 text-xs font-medium text-primary" aria-expanded={open}>
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {open ? 'Hide' : 'Show'} how mastery moved and the {touching.length} assessment{touching.length === 1 ? '' : 's'}
      </button>
      {open && (
        <div className="space-y-3">
          <TrajectoryChart points={row.trajectory} label={row.label} />
          <ul className="divide-y divide-border rounded-lg border border-border text-xs">
            {touching.map(a => {
              const t = a.byCompetency[row.competency]!;
              return (
                <li key={a.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                  <span>
                    {a.label} <span className="text-muted-foreground">· {dateText(a.at)}</span>
                  </span>
                  <span className="font-semibold tabular-nums">
                    {t.correct}/{t.total}
                  </span>
                </li>
              );
            })}
            {touching.length === 0 && <li className="px-3 py-2 text-muted-foreground">No assessment touched this competency yet.</li>}
          </ul>
        </div>
      )}
    </li>
  );
};

const ActivityRow = ({ activity, competency, audience }: { activity: Activity; competency: string; audience: Audience }) => {
  const [open, setOpen] = useState(false);
  const entries = Object.entries(activity.byCompetency).filter(([c]) => competency === 'all' || c === competency) as [string, Tally][];
  const items = activity.items.filter(i => competency === 'all' || i.competency === competency);
  const score = competency === 'all' ? { correct: activity.correct, total: activity.total } : activity.byCompetency[competency as keyof typeof activity.byCompetency];
  return (
    <li className="rounded-xl border border-border bg-card p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="mr-2 rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold">{ACTIVITY_LABEL[activity.kind]}</span>
          <span className="text-sm font-medium">{activity.label}</span>
          <p className="text-xs text-muted-foreground">
            {dateText(activity.at)}
            {activity.note ? ` · ${activity.note}` : ''}
          </p>
        </div>
        <span className="font-display text-lg font-bold tabular-nums">
          {score && score.total ? `${score.correct}/${score.total}` : '–'}
          {score && score.total ? <span className="ml-1 text-xs text-muted-foreground">{pct(score)}%</span> : null}
        </span>
      </div>
      {entries.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {entries.map(([c, t]) => (
            <span
              key={c}
              className={cn(
                'rounded-full border px-2 py-0.5 text-[11px]',
                t.correct === t.total ? 'border-accent/40 text-accent' : t.correct * 2 <= t.total ? 'border-destructive/40 text-destructive' : 'border-signal-amber/40 text-signal-amber'
              )}
            >
              {getCompetencyLabel(c)} {t.correct}/{t.total}
            </span>
          ))}
        </div>
      )}
      {items.length > 0 && (
        <>
          <button type="button" onClick={() => setOpen(o => !o)} className="flex items-center gap-1 text-xs font-medium text-primary" aria-expanded={open}>
            {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            {open ? 'Hide' : 'Show'} {items.length} {activity.kind === 'drive' || activity.kind === 'repeat' || activity.kind === 'final' ? 'scenario' : 'item'}
            {items.length === 1 ? '' : 's'}
          </button>
          {open && (
            <ul className="space-y-1 text-xs">
              {items.map(i => (
                <li key={i.id} className="flex flex-wrap justify-between gap-2">
                  <span className={i.correct ? 'text-muted-foreground' : 'text-destructive'}>
                    {i.correct ? '✓' : '✗'} {i.id} <span className="text-muted-foreground">({getCompetencyLabel(i.competency)})</span>
                  </span>
                  {audience === 'admin' && i.difficulty !== null && (
                    <span className="tabular-nums text-muted-foreground">
                      b = {i.difficulty.toFixed(2)}
                      {i.unexpected ? <span className="ml-1 text-destructive">unexpected miss</span> : null}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
};

const IrtPanel = ({ report, irt, availability }: { report: ProgressReport; irt: IrtInterpretation | null; availability: IrtAvailability }) => {
  const { irt: status } = report;
  const person = status.person;
  const learner = status.audience === 'learner';
  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-4 text-sm">
      <p>
        Pre-test: <span className="font-semibold">{status.preStatus ?? 'not taken'}</span> · Post-test:{' '}
        <span className="font-semibold">{status.postStatus ?? 'not taken'}</span>
        {status.postBlock && (
          <>
            {' '}
            · IRT routed the post-test to the <span className="font-semibold">{status.postBlock}</span> block
            {status.routingScore !== null ? ` (routing-block score ${status.routingScore})` : ''}
          </>
        )}
      </p>
      {!learner &&
        (person ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">Study code</dt>
              <dd className="font-semibold">{person.playerCode}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">θ pre (SE)</dt>
              <dd className="font-semibold tabular-nums">
                {person.thetaPre.toFixed(2)} ({person.sePre.toFixed(2)}) · {person.scorePre}/{person.itemsPre}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">θ post (SE)</dt>
              <dd className="font-semibold tabular-nums">
                {person.thetaPost !== null ? `${person.thetaPost.toFixed(2)} (${person.sePost?.toFixed(2)}) · ${person.scorePost}/${person.itemsPost}` : '–'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Gain (SE)</dt>
              <dd className="font-semibold tabular-nums">
                {person.gain !== null ? `${person.gain >= 0 ? '+' : ''}${person.gain.toFixed(2)} (${person.gainSe?.toFixed(2)})${person.gainBeyondError ? ', beyond error' : ''}` : '–'}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-xs text-muted-foreground">This account has no row in the published Rasch analysis (no study code, or not yet analysed).</p>
        ))}
      {irt ? (
        <>
          {!learner && <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">What the learner sees</p>}
          <IrtLearnerPanel irt={irt} block={status.postBlock} audience={status.audience} />
        </>
      ) : learner ? (
        <p className="text-xs text-muted-foreground">
          {availability === 'not-published' && status.preStatus
            ? 'Your IRT result has not been published yet. The research team publishes it once the tests are scored with the Rasch model. '
            : ''}
          The post-test starts with a routing block; IRT (the Rasch model) uses your score on it to give you the easy, medium or hard second block that
          measures your ability most precisely.
        </p>
      ) : null}
    </div>
  );
};

export const ProgressReportView = ({ uid, audience, heading }: { uid: string | null; audience: Audience; heading?: string }) => {
  const { report, irt, irtAvailability, summary, loading, error, unavailable, refresh } = useProgressReport(uid, audience);
  const [kind, setKind] = useState<ActivityKind | 'all'>('all');
  const [competency, setCompetency] = useState<string>('all');

  const kindsTaken = useMemo(() => ACTIVITY_KINDS.filter(k => (report?.counts[k] ?? 0) > 0), [report]);
  const activities = useMemo(
    () =>
      (report?.activities ?? [])
        .filter(a => kind === 'all' || a.kind === kind)
        .filter(a => competency === 'all' || a.byCompetency[competency as keyof typeof a.byCompetency])
        .slice()
        .reverse(),
    [report, kind, competency]
  );

  if (!uid) {
    return <p className="text-sm text-muted-foreground">Sign in to see your progress report.</p>;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">{heading ?? 'Progress report'}</h1>
          <p className="text-sm text-muted-foreground">
            Every assessment taken, per competency, with BKT mastery and IRT. Built from the saved records; nothing is recomputed.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={loading}>
          <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} /> Refresh
        </Button>
      </div>

      {error && <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {unavailable.length > 0 && (
        <p className="rounded-lg border border-signal-amber/40 bg-signal-amber/10 p-3 text-xs text-signal-amber">
          Some records could not be read and are left out: {unavailable.join(', ')}.
        </p>
      )}
      {loading && !report && <p className="text-sm text-muted-foreground">Reading the records…</p>}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label="Mastered" value={`${report.masteredCount}/11`} hint="competencies at level 4" />
            <Tile label="Mean mastery" value={report.meanMastery !== null ? report.meanMastery.toFixed(2) : '–'} hint="BKT P(L), all competencies" />
            <Tile label="Assessments" value={String(report.activities.length)} hint={kindsTaken.map(k => `${report.counts[k]} ${ACTIVITY_LABEL[k].toLowerCase()}`).join(', ') || 'none yet'} />
            <Tile label="Last activity" value={report.lastActivityAt ? new Date(report.lastActivityAt).toLocaleDateString() : '–'} />
          </div>

          {summary && (
            <Section
              icon={ClipboardList}
              title="Summary"
              description="Every interpretation on this page side by side: course mastery (BKT), the knowledge level (IRT), the scores, and where they agree or not."
            >
              <ProgressSummaryCard summary={summary} />
            </Section>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Show:</span>
            {(['all', ...kindsTaken] as const).map(k => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs',
                  kind === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground'
                )}
              >
                {k === 'all' ? 'All' : ACTIVITY_LABEL[k]}
              </button>
            ))}
            <select
              value={competency}
              onChange={e => setCompetency(e.target.value)}
              className="ml-auto rounded-md border border-border bg-background px-2 py-1 text-xs"
              aria-label="Competency"
            >
              <option value="all">All competencies</option>
              {report.competencies.map(c => (
                <option key={c.competency} value={c.competency}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <Section
            icon={Gauge}
            title="By competency"
            description="BKT mastery now, a priority tag (Major: review first; Minor: practise further; Neutral: no action needed), and correct out of asked in each kind of assessment."
          >
            <ul className="grid items-start gap-3 lg:grid-cols-2">
              {report.competencies
                .filter(c => competency === 'all' || c.competency === competency)
                .map(c => (
                  <CompetencyCard key={c.competency} row={c} kinds={kindsTaken.length ? kindsTaken : ACTIVITY_KINDS} activities={report.activities} audience={audience} />
                ))}
            </ul>
          </Section>

          <Section icon={ListChecks} title="Assessments taken" description="Newest first. Each one's score per competency; open one to see its scenarios or items.">
            <ul className="space-y-2">
              {activities.map(a => (
                <ActivityRow key={`${a.kind}-${a.id}`} activity={a} competency={competency} audience={audience} />
              ))}
              {activities.length === 0 && <li className="text-sm text-muted-foreground">Nothing taken yet{kind !== 'all' || competency !== 'all' ? ' for this filter' : ''}.</li>}
            </ul>
          </Section>

          <Section icon={Sigma} title="Knowledge level (IRT)" description="The pre-test and post-test, scored with the Rasch model.">
            <IrtPanel report={report} irt={irt} availability={irtAvailability} />
          </Section>

          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <TrendingUp className="h-3 w-3" /> Mock exams are not BKT evidence, so they check the mastery estimate independently. BKT reads the pre-test, short quizzes and drives.
          </p>
        </>
      )}
    </div>
  );
};

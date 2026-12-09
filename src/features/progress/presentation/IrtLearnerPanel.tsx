/**
 * The learner's IRT result in words: a level before and after the course on
 * one scale, whether the change is real, where it sits against the pass mark,
 * and the competencies whose questions are easy or hard at their level. An
 * admin sees the same panel, as the learner sees it.
 */
import { cn } from '@/shared/ui/cn';
import {
  BAND_TEXT,
  bandScalePosition,
  changeText,
  IRT_BAND_CUTOFFS,
  CHALLENGE_BELOW,
  PASS_CHECK_TEXT,
  sharePercent,
  STRENGTH_AT,
  type CompetencyIrt,
  type IrtBand,
  type IrtInterpretation,
  type IrtLevel,
} from '../domain/irtInterpretation';

const BAND_FILL: Record<IrtBand, string> = {
  beginning: 'bg-destructive/10',
  developing: 'bg-signal-amber/10',
  proficient: 'bg-accent/10',
  advanced: 'bg-primary/10',
};

const BANDS: IrtBand[] = ['beginning', 'developing', 'proficient', 'advanced'];
const TICKS = [0, IRT_BAND_CUTOFFS.developing, IRT_BAND_CUTOFFS.proficient, IRT_BAND_CUTOFFS.advanced, 1];

/** A share's place on the equal-width band scale, as a CSS length. */
const at = (share: number) => `${bandScalePosition(share) * 100}%`;

const LevelCard = ({ title, level }: { title: string; level: IrtLevel }) => (
  <div className="rounded-lg border border-border p-3">
    <p className="text-xs text-muted-foreground">{title}</p>
    <p className="font-display text-xl font-bold">{BAND_TEXT[level.band].label}</p>
    <p className="text-xs text-muted-foreground">
      About {sharePercent(level.share)} of the test questions expected correct (likely {sharePercent(level.shareLow)} to {sharePercent(level.shareHigh)})
    </p>
  </div>
);

/** One row of the scale: the estimate as a dot, its 95% range as a bar. */
const ScaleRow = ({ label, level, strong }: { label: string; level: IrtLevel; strong: boolean }) => (
  <div className="grid grid-cols-[3.25rem_1fr] items-center gap-2">
    <span className="text-xs text-muted-foreground">{label}</span>
    <div className="relative h-5" title={`${label}: about ${sharePercent(level.share)}, likely ${sharePercent(level.shareLow)} to ${sharePercent(level.shareHigh)}`}>
      <div
        className={cn('absolute top-1/2 h-1 -translate-y-1/2 rounded-full', strong ? 'bg-primary' : 'bg-muted-foreground/60')}
        style={{ left: at(level.shareLow), width: `calc(${at(level.shareHigh)} - ${at(level.shareLow)})` }}
      />
      <div
        className={cn(
          'absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card',
          strong ? 'bg-primary' : 'bg-muted-foreground'
        )}
        style={{ left: at(level.share) }}
      />
    </div>
  </div>
);

const LevelScale = ({ irt }: { irt: IrtInterpretation }) => (
  <div className="space-y-1.5" aria-label="The level on the four bands, with each estimate's likely range">
    <div className="grid grid-cols-[3.25rem_1fr] gap-2">
      <span />
      <div className="relative flex h-6 overflow-hidden rounded-md text-[10px] font-medium">
        {BANDS.map(band => (
          <div key={band} className={cn('flex w-1/4 items-center justify-center border-r border-card last:border-r-0', BAND_FILL[band])}>
            <span className="truncate px-0.5">{BAND_TEXT[band].label}</span>
          </div>
        ))}
      </div>
    </div>
    {irt.after && <ScaleRow label="After" level={irt.after} strong />}
    <ScaleRow label="Before" level={irt.before} strong={!irt.after} />
    <div className="grid grid-cols-[3.25rem_1fr] gap-2 text-[10px] text-muted-foreground">
      <span />
      <div className="relative h-3">
        {TICKS.map((x, i) => (
          <span
            key={x}
            className={cn('absolute', i === 0 ? '' : i === TICKS.length - 1 ? '-translate-x-full' : '-translate-x-1/2')}
            style={{ left: at(x) }}
          >
            {sharePercent(x)}
          </span>
        ))}
      </div>
    </div>
  </div>
);

const CompetencyChips = ({ rows, tone }: { rows: readonly CompetencyIrt[]; tone: 'good' | 'next' }) =>
  rows.length ? (
    <div className="flex flex-wrap gap-1.5">
      {rows.map(c => (
        <span
          key={c.competency}
          className={cn('rounded-full border px-2 py-0.5 text-xs', tone === 'good' ? 'border-accent/40 text-accent' : 'border-signal-amber/40 text-signal-amber')}
          title={`About ${sharePercent(c.share)} of its ${c.items} test question${c.items === 1 ? '' : 's'} expected correct`}
        >
          {c.label} <span className="text-muted-foreground">{sharePercent(c.share)}</span>
        </span>
      ))}
    </div>
  ) : (
    <p className="text-xs text-muted-foreground">None.</p>
  );

export const IrtLearnerPanel = ({ irt, block, audience }: { irt: IrtInterpretation; block: string | null; audience: 'learner' | 'admin' }) => {
  const learner = audience === 'learner';
  const your = learner ? 'your' : 'their';
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <LevelCard title="Before the course (pre-test)" level={irt.before} />
        {irt.after ? (
          <LevelCard title="After the course (post-test)" level={irt.after} />
        ) : (
          <div className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">After the course: the post-test result is not in yet.</div>
        )}
      </div>
      {changeText(irt) && <p className="text-sm">{changeText(irt)}</p>}

      <LevelScale irt={irt} />

      <div className="rounded-lg border border-border p-3 text-sm">
        <p className="font-semibold">Against the pass mark</p>
        <p>{PASS_CHECK_TEXT[irt.passCheck]}</p>
        <p className="text-xs text-muted-foreground">
          The {sharePercent(irt.passAt)} mark is the app's mock exam pass mark. This is an estimate from the study's test questions, not a prediction of the LTO exam.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold">Strengths</p>
          <CompetencyChips rows={irt.strengths} tone="good" />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold">Next challenges</p>
          <CompetencyChips rows={irt.challenges} tone="next" />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        IRT measures one overall ability, so strengths and next challenges come from how hard each competency's test questions are for someone at {your} level
        ({`strength: ${sharePercent(STRENGTH_AT)} or more expected correct; next challenge: under ${sharePercent(CHALLENGE_BELOW)}`}). The course mastery above tracks each competency
        on its own.
      </p>

      {block && (
        <p className="text-xs text-muted-foreground">
          Post-test: {learner ? 'you' : 'they'} scored {block === 'hard' ? 'high' : block === 'easy' ? 'lower' : 'in the middle'} on the first part, so IRT gave{' '}
          {learner ? 'you' : 'them'} the{' '}
          <span className="font-semibold">{block}</span> second part, which measures {block === 'hard' ? 'strong learners' : block === 'easy' ? 'learners still building up' : 'learners in the middle'} most
          precisely.
        </p>
      )}
      <p className="text-[11px] text-muted-foreground">
        Scored with the Rasch model (calibration {irt.calibrationId}), published {new Date(irt.reportGeneratedAt).toLocaleDateString()}.
      </p>
    </div>
  );
};

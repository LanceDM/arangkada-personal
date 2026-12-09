/** Every interpretation on the page, side by side: one headline, then a line each, with where each line comes from. */
import { cn } from '@/shared/ui/cn';
import type { ProgressSummary, SummaryPointId } from '../domain/progressSummary';

const POINT_STYLE: Partial<Record<SummaryPointId, string>> = {
  strengths: 'border-l-accent',
  focus: 'border-l-signal-amber',
  mixed: 'border-l-muted-foreground',
  next: 'border-l-primary',
};

export const ProgressSummaryCard = ({ summary }: { summary: ProgressSummary }) => (
  <div className="rounded-xl border border-border bg-card p-4 space-y-3">
    <p className="font-display text-lg font-bold leading-snug">{summary.headline}</p>
    <ul className="space-y-2">
      {summary.points.map(p => (
        <li key={p.id} className={cn('border-l-2 border-l-border pl-3', POINT_STYLE[p.id])}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{p.title}</p>
          <p className="text-sm">{p.text}</p>
          {p.sources.length > 0 && (
            <p className="mt-0.5 flex flex-wrap gap-1">
              {p.sources.map(s => (
                <span key={s} className="rounded border border-border px-1.5 text-[10px] text-muted-foreground">
                  {s}
                </span>
              ))}
            </p>
          )}
        </li>
      ))}
    </ul>
  </div>
);

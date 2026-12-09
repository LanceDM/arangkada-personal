/**
 * How one competency's BKT mastery moved, answer by answer: P(L) after each
 * graded answer, the dot marking its source and whether it was right. The
 * dashed lines are the mastery levels' cutoffs (0.50, 0.80, 0.95).
 */
import type { TrajectoryPoint } from '../domain/progressReport';

const SOURCE_COLOR: Record<string, string> = {
  pre_test: '#8b5cf6',
  quiz: '#0ea5e9',
  drive: '#22c55e',
};
const SOURCE_LABEL: Record<string, string> = { pre_test: 'Pre-test', quiz: 'Short quiz', drive: 'Drive' };

export const TrajectoryChart = ({ points, label }: { points: readonly TrajectoryPoint[]; label: string }) => {
  if (points.length < 2) return <p className="text-xs text-muted-foreground">No BKT updates for this competency yet.</p>;
  const W = 560;
  const H = 150;
  const L = 34;
  const R = 8;
  const T = 8;
  const B = 22;
  const x = (i: number) => L + ((W - L - R) * i) / (points.length - 1);
  const y = (p: number) => T + (H - T - B) * (1 - p);
  const path = points.map((pt, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(pt.p).toFixed(1)}`).join('');
  const used = [...new Set(points.slice(1).map(p => p.source))];
  return (
    <figure className="space-y-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${label}: BKT mastery after each of ${points.length - 1} answers`}>
        {[0.5, 0.8, 0.95].map(c => (
          <g key={c}>
            <line x1={L} x2={W - R} y1={y(c)} y2={y(c)} stroke="currentColor" strokeOpacity={0.25} strokeDasharray="4 4" />
            <text x={L - 4} y={y(c) + 3} textAnchor="end" fontSize={9} fill="currentColor" fillOpacity={0.6}>
              {c.toFixed(2)}
            </text>
          </g>
        ))}
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity={0.3} />
        <path d={path} fill="none" stroke="currentColor" strokeOpacity={0.8} strokeWidth={2} />
        {points.slice(1).map((pt, i) => (
          <circle
            key={pt.seq}
            cx={x(i + 1)}
            cy={y(pt.p)}
            r={4}
            fill={pt.correct ? SOURCE_COLOR[pt.source] ?? '#94a3b8' : 'transparent'}
            stroke={SOURCE_COLOR[pt.source] ?? '#94a3b8'}
            strokeWidth={2}
          >
            <title>
              {`${SOURCE_LABEL[pt.source] ?? pt.source}, ${pt.correct ? 'correct' : 'wrong'}: P(L) ${pt.p.toFixed(3)}${pt.at ? `, ${new Date(pt.at).toLocaleString()}` : ''}`}
            </title>
          </circle>
        ))}
        <text x={L} y={H - 6} fontSize={9} fill="currentColor" fillOpacity={0.6}>
          start
        </text>
        <text x={W - R} y={H - 6} fontSize={9} textAnchor="end" fill="currentColor" fillOpacity={0.6}>
          answer {points.length - 1}
        </text>
      </svg>
      <figcaption className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        {used.map(s => (
          <span key={s} className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SOURCE_COLOR[s] ?? '#94a3b8' }} />
            {SOURCE_LABEL[s] ?? s}
          </span>
        ))}
        <span>filled = correct, hollow = wrong; dashed = Developing 0.50, Nearly mastered 0.80, Mastered 0.95</span>
      </figcaption>
    </figure>
  );
};

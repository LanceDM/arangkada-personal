import { AlertTriangle, BookOpen, CheckCircle2, ListChecks, RotateCcw, XCircle } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { MASTERY_DESCRIPTORS } from '@/domain/competencyRouting/mastery';
import type { MasteryStatus } from '../application/useMockExam';
import type { ExamQuestion } from '../domain/examItems';
import type { WeakArea } from '../domain/grading';
import { REASON_TEXT, TAG_TEXT, type ExamInterpretation, type PriorityTag } from '../domain/interpretation';

interface ExamResultsProps {
  questions: ExamQuestion[];
  answers: (number | null)[];
  score: number;
  passed: boolean;
  weakAreas: WeakArea[];
  interpretation: ExamInterpretation;
  masteryStatus: MasteryStatus;
  onRetake: () => void;
  onPractice: (levelId: number) => void;
  onBack: () => void;
}

export const ExamResults = ({
  questions,
  answers,
  score,
  passed,
  weakAreas,
  interpretation,
  masteryStatus,
  onRetake,
  onPractice,
  onBack,
}: ExamResultsProps) => (
  <div className="min-h-screen bg-background text-foreground px-4 py-8">
    <div className="max-w-2xl mx-auto space-y-8">
      <div className="text-center space-y-4">
        <div className="text-6xl">{passed ? '🎉' : '😔'}</div>
        <h1 className="font-display text-3xl font-bold">
          {passed ? 'PUMASA KA!' : 'HINDI PUMASA'}
        </h1>
        <p className="text-muted-foreground">
          {passed
            ? 'Congratulations! You passed the mock exam.'
            : "Don't worry — review your weak areas and try again."}
        </p>
        <div
          className={`inline-flex items-center gap-2 px-6 py-3 rounded-full text-2xl font-display font-bold ${passed ? 'bg-accent/20 text-accent' : 'bg-destructive/20 text-destructive'}`}
        >
          {score}/{questions.length}
        </div>
      </div>

      <CompetencyInterpretation interpretation={interpretation} masteryStatus={masteryStatus} onPractice={onPractice} />

      {weakAreas.length > 0 && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-sm font-bold">
            <AlertTriangle className="w-4 h-4 text-signal-amber" />
            WEAK AREAS
          </div>
          <div className="space-y-3">
            {weakAreas.map(area => {
              const levelId = area.level;
              return (
                <div key={area.level} className="flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium">{area.label}</span>
                    <span className="text-xs text-destructive ml-2">
                      {area.wrong}/{area.total} wrong
                    </span>
                  </div>
                  <Button variant="ghost" size="sm" className="text-xs" onClick={() => onPractice(levelId)}>
                    Practice Level {levelId} →
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-4">
        <h2 className="font-display text-sm font-bold flex items-center gap-2">
          <BookOpen className="w-4 h-4" /> REVIEW WRONG ANSWERS
        </h2>
        {questions.map((q, i) => {
          if (answers[i] === q.correctIndex) return null;
          const given = answers[i];

          return (
            <div key={q.id} className="bg-card border border-border rounded-xl p-4 space-y-2">
              <p className="text-sm font-medium">
                Q{i + 1}. {q.question}
              </p>
              <div className="flex items-center gap-2 text-xs">
                <XCircle className="w-3 h-3 text-destructive" />
                <span className="text-destructive">
                  Your answer: {given !== null ? q.choices[given] : 'Not answered'}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <CheckCircle2 className="w-3 h-3 text-accent" />
                <span className="text-accent">Correct: {q.choices[q.correctIndex]}</span>
              </div>
              {q.lawCitation && (
                <p className="text-xs text-muted-foreground bg-muted/50 rounded-lg p-2 mt-1">📖 {q.lawCitation}</p>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 pb-8">
        <Button size="lg" className="font-display" onClick={onRetake}>
          <RotateCcw className="w-4 h-4 mr-2" /> RETAKE EXAM
        </Button>
        <Button variant="outline" onClick={onBack}>
          Back to Modes
        </Button>
      </div>
    </div>
  </div>
);

const TAG_STYLE: Record<PriorityTag, string> = {
  major: 'bg-destructive/15 text-destructive border-destructive/40',
  minor: 'bg-signal-amber/15 text-signal-amber border-signal-amber/40',
  neutral: 'bg-accent/15 text-accent border-accent/40',
};

const SOURCE_TEXT: Record<MasteryStatus, string> = {
  idle: '',
  loading: 'Reading your mastery from the course...',
  loaded: 'Based on your answers in this sitting and your mastery from the course (BKT).',
  none: 'Based on your answers in this sitting. Your course mastery will be added once you have played the levels.',
  unavailable: 'Based on your answers in this sitting. Sign in to include your mastery from the course.',
};

interface InterpretationProps {
  interpretation: ExamInterpretation;
  masteryStatus: MasteryStatus;
  onPractice: (levelId: number) => void;
}

/** Per-competency results: a priority tag, why, and the missed items to look at. */
const CompetencyInterpretation = ({ interpretation, masteryStatus, onPractice }: InterpretationProps) => {
  const { rows } = interpretation;
  if (rows.length === 0) return null;
  const counts = { major: 0, minor: 0, neutral: 0 };
  rows.forEach(r => (counts[r.tag] += 1));

  return (
    <section className="bg-card border border-border rounded-2xl p-6 space-y-4" aria-labelledby="by-competency">
      <div className="space-y-1">
        <h2 id="by-competency" className="flex items-center gap-2 font-display text-sm font-bold">
          <ListChecks className="w-4 h-4" /> YOUR RESULTS BY COMPETENCY
        </h2>
        <p className="text-xs text-muted-foreground">{SOURCE_TEXT[masteryStatus]}</p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          {(['major', 'minor', 'neutral'] as const).map(tag => (
            <span key={tag} className={`rounded-full border px-2 py-0.5 ${TAG_STYLE[tag]}`}>
              {counts[tag]} {TAG_TEXT[tag].label} · {TAG_TEXT[tag].advice}
            </span>
          ))}
        </div>
      </div>

      <ul className="space-y-3">
        {rows.map(row => (
          <li key={row.competency} className="rounded-xl border border-border p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">{row.label}</span>
              <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${TAG_STYLE[row.tag]}`}>
                {TAG_TEXT[row.tag].label} · {TAG_TEXT[row.tag].advice}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                {row.correct}/{row.total} correct
              </span>
              {row.mastery && (
                <span>
                  Mastery: {MASTERY_DESCRIPTORS[row.mastery.level]} ({row.mastery.p.toFixed(2)})
                </span>
              )}
            </div>
            <ul className="text-xs space-y-0.5">
              {row.reasons.map(reason => (
                <li key={reason}>{REASON_TEXT[reason]}</li>
              ))}
              {row.disagrees && (
                <li className="text-signal-amber">
                  Your course mastery is high, but you missed half or more here. Worth a second look.
                </li>
              )}
            </ul>
            {row.missed.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground">
                  {row.missed.length} missed item{row.missed.length > 1 ? 's' : ''}
                  {interpretation.usedIrt ? ', easiest first' : ''}
                </summary>
                <ul className="mt-2 space-y-2">
                  {row.missed.map(item => (
                    <li key={item.itemId} className="flex items-start justify-between gap-2">
                      <span>
                        Q{item.position}. {item.question}
                        {item.unexpected && <span className="ml-1 text-destructive">(expected correct)</span>}
                      </span>
                      <Button variant="ghost" size="sm" className="shrink-0 text-xs" onClick={() => onPractice(item.level)}>
                        Level {item.level} →
                      </Button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

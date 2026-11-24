import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import type { ExamQuestion } from '../domain/questionBank';
import { COMPETENCY_TO_LEVEL, type WeakArea } from '../domain/grading';

interface ExamResultsProps {
  questions: ExamQuestion[];
  score: number;
  passed: boolean;
  weakAreas: WeakArea[];
  onRetake: () => void;
  onPractice: (levelId: number) => void;
  onBack: () => void;
}

export const ExamResults = ({
  questions,
  score,
  passed,
  weakAreas,
  onRetake,
  onPractice,
  onBack,
}: ExamResultsProps) => (
  <div className="min-h-screen bg-background text-foreground px-4 py-8">
    <div className="max-w-2xl mx-auto space-y-8">
      <div className="text-center space-y-4">
        <h1 className="font-display text-3xl font-bold">
          {passed ? 'PASSED' : 'NOT PASSED'}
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

      {weakAreas.length > 0 && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-sm font-bold">
            <AlertTriangle className="w-4 h-4 text-signal-amber" />
            WEAK AREAS
          </div>
          <div className="space-y-3">
            {weakAreas.map(area => {
              const levelId = COMPETENCY_TO_LEVEL[area.competency];
              return (
                <div key={area.competency} className="flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium">{area.label}</span>
                    <span className="text-xs text-destructive ml-2">
                      {area.wrong}/{area.total} wrong
                    </span>
                  </div>
                  {levelId !== undefined && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs"
                      onClick={() => onPractice(levelId)}
                    >
                      Practice Level {levelId} →
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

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

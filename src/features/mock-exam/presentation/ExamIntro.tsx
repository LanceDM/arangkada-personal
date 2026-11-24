import { ArrowLeft } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { PASS_RATIO } from '../domain/grading';
import type { QuestionBankStatus } from '../application/useMockExam';

const BANK_LABEL: Record<QuestionBankStatus, string> = {
  loading: 'Loading...',
  ready: 'Ready',
  short: 'Not enough items',
  error: 'Could not load',
};

interface ExamIntroProps {
  bankSize: number;
  sittingSize: number;
  bankStatus: QuestionBankStatus;
  requiredScore: number;
  onStart: () => void;
  onRetry: () => void;
  onBack: () => void;
}

export const ExamIntro = ({
  bankSize,
  sittingSize,
  bankStatus,
  requiredScore,
  onStart,
  onRetry,
  onBack,
}: ExamIntroProps) => (
  <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
    <div className="max-w-md w-full text-center space-y-6">
      <div className="text-6xl mb-4">📝</div>
      <h1 className="font-display text-3xl font-bold">EKSAMEN MODE</h1>
      <p className="text-muted-foreground">Theoretical Exam Simulation</p>
      <div className="bg-card border border-border rounded-2xl p-6 text-left space-y-3">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Questions</span>
          <span className="font-bold">
            {sittingSize} items{bankStatus === 'ready' ? ` (from ${bankSize})` : ''}
          </span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Time Limit</span>
          <span className="font-bold">1 hour 30 minutes</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Navigation</span>
          <span className="font-bold">Forward only</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Passing Score</span>
          <span className="font-bold">
            {requiredScore}/{sittingSize} ({Math.round(PASS_RATIO * 100)}%)
          </span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Question Bank</span>
          <span className="font-bold">{BANK_LABEL[bankStatus]}</span>
        </div>
      </div>
      {bankStatus === 'short' && (
        <p className="text-sm text-destructive">
          The question bank has {bankSize} active items. A sitting needs {sittingSize}.
        </p>
      )}
      {bankStatus === 'error' ? (
        <Button size="lg" className="w-full font-display text-lg py-6" onClick={onRetry}>
          RETRY
        </Button>
      ) : (
        <Button
          size="lg"
          className="w-full font-display text-lg py-6"
          disabled={bankStatus !== 'ready'}
          onClick={onStart}
        >
          {bankStatus === 'loading' ? 'LOADING QUESTIONS' : 'START EXAM'}
        </Button>
      )}
      <Button variant="ghost" className="w-full" onClick={onBack}>
        <ArrowLeft className="w-4 h-4 mr-2" /> Back to Modes
      </Button>
    </div>
  </div>
);

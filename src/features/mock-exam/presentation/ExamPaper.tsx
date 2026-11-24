import { useState } from 'react';
import { ChevronRight, Clock } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { getCompetencyLabel } from '@/domain/learner/profile';
import { useLanguage } from '@/shared/i18n/useText';
import { useLeaveGuard } from './useLeaveGuard';
import { questionIn, type ExamQuestion } from '../domain/questionBank';

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

interface ExamPaperProps {
  questions: ExamQuestion[];
  answers: (number | null)[];
  currentIndex: number;
  timeLeft: number;
  onNext: () => void;
  onAnswer: (choiceIndex: number) => void;
  onSubmit: () => void;
}

export const ExamPaper = ({
  questions,
  answers,
  currentIndex,
  timeLeft,
  onNext,
  onAnswer,
  onSubmit,
}: ExamPaperProps) => {
  const [confirming, setConfirming] = useState(false);
  // The exam moves forward only, so leaving an item blank is asked about first.
  const [confirmingBlank, setConfirmingBlank] = useState(false);
  const { language } = useLanguage();
  const guard = useLeaveGuard(true);
  const current = questions[currentIndex];
  const shown = questionIn(current, language);
  const answered = answers.filter(a => a !== null).length;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card">
        <span className="font-display text-xs font-bold">
          {currentIndex + 1} / {questions.length}
        </span>
        <div
          className={`flex items-center gap-1 font-display text-sm font-bold ${timeLeft < 60 ? 'text-destructive animate-pulse' : ''}`}
        >
          <Clock className="w-4 h-4" />
          {formatTime(timeLeft)}
        </div>
        <span className="text-xs text-muted-foreground">{answered} answered</span>
      </div>

      <div className="flex-1 px-4 py-6 space-y-6">
        <div className="bg-card border border-border rounded-2xl p-6">
          <span className="text-xs text-muted-foreground mb-2 block">
            {getCompetencyLabel(current.competency)}
          </span>
          <p className="text-base font-medium leading-relaxed">{shown.question}</p>
          {current.image && (
            <img src={current.image} alt="" className="mt-4 max-h-40 mx-auto object-contain" />
          )}
        </div>

        <div className="space-y-3">
          {shown.choices.map((choice, i) => (
            <button
              key={i}
              onClick={() => onAnswer(i)}
              className={`w-full text-left p-4 rounded-xl border text-sm transition-all ${
                answers[currentIndex] === i
                  ? 'bg-primary/10 border-primary text-foreground'
                  : 'bg-card border-border hover:border-primary/40 text-foreground'
              }`}
            >
              <span className="font-bold mr-2">{String.fromCharCode(65 + i)}.</span>
              {choice}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-4 border-t border-border flex gap-3">
        {currentIndex < questions.length - 1 ? (
          <Button
            className="flex-1"
            onClick={() => (answers[currentIndex] === null ? setConfirmingBlank(true) : onNext())}
          >
            Next <ChevronRight className="w-4 h-4 ml-1" />
          </Button>
        ) : (
          <Button
            className="flex-1 bg-accent hover:bg-accent/90"
            onClick={() => setConfirming(true)}
          >
            Submit Exam
          </Button>
        )}
        <Dialog open={guard.asking} onOpenChange={open => !open && guard.stay()}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Leave the exam?</DialogTitle>
              <DialogDescription>
                Your answers will be lost and this sitting will not be scored.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={guard.stay}>Stay in the exam</Button>
              <Button variant="outline" onClick={guard.leave}>
                Leave
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={confirmingBlank} onOpenChange={setConfirmingBlank}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Leave this item blank?</DialogTitle>
              <DialogDescription>
                You have not answered this item. You cannot come back to it once you continue.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmingBlank(false)}>
                Go back and answer
              </Button>
              <Button
                onClick={() => {
                  setConfirmingBlank(false);
                  onNext();
                }}
              >
                Continue blank
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={confirming} onOpenChange={setConfirming}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Submit Exam?</DialogTitle>
              <DialogDescription>
                You still have {questions.length - answered} unanswered question(s). Are you sure
                you want to submit?
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                className="bg-accent hover:bg-accent/90"
                onClick={() => {
                  setConfirming(false);
                  onSubmit();
                }}
              >
                Yes, Submit
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
};

import { useMockExam } from '../application/useMockExam';
import { ExamIntro } from './ExamIntro';
import { ExamPaper } from './ExamPaper';
import { ExamResults } from './ExamResults';

interface MockExamProps {
  onBack: () => void;
  /** Where a weak-area shortcut goes. The exam never navigates on its own. */
  onPractice: (levelId: number) => void;
  /** Where the full progress report is, when the page has one. */
  onProgress?: () => void;
}

export const MockExam = ({ onBack, onPractice, onProgress }: MockExamProps) => {
  const exam = useMockExam();

  if (exam.phase === 'intro') {
    return (
      <ExamIntro
        bankSize={exam.bankSize}
        sittingSize={exam.sittingSize}
        bankStatus={exam.bankStatus}
        requiredScore={exam.requiredScore}
        onStart={exam.start}
        onRetry={exam.retryBank}
        onBack={onBack}
      />
    );
  }

  if (exam.phase === 'results') {
    return (
      <ExamResults
        questions={exam.questions}
        score={exam.score}
        passed={exam.passed}
        weakAreas={exam.weakAreas}
        interpretation={exam.interpretation}
        masteryStatus={exam.masteryStatus}
        onRetake={exam.restart}
        onProgress={onProgress}
        onPractice={onPractice}
        onBack={onBack}
      />
    );
  }

  return (
    <ExamPaper
      questions={exam.questions}
      answers={exam.answers}
      currentIndex={exam.currentIndex}
      timeLeft={exam.timeLeft}
      onNext={exam.next}
      onAnswer={exam.answer}
      onSubmit={exam.submit}
    />
  );
};

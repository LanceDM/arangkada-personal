import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuthSession } from '@/features/auth';
import { MockExam } from '@/features/mock-exam';
import { isMockExamUnlocked, useProgressStore } from '@/features/progression';
import { Button } from '@/shared/ui/button';

const MockExamPage = () => {
  const navigate = useNavigate();
  const { levelResults } = useProgressStore();
  const { isAdmin } = useAuthSession();

  // The same check as the mode menu, so a typed URL opens nothing the menu
  // would not. A locked screen rather than a redirect: a signed-in player's
  // progress arrives after the first render, and this re-renders when it does.
  if (!isMockExamUnlocked(levelResults, isAdmin)) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center space-y-4">
          <Lock className="w-10 h-10 text-destructive mx-auto" />
          <h1 className="font-display text-2xl font-bold">EKSAMEN MODE IS LOCKED</h1>
          <p className="text-muted-foreground text-sm">
            Pass the Final Mission (Level 12) in Story Mode to unlock the mock exam.
          </p>
          <Button variant="outline" onClick={() => navigate('/play')}>
            Back to Modes
          </Button>
        </div>
      </div>
    );
  }

  return (
    <MockExam
      onBack={() => navigate('/play')}
      // The weak-area shortcut lands on the level map rather than jumping
      // straight into a briefing: the map is what enforces the unlock ladder,
      // and a suggested level is not necessarily one the player has reached.
      onPractice={() => navigate('/play/story')}
      onProgress={() => navigate('/play/progress')}
    />
  );
};

export default MockExamPage;

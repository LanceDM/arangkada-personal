/**
 * `/play/progress`: the signed-in learner's own progress report: every
 * assessment they took, per competency, with BKT mastery and IRT.
 */
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import AppLayout from '@/app/layout/AppLayout';
import { useAuthSession } from '@/features/auth';
import { ProgressReportView } from '@/features/progress';
import { Button } from '@/shared/ui/button';

const ProgressPage = () => {
  const navigate = useNavigate();
  const { user } = useAuthSession();
  return (
    <AppLayout>
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back
        </Button>
        <ProgressReportView uid={user?.uid ?? null} audience="learner" heading="My progress" />
      </div>
    </AppLayout>
  );
};

export default ProgressPage;

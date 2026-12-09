/**
 * `/admin/progress/:uid`: any account's progress report, read by an admin,
 * with its test sittings and its row of the published Rasch analysis. Reads only.
 */
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuthSession } from '@/features/auth';
import { ProgressReportView } from '@/features/progress';

const LearnerProgressPage = () => {
  const { uid } = useParams();
  const { isAdmin } = useAuthSession();
  if (!isAdmin) return <p className="text-sm text-muted-foreground">Admins only.</p>;
  return (
    <div className="space-y-4">
      <Link to="/admin/players" className="inline-flex items-center gap-1 text-xs text-primary">
        <ArrowLeft className="h-3 w-3" /> Players
      </Link>
      <ProgressReportView uid={uid ?? null} audience="admin" heading="Learner progress" />
    </div>
  );
};

export default LearnerProgressPage;

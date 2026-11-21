import { Navigate, useNavigate } from 'react-router-dom';
import AppLayout from '@/app/layout/AppLayout';
import { MissionBriefing } from '@/features/driving-sim';
import { useStoryRun } from './storyRunContext';

/**
 * The pre-drive lesson flow: module, lesson reader and checkpoint quiz.
 *
 * The one run screen that deep-links honestly in Legacy. Entering a briefing
 * *is* the fresh-entry path - there is no prior state to restore, so a cold
 * load rolls the level and runs the adaptive decision, exactly as arriving
 * from the map would have done. In a New group an entry is planned by
 * Continue or a free replay, so a cold load has no plan and returns to the
 * map; the briefing then also says which move of the course this is, and why.
 */
const BriefingPage = () => {
  const navigate = useNavigate();
  const { activeLevel, levelConfig, weakArea, course, beginDrive, courseBriefing, courseReentering } = useStoryRun();

  // `buildLevelConfig` returns null for a level id with no content behind it.
  if (activeLevel === null || !levelConfig) return <Navigate to="/play/story" replace />;
  // A reload in the per-competency course: it re-enters the course first.
  if (courseReentering) {
    return (
      <AppLayout showFooter={false}>
        <div className="mx-auto mt-10 h-48 max-w-xl rounded-xl bg-muted animate-pulse" aria-busy="true" />
      </AppLayout>
    );
  }

  return (
    <AppLayout showFooter={false}>
      <MissionBriefing
        level={levelConfig}
        weakArea={weakArea}
        courseNote={course?.note ?? null}
        course={courseBriefing ?? null}
        onBack={() => navigate('/play/story')}
        onStartGame={() => {
          beginDrive(activeLevel);
          navigate(`/play/story/${activeLevel}/drive`);
        }}
      />
    </AppLayout>
  );
};

export default BriefingPage;

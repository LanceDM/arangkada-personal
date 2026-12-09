import { describe, expect, it } from 'vitest';
import { STUDY_STAGES } from '@/domain/study/studyStage';
import { surveyConfigured, surveyLink } from './studyConfig';
import { nextStepOf, STAGE_LABELS, studyAccountMayVisit } from './studyRoutes';

describe("a participant's paths", () => {
  it('always include the study pages, Settings and the auth links', () => {
    for (const stage of [...STUDY_STAGES, 'withdrawn', null] as const) {
      for (const path of ['/study', '/study/consent', '/settings', '/auth/reset-password']) {
        expect(studyAccountMayVisit(stage, path), `${stage} ${path}`).toBe(true);
      }
    }
  });

  it('open each test and Story Mode only at its own stage', () => {
    expect(studyAccountMayVisit('pre-test', '/play/pre-test')).toBe(true);
    expect(studyAccountMayVisit('tutorial', '/play/pre-test')).toBe(false);
    expect(studyAccountMayVisit('post-test', '/play/post-test')).toBe(true);
    expect(studyAccountMayVisit('levels', '/play/post-test')).toBe(false);
    for (const stage of ['tutorial', 'levels', 'final'] as const) {
      expect(studyAccountMayVisit(stage, '/play/story')).toBe(true);
      expect(studyAccountMayVisit(stage, '/play/story/3/briefing')).toBe(true);
    }
    for (const stage of ['consent', 'device', 'pre-test', 'post-test', 'done', 'withdrawn'] as const) {
      expect(studyAccountMayVisit(stage, '/play/story')).toBe(false);
    }
  });

  it("keep Levels 7-11 out at every stage, outside the study's scope (STUDY_LAST_LEVEL 6)", () => {
    for (const stage of ['tutorial', 'levels', 'final'] as const) {
      expect(studyAccountMayVisit(stage, '/play/story/6/briefing')).toBe(true);
      expect(studyAccountMayVisit(stage, '/play/story/12/drive')).toBe(true);
      for (const level of [7, 8, 9, 10, 11]) expect(studyAccountMayVisit(stage, `/play/story/${level}/briefing`)).toBe(false);
    }
    expect(STAGE_LABELS.levels.en).toBe('Levels 1–6');
  });

  it('open the progress report at every stage once enrolled, never after a withdrawal', () => {
    for (const stage of STUDY_STAGES) expect(studyAccountMayVisit(stage, '/play/progress'), stage).toBe(true);
    expect(studyAccountMayVisit('withdrawn', '/play/progress')).toBe(false);
    expect(studyAccountMayVisit(null, '/play/progress')).toBe(false);
  });

  it('never include the Mock Exam, the Daily Challenge, the lesson reader, the mode menu or the admin area', () => {
    for (const path of ['/', '/play', '/play/eksamen', '/play/daily', '/learn/3', '/admin', '/admin/pilot', '/play/storyline']) {
      for (const stage of STUDY_STAGES) expect(studyAccountMayVisit(stage, path), `${stage} ${path}`).toBe(false);
    }
  });

  it('give every stage but a withdrawal one next step, the course entered by Continue', () => {
    for (const stage of STUDY_STAGES) expect(nextStepOf(stage)).not.toBeNull();
    expect(nextStepOf('withdrawn')).toBeNull();
    expect(nextStepOf('levels')).toMatchObject({ to: '/play/story', continueCourse: true });
    expect(nextStepOf('pre-test')).toMatchObject({ to: '/play/pre-test', continueCourse: false });
  });
});

describe('the survey link', () => {
  it("is the team's form with nothing about the participant in it", () => {
    expect(surveyConfigured()).toBe(true);
    expect(surveyConfigured('https://docs.google.com/forms/d/e/TEAM_TO_SUPPLY/viewform')).toBe(false);
    const link = new URL(surveyLink());
    expect(link.hostname).toBe('forms.gle');
    expect(link.pathname).toBe('/kmXYvKjJZiaGq7MZ6');
    expect(link.search).toBe('');
    expect(new URL(surveyLink('https://docs.google.com/forms/d/e/abc/viewform?usp=pp_url&entry.1=P-0007')).search).toBe('');
  });
});

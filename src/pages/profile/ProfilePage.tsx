/**
 * `/profile`: the signed-in player's own progress, ported from the team's
 * repository without its vehicle picker. Where the course stands and BKT's
 * P(L) per competency, from the evidence the course routes on. A study
 * account never reaches it: `StudyGate` keeps it to the study's own pages.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Gauge, Settings as SettingsIcon, User } from 'lucide-react';

import AppLayout from '@/app/layout/AppLayout';
import { accountLabel, useAuthSession } from '@/features/auth';
import {
  LEVELS,
  competencyCourseProgressOf,
  loadCompetencyCourseCursor,
  loadMasteryReport,
  playableLevelName,
  type MasteryRow,
} from '@/features/driving-sim';
import { competencyText } from '@/domain/learner/profile';
import { useLanguage, useText } from '@/shared/i18n/useText';
import type { Localized } from '@/shared/lib/localized';
import { profileMessages as m } from './messages';

type Progress = ReturnType<typeof competencyCourseProgressOf>;

const MasteryTable = ({ rows }: { rows: readonly MasteryRow[] }) => {
  const t = useText();
  return (
    <div className="divide-y divide-border rounded-2xl border border-border bg-card">
      {rows.map(row => {
        const percent = Math.round(row.p * 100);
        return (
          <div key={row.competency} className="grid grid-cols-1 gap-1 p-4 sm:grid-cols-[12rem_1fr] sm:items-center sm:gap-4">
            <p className="text-sm font-bold">{t(competencyText(row.competency))}</p>
            <div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t(competencyText(row.competency))}>
                <div className="h-full bg-primary" style={{ width: `${Math.max(2, percent)}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {percent}% · {t(m.answers(row.evidence.total, row.evidence.pre_test, row.evidence.quiz, row.evidence.drive))}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
};

const ProfilePage = () => {
  const navigate = useNavigate();
  const t = useText();
  const { language } = useLanguage();
  const { user, profile, isLoggedIn, loading, isAdmin } = useAuthSession();
  const uid = isLoggedIn && user ? user.uid : null;
  const [rows, setRows] = useState<MasteryRow[] | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let live = true;
    Promise.all([loadMasteryReport(uid), loadCompetencyCourseCursor(uid)])
      .then(([mastery, cursor]) => {
        if (!live) return;
        setRows(mastery);
        setProgress(cursor ? competencyCourseProgressOf(cursor) : null);
      })
      .catch(failure => live && setError(failure instanceof Error ? failure.message : String(failure)));
    return () => {
      live = false;
    };
  }, [uid]);

  const stage = (): Localized => {
    if (!progress || !progress.started) return m.notStarted;
    if (progress.endReason === 'certified') return m.courseFinished;
    if (progress.frontierLevel === 0) return m.tutorial;
    if (progress.frontierLevel === 12) return m.finalMission;
    const level = LEVELS.find(entry => entry.id === progress.frontierLevel);
    return level ? m.level(level.id, playableLevelName(level, language)) : { en: '—' };
  };

  if (!loading && !uid) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-3xl px-6 pt-28 text-center text-muted-foreground">{t(m.signIn)}</div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-4 pb-12 pt-24 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-5 w-5" />
            <span className="text-xs font-black uppercase tracking-widest">{t(m.back)}</span>
          </button>
          <button onClick={() => navigate('/settings')} className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
            <SettingsIcon className="h-4 w-4" />
            <span className="text-xs font-black uppercase tracking-widest">{t(m.settings)}</span>
          </button>
        </div>

        <section className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5">
          <div className="rounded-2xl bg-secondary p-3 text-primary"><User /></div>
          <div className="min-w-0">
            <p className="truncate text-2xl font-black italic">{accountLabel(user?.email, profile?.username) ?? '—'}</p>
            <p className="text-xs text-muted-foreground">
              {t(isAdmin ? m.admin : m.player)} · {t(stage())}
            </p>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center gap-2 px-1">
            <Gauge className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-black uppercase tracking-[0.2em]">{t(m.masteryTitle)}</h2>
          </div>
          <p className="px-1 text-xs text-muted-foreground">{t(m.masteryNote)}</p>
          {error && <p className="px-1 text-sm text-destructive">{error}</p>}
          {!rows && !error && <div className="h-64 animate-pulse rounded-2xl bg-muted" />}
          {rows && <MasteryTable rows={rows} />}
        </section>
      </div>
    </AppLayout>
  );
};

export default ProfilePage;

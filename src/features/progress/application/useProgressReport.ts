/** One account's progress report: read once, rebuilt on refresh. Reads only. */
import { useCallback, useEffect, useState } from 'react';
import { buildProgressReport, type Audience, type ProgressReport } from '../domain/progressReport';
import { interpretLearnerIrt, type IrtInterpretation } from '../domain/irtInterpretation';
import { summarizeProgress, type IrtAvailability, type ProgressSummary } from '../domain/progressSummary';
import { progressDeps } from './dependencies';

export interface ProgressReportState {
  report: ProgressReport | null;
  /** The learner's IRT result, interpreted; null until it is published (learner) or analysed (admin). */
  irt: IrtInterpretation | null;
  irtAvailability: IrtAvailability;
  /** Every interpretation, side by side. */
  summary: ProgressSummary | null;
  loading: boolean;
  error: string | null;
  unavailable: string[];
  refresh: () => void;
}

interface Settled {
  /** The request it answers: account, audience and refresh count. */
  key: string;
  report: ProgressReport | null;
  irt: IrtInterpretation | null;
  irtAvailability: IrtAvailability;
  summary: ProgressSummary | null;
  unavailable: string[];
  error: string | null;
}

export const useProgressReport = (uid: string | null, audience: Audience): ProgressReportState => {
  const [nonce, setNonce] = useState(0);
  const [settled, setSettled] = useState<Settled | null>(null);
  const account = uid ? `${uid}|${audience}` : null;
  const key = account ? `${account}|${nonce}` : null;

  useEffect(() => {
    if (!uid || !key) return;
    let live = true;
    progressDeps()
      .progress.load(uid, audience)
      .then(records => {
        if (!live) return;
        const report = buildProgressReport({ ...records.input, audience });
        const irt = records.irt.doc ? interpretLearnerIrt(records.irt.doc) : null;
        const irtAvailability: IrtAvailability = irt ? 'ready' : records.irt.availability === 'ready' ? 'not-analysed' : records.irt.availability;
        const summary = summarizeProgress({ report, irt, irtAvailability, audience });
        setSettled({ key, report, irt, irtAvailability, summary, unavailable: records.unavailable, error: null });
      })
      .catch(failure => {
        console.error('Could not read the progress report:', failure);
        if (live) {
          setSettled({
            key,
            report: null,
            irt: null,
            irtAvailability: 'not-analysed',
            summary: null,
            unavailable: [],
            error: 'The records could not be read. Check the connection and try again.',
          });
        }
      });
    return () => {
      live = false;
    };
  }, [uid, audience, key]);

  // While a refresh is read, the last report of the same account stays on screen.
  const sameAccount = settled && account && settled.key.startsWith(`${account}|`) ? settled : null;
  const refresh = useCallback(() => setNonce(n => n + 1), []);
  return {
    report: sameAccount?.report ?? null,
    irt: sameAccount?.irt ?? null,
    irtAvailability: sameAccount?.irtAvailability ?? 'not-analysed',
    summary: sameAccount?.summary ?? null,
    loading: !!key && settled?.key !== key,
    error: settled?.key === key ? settled.error : null,
    unavailable: sameAccount?.unavailable ?? [],
    refresh,
  };
};

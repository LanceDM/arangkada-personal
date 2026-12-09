/** One account's progress report: read once, rebuilt on refresh. Reads only. */
import { useCallback, useEffect, useState } from 'react';
import { buildProgressReport, type Audience, type ProgressReport } from '../domain/progressReport';
import { progressDeps } from './dependencies';

export interface ProgressReportState {
  report: ProgressReport | null;
  loading: boolean;
  error: string | null;
  unavailable: string[];
  refresh: () => void;
}

interface Settled {
  /** The request it answers: account, audience and refresh count. */
  key: string;
  report: ProgressReport | null;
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
        if (live) setSettled({ key, report: buildProgressReport({ ...records.input, audience }), unavailable: records.unavailable, error: null });
      })
      .catch(failure => {
        console.error('Could not read the progress report:', failure);
        if (live) setSettled({ key, report: null, unavailable: [], error: 'The records could not be read. Check the connection and try again.' });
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
    loading: !!key && settled?.key !== key,
    error: settled?.key === key ? settled.error : null,
    unavailable: sameAccount?.unavailable ?? [],
    refresh,
  };
};

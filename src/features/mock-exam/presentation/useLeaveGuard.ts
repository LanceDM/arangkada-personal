/**
 * Asks before a sitting is left by the browser's own controls: Back asks in the
 * page, and a reload or closing the tab gets the browser's own prompt.
 *
 * The app's router is a `BrowserRouter`, which has no navigation blocker, so
 * Back is caught by holding one extra history entry while the sitting runs:
 * Back spends it, and the entry is put back unless the player chose to leave.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export const useLeaveGuard = (active: boolean) => {
  const [asking, setAsking] = useState(false);
  const leaving = useRef(false);

  useEffect(() => {
    if (!active) return;
    leaving.current = false;
    // One guard entry, however often setup runs: Strict Mode replays it, and a
    // second entry would leave Leave one step short of where Back was headed.
    const holdGuard = () => {
      if (!(window.history.state as { examGuard?: boolean } | null)?.examGuard) {
        window.history.pushState({ examGuard: true }, '');
      }
    };
    holdGuard();

    const onPopState = () => {
      if (leaving.current) return;
      holdGuard();
      setAsking(true);
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      // Leaving was chosen: Back may cross into another document, which unloads this one.
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [active]);

  const stay = useCallback(() => setAsking(false), []);
  const leave = useCallback(() => {
    leaving.current = true;
    setAsking(false);
    // Past the guard entry and the page's own, to where Back was headed.
    window.history.go(-2);
  }, []);

  return { asking, stay, leave };
};

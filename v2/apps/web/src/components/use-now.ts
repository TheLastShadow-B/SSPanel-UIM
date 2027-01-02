import { useEffect, useState } from 'react';
import { serverClock } from '../api/server-clock.ts';

/** What time it is for the panel, looked up again every so many milliseconds, and when somebody comes back to the page. */
export function useNow(every: number): number {
  const [now, setNow] = useState(serverClock.now);
  useEffect(() => {
    const look = (): void => {
      setNow(serverClock.now());
    };
    const timer = setInterval(look, every);
    // the timers of a page that nobody sees go off late
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [every]);
  return now;
}

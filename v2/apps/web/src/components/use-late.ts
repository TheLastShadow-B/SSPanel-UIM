import { useEffect, useState } from 'react';

/** Whether something has been under way for longer than that. What is over sooner never shows, so nothing flickers. */
export function useLate(isUnderWay: boolean, after: number): boolean {
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    if (!isUnderWay) return;
    const timer = setTimeout(() => {
      setIsLate(true);
    }, after);
    return () => {
      clearTimeout(timer);
      setIsLate(false);
    };
  }, [isUnderWay, after]);
  return isUnderWay && isLate;
}

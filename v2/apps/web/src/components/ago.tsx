import { useState } from 'react';
import { useNow } from './use-now.ts';
import { useComponentWording, type ComponentWording } from './wording.ts';

/** How long ago something was, in the largest unit that is full: "20 seconds ago", "3 hours ago". */
export function agoText(milliseconds: number, { ago }: Pick<ComponentWording, 'ago'>): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return ago.seconds(seconds);
  if (seconds < 3600) return ago.minutes(Math.floor(seconds / 60));
  if (seconds < 86_400) return ago.hours(Math.floor(seconds / 3600));
  return ago.days(Math.floor(seconds / 86_400));
}

/**
 * A moment by how long ago it was. The full time comes when somebody presses it, so that a finger and the keyboard get
 * it too, and goes the same way. A pointer that rests on it sees it as well.
 */
export function Ago({
  since,
  full,
}: {
  /** In milliseconds since 1970, by the clock of this browser. */
  readonly since: number;
  /** The same in the zone of the panel: see `time.ts`. */
  readonly full: string;
}) {
  const wording = useComponentWording();
  const now = useNow(1000);
  const [isFull, setIsFull] = useState(false);
  return (
    <button
      type="button"
      title={full}
      className="inline-flex min-h-10 cursor-pointer items-center rounded-sm whitespace-nowrap tabular-nums hover:text-foreground pointer-coarse:min-h-11"
      onClick={() => {
        setIsFull(!isFull);
      }}
    >
      {isFull ? full : agoText(now - since, wording)}
    </button>
  );
}

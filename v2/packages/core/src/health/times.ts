/** Every length of time that the rules about faults go by, in seconds. */
export const times = {
  /** The watchers test everything once in this time. They begin together, when a minute of the panel begins. */
  round: 60,
  /** After so long without a word, somebody who should speak every minute has fallen silent, and what they said last is old. */
  silence: 180,
  /** When nobody at all checks in for so long, it is not for the nodes to explain. Each of them does so once a minute. */
  quiet: 90,
  /** Nodes whose last check-ins are no further apart than this have fallen silent together. */
  together: 120,
  /** Nobody gets through an entry any more that was not tested for so long, while others are. */
  forgotten: 600,
  /** An hour: in which a fault may begin three times, and which has to be quiet before it counts as over then. */
  hour: 3600,
  firstReminder: 30 * 60,
  nextReminder: 6 * 3600,
} as const;

/** So many connections in a row have to fail before it is a fault. */
export const failuresOfAFault = 3;
/** A fault that begins more often than this within an hour comes and goes. */
export const beginningsInAnHour = 3;

/** A moment that lies ahead is from before the clock was set back. It says nothing, except for what is a little early. */
export const isAhead = (at: number, now: number): boolean => at > now + 30;

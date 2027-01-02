/** The watchers test everything once in this time. They begin together, when such a stretch of the panel's time begins. */
const round = 30;
/** A connection that has brought no page after so long has failed. */
const attempt = 8;
/** The worker looks at everything once in this time. */
const look = 15;

/** Every length of time that the rules about faults go by, in seconds. */
export const times = {
  round,
  attempt,
  /** What fails is tried again so long after it failed first, or when the try before it has ended. */
  secondTry: 5,
  thirdTry: 15,
  /** After so long everything was tried again, and what came out is there. */
  turn: round + attempt,
  look,
  /**
   * So long after the first failure a fault waits for what may belong to it, and no longer: for the watchers that have
   * not come round yet, and for whatever else has begun to fail. So it is a round, and a little for the last results.
   */
  wait: round + 5,
  /** What works again has to do so for this long, between the first good result and the last one, before it is over. */
  steady: 60,
  /** From the death of a node to the message it takes at most so long. */
  promise: 90,
  /** After so long without a round the worker begins to count silence anew, because it could not hear anybody. */
  gap: 60,
  /** When nobody who falls silent would have been noticed for so long, somebody has to know that. */
  deaf: 300,
  /** Every node checks in once in this time. */
  checkIn: 60,
  /** After so long without a word, somebody who should speak every minute or more often has fallen silent, and what they said last is old. */
  silence: 180,
  /** When nobody at all checks in for so long, it is not for the nodes to explain. */
  quiet: 90,
  /** Nodes whose last check-ins are no further apart than this have fallen silent together. */
  together: 120,
  /** Nobody gets through an entry any more that was not tested for so long, while others are. */
  forgotten: 600,
  /**
   * When nothing about a node was left undecided for so long, what comes next is another trouble, and the waiting for it
   * begins anew. One that fails in every other round is undecided again after two rounds, and is seen a little later.
   */
  sameTrouble: 2 * round + look,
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

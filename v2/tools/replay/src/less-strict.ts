import type { Recording } from '@panel/recorder';

/**
 * Recordings that are not compared byte for byte. This is the only place where that can be said; everything that no
 * entry is about has to be the same in full. An entry that fits no recording is a fault, and a test looks for it.
 */
export interface LessStrict {
  /** The entry is about the recordings that have this word in their line `shows` … */
  readonly shows: string;
  /** … and in which the old panel answered with this status. */
  readonly answered: number;
  /** The new panel may answer with any status from the first to the last. Its headers and its body are not looked at. */
  readonly status: readonly [first: number, last: number];
  /** Whether the changed rows have to be the same. */
  readonly rows: boolean;
  readonly reason: string;
}

export const lessStrict: readonly LessStrict[] = [
  {
    shows: 'error-500',
    answered: 500,
    status: [500, 500],
    rows: false,
    reason:
      'The old panel failed and answered with a page of HTML for a person. Only that it failed has to be the same.',
  },
  {
    shows: 'method-unknown',
    answered: 405,
    status: [400, 499],
    rows: true,
    reason:
      'The HTTP server refuses a method that nobody knows before the panel sees the request, and no node sends one. It has to be refused, and nothing may change.',
  },
  {
    shows: 'key-with-markup',
    answered: 401,
    status: [200, 200],
    rows: true,
    reason:
      'The new panel counts a key as it was sent, and the old one without the markup in it. No node sends a key with markup in it.',
  },
  {
    shows: 'sub-token-cleaned',
    answered: 200,
    status: [200, 200],
    rows: true,
    reason:
      'The old panel takes markup out of a token before it looks for it, so a token with a tag behind it still opened the subscription. The new panel looks for the token as it was sent, finds none, and refuses it like any unknown one. The panel never made a token with markup in it. The tests of the subscription pin all of these answers.',
  },
  {
    shows: 'sub-log-agent-cleaned',
    answered: 200,
    status: [200, 200],
    rows: false,
    reason:
      'The old panel takes markup out of the name of a client program before it stores it. The new panel keeps the name and stores < as &lt; and > as &gt;, which is as harmless on every page and loses nothing. The tests of the subscription pin these answers and every row that they change.',
  },
];

/** The entry that is about this recording. Without one it is compared in full. */
export const lessStrictFor = (
  recording: Recording,
  entries: readonly LessStrict[] = lessStrict,
): LessStrict | undefined =>
  'answer' in recording
    ? entries.find(({ shows, answered }) => recording.shows.includes(shows) && recording.answer.status === answered)
    : undefined;

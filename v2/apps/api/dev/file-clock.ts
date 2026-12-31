import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { systemClock, type Clock } from '@panel/core';

/** A time or the file of a clock cannot be read. */
export class ClockError extends Error {
  override readonly name = 'ClockError';
}

/**
 * What the file of a clock says, in seconds: `1772328600` is a clock that stands still at that moment, `+3600.5` one that
 * runs, so far ahead of the real time. The reference panel's clock is written the same way.
 */
function readFile(file: string): { readonly runs: boolean; readonly milliseconds: number } {
  let text: string;
  try {
    text = readFileSync(file, 'utf8').trim();
  } catch {
    throw new ClockError(`the file of the clock cannot be read: ${file}`);
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) throw new ClockError(`the file of the clock does not hold a time: ${file}`);
  return { runs: /^[+-]/.test(text), milliseconds: Math.round(Number(text) * 1000) };
}

/** A clock that a file moves. The file is read at every look at the clock, so a change holds at once. */
export function fileClock(file: string, real: Clock = systemClock): Clock {
  return {
    now() {
      const { runs, milliseconds } = readFile(file);
      return new Date(runs ? real.now().getTime() + milliseconds : milliseconds);
    },
  };
}

export const clockRuns = (file: string): boolean => readFile(file).runs;

/** Reads an ISO time such as 2026-03-01T09:30:00+08:00. Without an offset it is a time in `zone`. */
export function readTime(text: string, zone: string): Date {
  const parts = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)?$/.exec(text);
  try {
    if (parts) {
      const at =
        parts[1] === undefined
          ? Temporal.PlainDateTime.from(text).toZonedDateTime(zone, { disambiguation: 'reject' }).toInstant()
          : Temporal.Instant.from(text);
      return new Date(at.epochMilliseconds);
    }
  } catch {
    // a day or an hour that does not exist
  }
  throw new ClockError(`not a time: "${text}"; write it like 2026-03-01T09:30:00+08:00`);
}

/** Puts the clock at a moment, where it stands still, or runs on from there. */
export function setClock(file: string, at: Date, { running = false, real = systemClock } = {}): void {
  const milliseconds = running ? at.getTime() - real.now().getTime() : at.getTime();
  const text = (milliseconds / 1000).toFixed(3);
  // in one step, so that nobody reads half a file
  writeFileSync(`${file}.new`, `${running && milliseconds >= 0 ? '+' : ''}${text}\n`);
  renameSync(`${file}.new`, file);
}

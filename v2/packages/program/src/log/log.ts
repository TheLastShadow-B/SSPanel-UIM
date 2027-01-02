import type { Clock } from '@panel/core';
import { pino, type DestinationStream, type Logger } from 'pino';

export type Log = Logger;

/**
 * One line of JSON for each event. Everything that is written is named where it is written: no request,
 * no header and no body is ever handed to the logger as a whole.
 */
export const createLog = (clock: Clock, level: string, destination?: DestinationStream): Log =>
  pino(
    { level, base: null, timestamp: () => `,"time":"${clock.now().toISOString()}"` },
    destination ?? pino.destination(1),
  );

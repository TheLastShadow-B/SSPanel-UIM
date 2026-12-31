import { createHash } from 'node:crypto';
import { FormatError, writeRecording } from './format.ts';
import type { Recording } from './recording.ts';

// recordings/checksums.txt has a line for each recording. The recorder writes it together with them, so a recording
// that somebody changes by hand, or that a merge mixes, no longer fits. coverage.txt has its checksum in itself.

/** The name of the file in the folder of the recordings. */
export const checksumsFile = 'checksums.txt';

const first =
  '# What the recorder wrote: the first 16 signs of a SHA-256, and the recording it belongs to. Never edit it by hand.';

export const checksumOfText = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** Of one recording, from its first line to its last, as it stands in its file. */
export const checksumOf = (recording: Recording): string => checksumOfText(writeRecording(recording));

/** The checksums by `<group>/<file>/<name>`. */
export type Checksums = ReadonlyMap<string, string>;

export const writeChecksums = (all: Checksums): string =>
  `${[first, ...[...all].map(([name, sum]) => `${sum} ${name}`)].join('\n')}\n`;

export function readChecksums(text: string): Checksums {
  const [head, ...lines] = text.split('\n');
  const all = new Map<string, string>();
  for (const [index, line] of lines.slice(0, -1).entries()) {
    const [, sum, name] = /^([0-9a-f]{16}) (\S+)$/.exec(line) ?? [];
    if (sum === undefined || name === undefined || all.has(name)) {
      throw new FormatError(`line ${index + 2}: it is no checksum and a name that is not there yet`);
    }
    all.set(name, sum);
  }
  if (head !== first || lines.at(-1) !== '') throw new FormatError('line 1: this is no list of checksums');
  return all;
}

import { zones, type Zone } from '@panel/dataset';
import { escape, isBodyLine, readBody, readValue, unescape, writeBody, writeValue } from './lines.ts';
import type { Answer, Change, Count, Doing, Header, Origin, Recording, RecordingFile, Request } from './recording.ts';

// The text form of recordings. v2/docs/recordings.md describes it. Two rules hold for every file:
// reading a file and writing it gives the same bytes, and nothing in it depends on when or where it was made.

const version = '1';

/** A moment as the clock on the wall of a zone shows it, with its distance from UTC. */
function wallClock(seconds: number, zone: Zone): string {
  const offset = zones[zone];
  const local = new Date((seconds + offset * 3600) * 1000).toISOString().slice(0, 19);
  return `${local}+${String(offset).padStart(2, '0')}:00`;
}

// --- writing -----------------------------------------------------------------

const headerLine = ({ name, value }: Header): string => {
  const escaped = escape(Buffer.from(value, 'latin1'));
  return /^[\x20-\x7e]*$/.test(value) ? `header ${name}: ${value}` : `header% ${name}: ${escaped}`;
};

/** A request on the lines that it has in a recording. */
export const writeRequest = ({ method, target, headers, body }: Request): readonly string[] => [
  `request ${method} ${target}`,
  ...headers.map(headerLine),
  ...writeBody(body),
];

const answerLines = ({ status, headers, body }: Answer): string[] => [
  `answer ${status}`,
  ...headers.map(headerLine),
  ...writeBody(body),
];

function changeLines({ table, key, before, after }: Change): string[] {
  const word = before === undefined ? 'added' : after === undefined ? 'removed' : 'changed';
  const which = Object.entries(key).map(([column, value]) => `${column}=${encodeURIComponent(value)}`);
  const lines = [`${word} ${table} ${which.join(' ')}`];
  for (const column of Object.keys(before ?? after ?? {})) {
    const [old, now] = [before?.[column], after?.[column]];
    if (old !== undefined) lines.push(`- ${column} ${writeValue(old)}`);
    if (now !== undefined) lines.push(`+ ${column} ${writeValue(now)}`);
  }
  return lines;
}

/** A setting whose row is not there. It is not the same as a value that is null. */
const noRow = 'is not there';
const writeSetting = (value: string | null): string => (value === null ? noRow : writeValue(value));

const countLines = (counts: readonly Count[]): string[] =>
  counts.length === 0
    ? ['counted nothing']
    : counts.map(({ of, value, count }) => `counted ${of} ${escape(Buffer.from(value))} = ${count}`);

function recordingLines(recording: Recording): string[] {
  const { name, about, shows, clock, zone, config, settings, after, waits, client, times, counts, changes } = recording;
  return [
    `=== ${name}`,
    `about ${about}`,
    ...(shows.length > 0 ? [`shows ${shows.join(' ')}`] : []),
    `clock ${clock} = ${wallClock(clock, zone)}`,
    `zone ${zone}`,
    ...Object.entries(config).map(([key, value]) => `config ${key} ${writeValue(value)}`),
    ...Object.entries(settings).map(([key, value]) => `setting ${key} ${writeSetting(value)}`),
    after === undefined ? 'start dataset' : `start after ${after}`,
    ...(waits === undefined ? [] : [`waits ${waits}`]),
    ...('request' in recording
      ? [
          `client ${client}`,
          ...(times === 1 ? [] : [`times ${times}`]),
          ...writeRequest(recording.request),
          ...answerLines(recording.answer),
        ]
      : [`job ${recording.job}`, `exit ${recording.exitCode}`]),
    ...(counts === undefined ? [] : countLines(counts)),
    ...(changes.length === 0 ? ['changes nothing'] : changes.flatMap(changeLines)),
  ];
}

/** One recording as it stands in its file, without a line break at the end. */
export const writeRecording = (recording: Recording): string => recordingLines(recording).join('\n');

export function writeFile({ origin, recordings }: RecordingFile): string {
  const lines = [
    `recordings ${version}`,
    `group ${origin.group}`,
    `commit ${origin.commit}`,
    `seed ${origin.seed}`,
    `size ${origin.size}`,
    `dataset ${origin.dataset}`,
    ...Object.entries(origin.versions).map(([name, value]) => `version ${name} = ${value}`),
  ];
  return `${[lines.join('\n'), ...recordings.map(writeRecording)].join('\n\n')}\n`;
}

// --- reading -----------------------------------------------------------------

/** A file is not a recording file as this program writes them. The message names the line. */
export class FormatError extends Error {
  override readonly name = 'FormatError';
}

class Lines {
  readonly #lines: readonly string[];
  #at = 0;

  constructor(text: string) {
    this.#lines = text.split('\n');
  }

  get place(): number {
    return this.#at + 1;
  }

  fail(what: string): never {
    throw new FormatError(`line ${this.place}: ${what}`);
  }

  peek(): string | undefined {
    return this.#lines[this.#at];
  }

  /** The rest of the next line if it begins with this word; the line is then done. */
  take(word: string): string | undefined {
    const line = this.peek();
    if (!line?.startsWith(`${word} `)) return undefined;
    this.#at++;
    return line.slice(word.length + 1);
  }

  need(word: string): string {
    return this.take(word) ?? this.fail(`"${word}" is missing`);
  }

  needNumber(word: string): number {
    const text = this.need(word);
    return /^\d{1,15}$/.test(text) ? Number(text) : this.fail(`"${word}" is not a number`);
  }

  /** All of the next lines that begin with this word, as name and value. */
  pairs<T>(word: string, value: (text: string) => T): Record<string, T> {
    const found: Record<string, T> = {};
    for (let rest = this.take(word); rest !== undefined; rest = this.take(word)) {
      const [, name = '', text = ''] = /^(.*?) ((?:=|%|is) .*)$/.exec(rest) ?? this.fail(`"${word}" has no value`);
      found[name] = value(text);
    }
    return found;
  }

  while(test: (line: string) => boolean): string[] {
    const found: string[] = [];
    for (let line = this.peek(); line !== undefined && test(line); line = this.peek()) {
      found.push(line);
      this.#at++;
    }
    return found;
  }
}

const isZone = (text: string): text is Zone => Object.hasOwn(zones, text);
const notNull = (value: string | null): string => {
  if (value === null) throw new FormatError('a setting is null');
  return value;
};

function readHeaders(lines: Lines): Header[] {
  return lines
    .while((line) => /^header%? /.test(line))
    .map((line) => {
      const [, mark, name = '', value = ''] = /^header(%?) ([^:\s]+): (.*)$/.exec(line) ?? lines.fail('no header');
      return { name, value: mark === '%' ? unescape(value).toString('latin1') : value };
    });
}

function readDoing(lines: Lines): Doing & Pick<Recording, 'client' | 'times'> {
  const job = lines.take('job');
  if (job !== undefined) return { client: '', times: 1, job, exitCode: lines.needNumber('exit') };
  const client = lines.need('client');
  const times = lines.peek()?.startsWith('times ') ? lines.needNumber('times') : 1;
  const [, method = '', target = ''] =
    /^(\S+) (\S+)$/.exec(lines.need('request')) ?? lines.fail('a request has a method and a target');
  const request = { method, target, headers: readHeaders(lines), body: readBody(lines.while(isBodyLine)) };
  const status = lines.needNumber('answer');
  const answer = { status, headers: readHeaders(lines), body: readBody(lines.while(isBodyLine)) };
  return { client, times, request, answer };
}

function readCounts(lines: Lines): readonly Count[] | undefined {
  const found = lines.while((line) => line.startsWith('counted '));
  if (found.length === 0) return undefined;
  if (found[0] === 'counted nothing') return [];
  return found.map((line) => {
    const [, of, value = '', count] = /^counted (address|key) (.*) = (\d+)$/.exec(line) ?? lines.fail('no count');
    return { of: of === 'key' ? 'key' : 'address', value: unescape(value).toString(), count: Number(count) };
  });
}

function readChanges(lines: Lines): Change[] {
  const changes: Change[] = [];
  if (lines.take('changes') !== undefined) return changes;
  for (;;) {
    const line = lines.peek() ?? '';
    const head = /^(added|removed|changed) (\w+) (\S.*)$/.exec(line);
    if (!head) return changes.length > 0 ? changes : lines.fail('it does not say what changed');
    const [, word = '', table = '', which = ''] = head;
    lines.need(word);
    const key = Object.fromEntries(
      which.split(' ').map((pair) => {
        const [column = '', value = ''] = pair.split('=');
        return [column, decodeURIComponent(value)];
      }),
    );
    const sides: Record<'-' | '+', Record<string, string | null>> = { '-': {}, '+': {} };
    for (const cell of lines.while((one) => /^[-+] \w/.test(one))) {
      const [, side, column = '', value = ''] = /^([-+]) (\w+) (.*)$/.exec(cell) ?? lines.fail('no column');
      sides[side === '-' ? '-' : '+'][column] = readValue(value);
    }
    changes.push({
      table,
      key,
      ...(word !== 'added' && { before: sides['-'] }),
      ...(word !== 'removed' && { after: sides['+'] }),
    });
  }
}

function readRecording(lines: Lines): Recording {
  const name = lines.need('===');
  const about = lines.need('about');
  const shows = lines.take('shows')?.split(' ') ?? [];
  const clock = Number(/^\d+/.exec(lines.need('clock'))?.[0] ?? lines.fail('the clock is not a number'));
  const zone = lines.need('zone');
  if (!isZone(zone)) return lines.fail(`the zone ${zone} is not one that is recorded`);
  const config = lines.pairs('config', (text) => notNull(readValue(text)));
  const settings = lines.pairs('setting', (text) => (text === noRow ? null : notNull(readValue(text))));
  const start = lines.need('start');
  if (start !== 'dataset' && !start.startsWith('after ')) return lines.fail('it does not say what it starts from');
  const waits = lines.peek()?.startsWith('waits ') ? lines.needNumber('waits') : undefined;
  const doing = readDoing(lines);
  const counts = readCounts(lines);
  return {
    name,
    about,
    shows,
    clock,
    zone,
    config,
    settings,
    ...(start !== 'dataset' && { after: start.slice('after '.length) }),
    ...(waits !== undefined && { waits }),
    ...doing,
    ...(counts !== undefined && { counts }),
    changes: readChanges(lines),
  };
}

/** Reads a file of recordings. A file that was written by hand, or changed so that it reads differently, is refused. */
export function readFile(text: string): RecordingFile {
  const lines = new Lines(text);
  if (lines.need('recordings') !== version) lines.fail('this is another version of the format');
  const origin: Origin = {
    group: lines.need('group'),
    commit: lines.need('commit'),
    seed: lines.needNumber('seed'),
    size: lines.need('size'),
    dataset: lines.need('dataset'),
    versions: lines.pairs('version', (value) => value.slice(2)),
  };
  const recordings: Recording[] = [];
  while (lines.while((line) => line === '').length > 0 && lines.peek() !== undefined) {
    try {
      recordings.push(readRecording(lines));
    } catch (error) {
      if (error instanceof FormatError) throw error;
      lines.fail(error instanceof Error ? error.message : String(error));
    }
  }
  if (lines.peek() !== undefined) lines.fail('nothing is expected here');
  const file = { origin, recordings };
  const again = writeFile(file);
  if (again !== text) {
    const place = again.split('\n').findIndex((line, index) => line !== text.split('\n')[index]);
    throw new FormatError(`line ${place + 1}: this is not how the recorder writes it`);
  }
  return file;
}

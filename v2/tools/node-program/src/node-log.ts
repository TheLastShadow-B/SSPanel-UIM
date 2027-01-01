import { readFileSync } from 'node:fs';
import { inFolder } from './environment.ts';
import { panelName } from './front.ts';
import { wasAway } from './outage.ts';

/** What XrayR writes when all is well. */
const ordinary = [
  /^Added \d+ new users$/,
  /^\d+ user deleted, \d+ user added$/,
  /^Traffic counted: /,
  /^Reporting \d+ user\(s\) traffic to panel; /,
  /^Report \d+ online users$/,
  /^Report \d+ illegal behaviors$/,
  /^Start [a-z ]+ periodic task$/,
  /^APIHost is plain HTTP; /,
  /^Start the panel\.\./,
  /^Xray Core Version: /,
];

/** Such as 2027/01/01 12:00:00, in the zone of the containers. */
const timeIn = (line: string): number => {
  const [, date = '', time = ''] = /(\d{4}\/\d\d\/\d\d) (\d\d:\d\d:\d\d)/.exec(line) ?? [];
  return Date.parse(`${date.replaceAll('/', '-')}T${time}Z`);
};

/**
 * Lines of XrayR's log about the panel that are not among those it always writes. It gives failures no level of their
 * own, so a line that nobody knows counts as one.
 */
export function failuresInLog(): readonly string[] {
  const lines = readFileSync(inFolder('nodes', 'log.txt'), 'utf8').split('\n');
  return lines.flatMap((line) => {
    const [, time, level, quoted, plain] =
      /^time="([^"]+)" level=(\w+) msg=(?:"((?:[^"\\]|\\.)*)"|(\S+))/.exec(line) ?? [];
    const isOfNetwork = line.includes('RESTY') || line.includes(panelName);
    if (time === undefined) return isOfNetwork && !wasAway(timeIn(line)) ? [line] : [];
    const message = quoted ?? plain ?? '';
    if (ordinary.some((pattern) => pattern.test(message)) && level !== 'error') return [];
    return wasAway(Date.parse(time)) ? [] : [message];
  });
}

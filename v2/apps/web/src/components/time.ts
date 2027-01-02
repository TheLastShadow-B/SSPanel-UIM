import type { ComponentWording } from './wording.ts';

type Words = Pick<ComponentWording, 'time'>;

/** A moment as the API writes it, such as "2026-03-01T09:29:40+08:00". It has the zone of the panel in it already. */
const written = /^((\d{4})-(\d\d)-(\d\d))T((\d\d:\d\d):\d\d)(?:\.\d+)?(Z|([+-])(\d\d):(\d\d))$/;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** That moment for people, in the zone of the panel: "2026-03-01 09:29:40". */
export function fullTime(text: string): string {
  const [, date, , , , time] = written.exec(text) ?? [];
  return date === undefined || time === undefined ? text : `${date} ${time}`;
}

/** Its day by how long ago that is, and its time without the seconds. */
function readMoment(text: string, now: number) {
  const found = written.exec(text);
  if (!found) return null;
  const [, , year, month, date, , time = '', , sign, hours, minutes] = found;
  // The time of now in the same zone. Where the clocks were changed since, it is an hour off at most.
  const ahead = (sign === '-' ? -1 : 1) * (Number(hours ?? 0) * hour + Number(minutes ?? 0) * minute);
  const dayOf = (moment: number): number => Math.floor((moment + ahead) / day);
  return {
    time,
    day: dayOf(Date.parse(text)),
    today: dayOf(now),
    date: { year: Number(year), month: Number(month), day: Number(date) },
    isThisYear: new Date(now + ahead).getUTCFullYear() === Number(year),
  };
}

/** When something was, in the zone of the panel and as briefly as it is clear: "09:29", "yesterday 21:05", or a date. */
export function whenText(text: string, now: number, { time: words }: Words): string {
  const moment = readMoment(text, now);
  if (!moment) return text;
  const { time, day, today, date, isThisYear } = moment;
  if (day === today) return time;
  const name =
    day === today - 1 ? words.yesterday : isThisYear ? words.date(date) : `${words.year(date)} ${words.date(date)}`;
  return `${name} ${time}`;
}

/** When something was that began at a time which stands before it: its day is named when it is another one than that. */
export function endText(from: string, to: string, now: number, words: Words): string {
  const [begin, end] = [readMoment(from, now), readMoment(to, now)];
  if (!end) return to;
  if (begin?.day === end.day) return end.time;
  return end.day === end.today ? `${words.time.today} ${end.time}` : whenText(to, now, words);
}

/** From when to when something was. */
export const spanText = (from: string, to: string, now: number, words: Words): string =>
  words.time.span(whenText(from, now, words), endText(from, to, now, words));

/** How long something took: in minutes up to two hours, then in hours and minutes, and from two days on in days. */
export function lengthText(milliseconds: number, { time: words }: Words): string {
  const minutes = Math.max(0, Math.floor(milliseconds / minute));
  if (minutes < 1) return words.underAMinute;
  if (minutes < 120) return words.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) return words.days(Math.floor(hours / 24));
  return minutes % 60 === 0 ? words.hours(hours) : `${words.hours(hours)} ${words.minutes(minutes % 60)}`;
}

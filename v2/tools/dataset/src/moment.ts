/** The moment the dataset is about, 2026-03-01 09:30:00 in Shanghai, in seconds. The clock of a recording starts here. */
export const moment = Date.UTC(2026, 2, 1, 1, 30, 0) / 1000;

/** The time zones that the panel is recorded in. Neither has a summer time, so each is a fixed number of hours. */
export const zones = { 'Asia/Shanghai': 8, UTC: 0 } as const;
export type Zone = keyof typeof zones;

/** What a DATETIME column says for a moment. The database keeps local time, without a zone. */
export const localTime = (seconds: number, zone: Zone = 'Asia/Shanghai'): string =>
  new Date((seconds + zones[zone] * 3600) * 1000).toISOString().slice(0, 19).replace('T', ' ');

export const localDate = (seconds: number, zone: Zone = 'Asia/Shanghai'): string =>
  localTime(seconds, zone).slice(0, 10);

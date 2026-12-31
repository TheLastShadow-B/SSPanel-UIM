import { makeDataset, moment } from '@panel/dataset';
import { DatasetError, type Dataset } from '@panel/db/tools';
import { committedSeed } from '@panel/recorder';

/** What a copy starts with: the made-up data that the recordings begin with too. */
export const copyDataset = (): Dataset => makeDataset(committedSeed(), 'small');

/** The moment that this data is about. Later, its plans have ended and its measurements are old. */
export const copyMoment = (): Date => new Date(moment * 1000);

/** The same data, with the panel's mails going to the mailbox and nowhere else, whatever the settings in it say. */
export function withMailbox({ tables }: Dataset, host: string, port: number): Dataset {
  const given = tables.find((one) => one.table === 'config');
  if (!given) throw new DatasetError('the dataset must hold the table config');
  const mail: Readonly<Record<string, string>> = {
    email_driver: 'smtp',
    smtp_host: host,
    smtp_port: String(port),
    smtp_username: '',
    smtp_password: '',
    smtp_name: 'Panel',
    smtp_sender: 'panel@example.com',
    smtp_ssl: '0',
    smtp_bbc: '',
  };
  const { columns } = given;
  const item = columns.indexOf('item');
  const others = given.rows.filter((row) => !Object.hasOwn(mail, row[item] ?? ''));
  const known = new Map(given.rows.map((row) => [row[item], row]));
  const own = Object.entries(mail).map(([name, value]) =>
    columns.map((column, i) => {
      if (column === 'item') return name;
      if (column === 'value') return value;
      // the number of a new row is one that no other has
      if (column === 'id') return known.get(name)?.[i] ?? String(9_000_000 + Object.keys(mail).indexOf(name));
      return known.get(name)?.[i] ?? (column === 'is_public' ? '0' : '');
    }),
  );
  return { tables: tables.map((one) => (one === given ? { ...given, rows: [...others, ...own] } : one)) };
}

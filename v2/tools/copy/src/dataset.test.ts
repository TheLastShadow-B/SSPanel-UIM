import { inSession, loadDataset } from '@panel/db/tools';
import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { copyDataset, withMailbox } from './dataset.ts';

const { options } = await testDatabase();

test('the database takes the data as it is, and its mails go to the mailbox', async () => {
  await loadDataset(options, withMailbox(copyDataset(), 'mailbox', 1025));
  const settings = await inSession(options, (session) =>
    session.rows("SELECT item, value FROM config WHERE item LIKE 'smtp%' OR item = 'email_driver'"),
  );
  expect(Object.fromEntries(settings.map(({ item, value }) => [item, value]))).toMatchObject({
    email_driver: 'smtp',
    smtp_host: 'mailbox',
    smtp_port: '1025',
    smtp_ssl: '0',
  });
});

test('settings of a dataset that would send mails elsewhere are replaced, and missing ones added', () => {
  const rows = [
    ['1', 'db_version', '1'],
    ['2', 'smtp_host', 'mail.example.com'],
    ['3', 'email_driver', 'mailgun'],
  ];
  const { tables } = withMailbox({ tables: [{ table: 'config', columns: ['id', 'item', 'value'], rows }] }, 'box', 25);
  const config = tables[0]?.rows ?? [];
  expect(config).toContainEqual(['1', 'db_version', '1']);
  expect(config).toContainEqual(['2', 'smtp_host', 'box']);
  expect(config).toContainEqual(['3', 'email_driver', 'smtp']);
  expect(config.filter((row) => row[1] === 'smtp_port')).toHaveLength(1);
  expect(new Set(config.map(([id]) => id)).size).toBe(config.length);
  expect(() => withMailbox({ tables: [] }, 'box', 25)).toThrow('must hold the table config');
});

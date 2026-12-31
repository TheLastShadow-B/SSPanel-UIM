import { inSession } from '@panel/db/tools';
import { expect, test } from 'vitest';
import { copyDatabase, copyMailbox } from '../src/index.ts';
import { sendMail } from './send-mail.ts';

test('a mail sent with the settings of the panel is caught and can be read', async () => {
  const mailbox = copyMailbox();
  const rows = await inSession(copyDatabase(), (session) =>
    session.rows("SELECT item, value FROM config WHERE class = 'email'"),
  );
  const settings = new Map(rows.map(({ item, value }) => [item, String(value)]));
  expect(settings.get('email_driver')).toBe('smtp');

  const link = 'https://panel.example.com/verify?code=1&from=mail';
  await mailbox.empty();
  await sendMail(settings.get('smtp_host') ?? '', Number(settings.get('smtp_port')), {
    from: settings.get('smtp_sender') ?? '',
    to: 'Customer2@example.com',
    subject: '验证您的邮箱',
    html: `<p>您好，请<a href="${link.replace('&', '&amp;')}">点击这里</a>。</p>`,
  });
  const mail = await mailbox.waitFor('customer2@example.com');
  expect(mail).toMatchObject({ from: 'panel@example.com', subject: '验证您的邮箱', links: [link] });
  expect(mail.html).toContain('点击这里');

  await mailbox.empty();
  expect(await mailbox.count()).toBe(0);
});

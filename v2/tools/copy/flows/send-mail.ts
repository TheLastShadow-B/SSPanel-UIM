import { once } from 'node:events';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';

export interface Outgoing {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly html: string;
}

const base64 = (text: string): string => Buffer.from(text).toString('base64');

/** Sends one mail over plain SMTP. Only for flows: the panel will have a sender of its own. */
export async function sendMail(host: string, port: number, { from, to, subject, html }: Outgoing): Promise<void> {
  const socket = connect(port, host).setEncoding('utf8');
  socket.setTimeout(5000, () => socket.destroy(new Error('no answer within 5 seconds')));
  try {
    await once(socket, 'connect');
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : String(error);
    throw new Error(`no mail server answers at ${host}:${port} (${code})`, { cause: error });
  }
  const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
  const answered = async (code: string): Promise<void> => {
    for (;;) {
      const next = await lines.next();
      if (next.done === true) throw new Error('the mail server ended the connection');
      if (!next.value.startsWith(code)) throw new Error(`the mail server answered: ${next.value}`);
      // "250-" announces another line
      if (next.value.charAt(3) !== '-') return;
    }
  };
  const body = [
    `From: <${from}>`,
    `To: <${to}>`,
    `Subject: =?UTF-8?B?${base64(subject)}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    ...(base64(html).match(/.{1,76}/g) ?? []),
    '.',
  ].join('\r\n');
  await answered('220');
  for (const [line, code] of [
    ['EHLO localhost', '250'],
    [`MAIL FROM:<${from}>`, '250'],
    [`RCPT TO:<${to}>`, '250'],
    ['DATA', '354'],
    [body, '250'],
    ['QUIT', '221'],
  ] as const) {
    socket.write(`${line}\r\n`);
    await answered(code);
  }
  socket.end();
}

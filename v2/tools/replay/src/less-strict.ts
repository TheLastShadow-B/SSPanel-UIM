import type { Answer, Change, Recording } from '@panel/recorder';

/** A recording of a request. The others are of a job. */
type Asked = Extract<Recording, { readonly answer: unknown }>;

interface About {
  /** The entry is about the recordings that have this word in their line `shows` … */
  readonly shows: string;
  /** … in which the old panel answered with this status, … */
  readonly answered: number;
  /** … and, where one is given, about the one with this name alone, such as `limits/token-6`. */
  readonly name?: string;
  readonly reason: string;
}

/** Only the kind of the answer matters. */
interface AnyOfAKind extends About {
  /** The new panel may answer with any status from the first to the last. Its headers and its body are not looked at. */
  readonly status: readonly [first: number, last: number];
  /** Whether the changed rows have to be the same. */
  readonly rows: boolean;
}

/** What the new panel has to do in the place of what the old one did. It is compared in full, like a recording. */
export interface Instead {
  readonly answer: Answer;
  readonly changes: readonly Change[];
}
interface SomethingElse extends About {
  readonly instead: (recording: Asked) => Instead;
}

/**
 * Recordings in which the new panel need not do byte for byte what the old one did. This is the only place where that
 * can be said; everything that no entry is about has to be the same in full. An entry that fits no recording is a
 * fault, and a test looks for it.
 */
export type LessStrict = AnyOfAKind | SomethingElse;

const header = (name: string, value: string): Answer['headers'][number] => ({ name, value });

/** What everybody hears who gets no subscription. */
const refusal: Answer = {
  status: 200,
  headers: [header('Content-Type', 'application/json')],
  body: Buffer.from(String.raw`{"ret":0,"msg":"\u8ba2\u9605\u94fe\u63a5\u65e0\u6548"}`),
};

/** The subscription of the customer who wants messages by messenger, as the customers beside them get theirs. */
const fileOfMessenger: Answer = {
  status: 200,
  headers: [
    header('Content-Disposition', `attachment; filename="SSPanel-UIM"; filename*=UTF-8''SSPanel-UIM`),
    header('Content-Type', 'application/yaml'),
    header('Profile-Update-Interval', '6'),
    header('Profile-Web-Page-Url', 'https://panel.example.com'),
    header('Subscription-Userinfo', 'upload=2147483648; download=8589934592; total=107374182400; expire=1782835199'),
  ],
  body: Buffer.from(`---
mode: rule
proxies:
- name: The only one
  type: trojan
  server: node-80201.example.com
  sni: www.example.com
  port: 443
  password: ca9a4700-0000-4000-8000-000000021102
  network: tcp
  udp: true
  skip-cert-verify: false
  ws-opts: ~
  grpc-opts: ~
proxy-groups:
- name: Example
  type: select
  proxies:
  - DIRECT
  - The only one
rules:
- MATCH,Example
...
`),
};
const mailOfMessenger: Change = {
  table: 'email_queue',
  key: { id: '1' },
  after: {
    id: '1',
    to_email: 'customer-21102@example.com',
    subject: 'SSPanel-UIM-新订阅通知',
    template: 'warn.tpl',
    array: [
      '{"user":{"id":21102,"user_name":"Customer 21102","email":"customer-21102@example.com","pass":"canary-pass-21102"',
      '"passwd":"canary-passwd-21102","uuid":"ca9a4700-0000-4000-8000-000000021102","u":2147483648,"d":8589934592',
      '"transfer_today":1073741824,"transfer_total":75161927680,"transfer_enable":107374182400,"port":31102',
      '"last_detect_ban_time":"1989-06-04 00:05:00","all_detect_number":0,"last_use_time":1772325000',
      '"last_check_in_time":0,"last_login_time":1772155800,"reg_date":"2025-06-15 12:00:00","money":10,"ref_by":0',
      '"method":"aes-128-gcm","reg_ip":"192.0.2.200","node_speedlimit":0,"node_iplimit":0,"is_admin":0,"im_type":1',
      '"im_value":"123","contact_method":2,"daily_mail_enable":0,"class":100,"class_expire":"2026-06-30 23:59:59"',
      '"theme":"cafe","remark":"wants messages","node_group":802,"is_banned":0,"banned_reason":"","is_shadow_banned":0',
      '"expire_notified":0,"traffic_notified":0,"auto_reset_day":0,"auto_reset_bandwidth":"0.00"',
      '"api_token":"canary-api-token-21102","is_dark_mode":0,"is_inactive":0,"locale":"zh-CN","stripe_customer_id":null',
      String.raw`"entry_group":0},"title":"SSPanel-UIM-\u65b0\u8ba2\u9605\u901a\u77e5"`,
      String.raw`"text":"\u4f60\u7684\u8d26\u53f7\u4e8e 2026-03-01 09:30:00 \u901a\u8fc7 192.0.2.10 \u5730\u5740\u8ba2\u9605\u4e86\u65b0\u7684\u8282\u70b9"}`,
    ].join(','),
    time: '1772328600',
  },
};
/** The row of the log, the first time and the second time. */
const rowOfMessenger = (id: '1' | '2'): Change => ({
  table: 'subscribe_log',
  key: { id },
  after: {
    id,
    user_id: '21102',
    type: 'clash',
    request_ip: '192.0.2.10',
    request_time: '1772328600',
    request_user_agent: 'App/1.0',
  },
});

/** What a node hears whose report was taken. */
const taken: Answer = {
  status: 200,
  headers: [header('Content-Type', 'application/json')],
  body: Buffer.from('{"ret":1,"msg":"ok"}'),
};
/** Node 7, to which the reports of traffic are sent, with a total of 536870912000 and nobody online. */
const node7 = (total: string, online?: string): Change => ({
  table: 'node',
  key: { id: '7' },
  before: { node_bandwidth: '536870912000', ...(online !== undefined && { online_user: '0' }) },
  after: { node_bandwidth: total, ...(online !== undefined && { online_user: online }) },
});
/** An ordinary customer of the dataset, who has these numbers after the report. */
const billed = (id: string, after: Readonly<Record<'u' | 'd' | 'today' | 'total', string>>): Change => ({
  table: 'user',
  key: { id },
  before: {
    u: '2147483648',
    d: '8589934592',
    transfer_today: '1073741824',
    transfer_total: '75161927680',
    last_use_time: '1772325000',
  },
  after: {
    u: after.u,
    d: after.d,
    transfer_today: after.today,
    transfer_total: after.total,
    last_use_time: '1772328600',
  },
});

/** Recordings of a report of traffic which the old panel gave up, and which the new one takes with these changes. */
const takenTraffic = (reason: string, recordings: Readonly<Record<string, readonly Change[]>>): readonly LessStrict[] =>
  Object.entries(recordings).map(([name, changes]) => ({
    shows: 'error-500',
    answered: 500,
    name: `traffic/${name}`,
    instead: () => ({ answer: taken, changes }),
    reason,
  }));

const reportsOfTraffic: readonly LessStrict[] = [
  ...takenTraffic(
    'The report names a customer who is not there. The old panel gave up at that customer, and forgot the node and everybody behind them. In the new panel nobody is billed for this entry, everybody else is, and the node counts all of it. Decided by the operator, 1 January 2027.',
    {
      // 10 and 20 bytes
      'customer-text-word': [node7('536870912030')],
      'customer-fraction': [node7('536870912030')],
      'customer-negative': [node7('536870912030')],
      'customer-list': [node7('536870912030')],
      'customer-list-of-two': [node7('536870912030')],
      'customer-map': [node7('536870912030')],
      'customer-missing': [node7('536870912030')],
      // 5 and 5 bytes, and no day in the log for somebody who is not there
      'log-unknown-customer': [node7('536870912010')],
      // 1000 and 2000 bytes for customer 2, 1 and 1 for nobody, 1 and 1 for customer 3
      'unknown-in-the-middle': [
        node7('536870915004', '2'),
        billed('2', { u: '2147484648', d: '8589936592', today: '1073744824', total: '75161930680' }),
        billed('3', { u: '2147483649', d: '8589934593', today: '1073741826', total: '75161927682' }),
      ],
    },
  ),
  ...takenTraffic(
    'The bytes of the entry cannot be read, so neither the customer nor the node can be charged for them. The old panel failed, and the node sent the same again. The new panel takes the report without this entry. Decided by the operator, 1 January 2027.',
    {
      'upload-text-word': [],
      'upload-text-empty': [],
      'upload-list': [],
      'upload-map': [],
      'download-text-word': [],
      'download-text-empty': [],
    },
  ),
  ...takenTraffic(
    'The numbers of the customer cannot take the bytes of the entry, and the total of the node cannot either, so both stay as they are. The old panel failed, and the node sent the same again. The new panel takes the report without this entry. Decided by the operator, 1 January 2027.',
    { 'upload-negative-too-much': [], 'upload-huge': [] },
  ),
  ...takenTraffic(
    'The day of this customer in the log of the hours is no list of hours. The old panel billed the customer and then failed, so each repetition billed them again, and the node was forgotten. In the new panel the log never costs a booking: the customer and the node are charged, and the day stays as it is. Decided by the operator, 1 January 2027.',
    {
      // 5 and 6 bytes
      'log-customer-65': [
        node7('536870912011'),
        billed('65', { u: '2147483653', d: '8589934598', today: '1073741835', total: '75161927691' }),
      ],
    },
  ),
];

/** The first entry that fits a recording counts. */
export const lessStrict: readonly LessStrict[] = [
  ...reportsOfTraffic,
  {
    shows: 'sub-notify',
    answered: 500,
    instead: ({ after }) => ({
      answer: fileOfMessenger,
      changes: after === undefined ? [mailOfMessenger, rowOfMessenger('1')] : [rowOfMessenger('2')],
    }),
    reason:
      'The old panel had no messenger set up here, so its notice failed, and the customer got no subscription either. In the new panel a notice costs nobody the subscription: this customer gets the file, and a mail instead of the message. The address is known from then on, so the second request brings no mail.',
  },
  {
    shows: 'error-500',
    answered: 500,
    status: [500, 500],
    rows: false,
    reason:
      'The old panel failed and answered with a page of HTML for a person. Only that it failed has to be the same.',
  },
  {
    shows: 'method-unknown',
    answered: 405,
    status: [400, 499],
    rows: true,
    reason:
      'The HTTP server refuses a method that nobody knows before the panel sees the request, and no node sends one. It has to be refused, and nothing may change.',
  },
  {
    shows: 'key-with-markup',
    answered: 401,
    status: [200, 200],
    rows: true,
    reason:
      'The new panel counts a key as it was sent, and the old one without the markup in it. No node sends a key with markup in it.',
  },
  {
    shows: 'sub-token-cleaned',
    answered: 200,
    instead: () => ({ answer: refusal, changes: [] }),
    reason:
      'The old panel takes markup out of a token before it looks for it, so a token with a tag behind it still opened the subscription. The new panel looks for the token as it was sent, finds none, and refuses it like any unknown one. The panel never made a token with markup in it.',
  },
  {
    shows: 'sub-limit-token',
    answered: 200,
    name: 'limits/token-6',
    instead: () => ({ answer: refusal, changes: [] }),
    reason:
      'The limit of a token counts for its customer in the new panel, in whatever letters the token was sent. The requests before this one have used it up, so the token in capitals is refused too. In the old panel it had a count of its own.',
  },
  {
    shows: 'sub-log-agent-cleaned',
    answered: 200,
    // the same file and the same row, in which only the name is another one
    instead: ({ request, answer, changes }) => {
      const sent = request.headers.find(({ name }) => name === 'User-Agent')?.value ?? '';
      const name = sent.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      return {
        answer,
        changes: changes.map((change) => ({ ...change, after: { ...change.after, request_user_agent: name } })),
      };
    },
    reason:
      'The old panel takes markup out of the name of a client program before it stores it. The new panel keeps the name and stores < as &lt; and > as &gt;, which is as harmless on every page and loses nothing.',
  },
];

/** The entry that is about this recording. Without one it is compared in full. */
export const lessStrictFor = (
  recording: Recording,
  entries: readonly LessStrict[] = lessStrict,
): LessStrict | undefined =>
  'answer' in recording
    ? entries.find(
        ({ shows, answered, name = recording.name }) =>
          recording.shows.includes(shows) && recording.answer.status === answered && recording.name === name,
      )
    : undefined;

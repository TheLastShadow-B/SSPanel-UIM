import { readSettings, type Settings } from '@panel/db';
import { phpStrtotime } from '@panel/legacy';
import { HungUp, LineIsFull, refuseHungUp, turns } from '../../load/turns.ts';
import type { RawCall, RawHandler, RawMount, RawReply } from '../../routing/raw.ts';
import { nobody } from '../node-api/answer.ts';
import { page } from '../node-api/pages.ts';
import { accessSettings, customerFor, utf8, type Customer } from './customer.ts';
import { entrySettings, withEntries } from './entry-groups.ts';
import type { Format } from './format.ts';
import { logSettings, logSubscription } from './log.ts';
import { nodesOf } from './nodes.ts';
import { profileOf } from './profile.ts';

const settingNames = [...accessSettings, ...entrySettings, ...logSettings] as const;
type SubscriptionSettings = Settings<(typeof settingNames)[number]>;

const refused: RawReply = {
  status: 200,
  headers: [['Content-Type', 'application/json']],
  body: String.raw`{"ret":0,"msg":"\u8ba2\u9605\u94fe\u63a5\u65e0\u6548"}`,
};

/** How many can wait for their file. With 500 nodes the last of them waits for some 10 seconds, which is long enough. */
const longestLine = 300;
/** Apps show the number, and nobody reads the text. */
const busy: RawReply = { status: 503, headers: [['Retry-After', '5']], body: '' };

/** rawurldecode(): a % without two digits behind it stays as it is. Bytes, because they need not be text. */
const decode = (bytes: Buffer): Buffer =>
  Buffer.from(
    bytes
      .toString('latin1')
      .replaceAll(/%([0-9A-Fa-f]{2})/g, (_, digits: string) => String.fromCharCode(Number.parseInt(digits, 16))),
    'latin1',
  );

/**
 * What is asked for, or undefined when the address is none of these. The old panel decodes an address before it looks
 * for the parts, and each part once more.
 */
function askedFor({ url }: Request): { readonly token: Buffer; readonly format: string | undefined } | undefined {
  const path = decode(Buffer.from(new URL(url).pathname)).toString('latin1');
  const [, token, format] = /^\/sub\/([^/]+)\/([^/]+)$/.exec(path) ?? [];
  if (token === undefined || format === undefined) return undefined;
  return { token: decode(Buffer.from(token, 'latin1')), format: utf8(decode(Buffer.from(format, 'latin1'))) };
}

/** rawurlencode(). */
const encode = (text: string): string =>
  encodeURIComponent(text).replaceAll(/[!'()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);

/** The apps show the traffic and the end of the plan, call the profile by the panel's name and ask again in 6 hours. */
function headersOf(
  { services: { config } }: RawCall,
  { u, d, transfer_enable: total, class_expire: end }: Customer,
  format: Format,
  name: string,
): RawReply['headers'] {
  const expire = phpStrtotime(end, config.timeZone);
  // HTTP takes one character for each byte
  const bytes = Buffer.from(name).toString('latin1');
  return [
    ['Subscription-Userinfo', `upload=${u}; download=${d}; total=${total}; expire=${expire === false ? '' : expire}`],
    ['Content-Disposition', `attachment; filename="${bytes}"; filename*=UTF-8''${encode(name)}`],
    ['Profile-Update-Interval', '6'],
    ['Profile-Web-Page-Url', config.baseUrl],
    ['Content-Type', format.contentType],
  ];
}

/** The addresses that customers put into their apps: /sub/<token>/<format>. */
export function subscriptionMount(formats: readonly Format[]): RawMount {
  // one reads its nodes from the database while the other one is written, and nodes and pages go before both
  const takeTurn = turns(2, { mostWaiting: longestLine, rounds: 20 });

  async function fileFor(
    call: RawCall,
    format: Format,
    customer: Customer,
    settings: SubscriptionSettings,
  ): Promise<RawReply['body']> {
    const { request, services, db } = call;
    const nodes = withEntries(await nodesOf(db, customer), customer, settings);
    const subscription = { customer, nodes, link: `${services.config.subUrl}/sub/${customer.token}` };
    refuseHungUp(request.signal);
    if (format.profile === undefined) return format.write(subscription);
    const profile = await profileOf(db, format.profile);
    refuseHungUp(request.signal);
    return format.write(subscription, profile);
  }

  const answer: RawHandler = async (call) => {
    const { request, db } = call;
    const asked = askedFor(request);
    const isRead = request.method === 'GET' || request.method === 'HEAD';
    const format = formats.find((one) => one.name === asked?.format);
    // before anything is asked or counted. It fills up with right tokens alone, so nobody else can keep customers out
    if (isRead && format && takeTurn.isFull()) return busy;

    const settings = await readSettings(db, settingNames);
    const name = settings.text('app_name', 'SSPanel-UIM');
    if (!asked) return page(404, name);
    if (!isRead) return page(405, name);

    refuseHungUp(request.signal);
    const customer = format && (await customerFor(call, asked.token, settings));
    if (!format || !customer) return refused;

    const body = await takeTurn(() => fileFor(call, format, customer, settings), request.signal);
    // what is written down is who got a subscription
    refuseHungUp(request.signal);
    await logSubscription(call, customer, format.name, settings);
    return { status: 200, headers: headersOf(call, customer, format, name), body };
  };
  const answerUnlessGone: RawHandler = async (call) => {
    try {
      return await answer(call);
    } catch (error) {
      if (error instanceof HungUp) return nobody;
      if (error instanceof LineIsFull) return busy;
      throw error;
    }
  };

  return {
    prefix: '/sub',
    guardedBy: 'the token, the name of the host and limits: customerFor() in features/subscription/customer.ts',
    bodyLimit: 0,
    routes: [{ method: 'get', path: '/{token}/{format}', handle: answerUnlessGone }],
    otherwise: answerUnlessGone,
    failure: () => page(500),
  };
}

import { readSettings } from '@panel/db';
import { phpStrtotime } from '@panel/legacy';
import type { RawCall, RawHandler, RawMount, RawReply } from '../../routing/raw.ts';
import { page } from '../node-api/pages.ts';
import { accessSettings, customerFor, utf8, type Customer } from './customer.ts';
import { entrySettings, withEntries } from './entry-groups.ts';
import type { Format } from './format.ts';
import { logSettings, logSubscription } from './log.ts';
import { nodesOf } from './nodes.ts';
import { profileOf } from './profile.ts';
import { turns } from '../../load/turns.ts';

const settingNames = [...accessSettings, ...entrySettings, ...logSettings] as const;

const refused: RawReply = {
  status: 200,
  headers: [['Content-Type', 'application/json']],
  body: String.raw`{"ret":0,"msg":"\u8ba2\u9605\u94fe\u63a5\u65e0\u6548"}`,
};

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
  // one reads its nodes from the database while the other one is written
  const takeTurn = turns(2);
  const answer: RawHandler = async (call) => {
    const { request, services, db } = call;
    const asked = askedFor(request);
    const settings = await readSettings(db, settingNames);
    const name = settings.text('app_name', 'SSPanel-UIM');
    if (!asked) return page(404, name);
    if (request.method !== 'GET' && request.method !== 'HEAD') return page(405, name);

    const format = formats.find((one) => one.name === asked.format);
    const customer = format && (await customerFor(call, asked.token, settings));
    if (!format || !customer) return refused;

    const body = await takeTurn(async () => {
      const subscription = {
        customer,
        nodes: withEntries(await nodesOf(db, customer), customer, settings),
        link: `${services.config.subUrl}/sub/${customer.token}`,
      };
      return format.profile === undefined
        ? format.write(subscription)
        : format.write(subscription, await profileOf(db, format.profile));
    });
    await logSubscription(call, customer, format.name, settings);
    return { status: 200, headers: headersOf(call, customer, format, name), body };
  };

  return {
    prefix: '/sub',
    guardedBy: 'the token, the name of the host and limits: customerFor() in features/subscription/customer.ts',
    bodyLimit: 0,
    routes: [{ method: 'get', path: '/{token}/{format}', handle: answer }],
    otherwise: answer,
    failure: () => page(500),
  };
}

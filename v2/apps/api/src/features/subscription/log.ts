import type { Settings, Unit } from '@panel/db';
import { phpDateTime, phpFloat, phpTime, toPhpJson, type PhpValue } from '@panel/legacy';
import { secretsOf } from '../../config/config.ts';
import { describeFailure, valuesOf } from '../../log/failure.ts';
import type { RawCall } from '../../routing/raw.ts';
import { utf8, type Customer } from './customer.ts';

export const logSettings = ['subscribe_log', 'notify_new_subscribe', 'app_name'] as const;
type LogSettings = Settings<(typeof logSettings)[number]>;

/** So many characters the column holds. */
const longestProgram = 1024;

/**
 * The name of the client program, as it is stored. It is a text of a stranger that both panels show to people, and one
 * of them does so without a care, so nothing in it may be markup. A name that is too long is refused, not cut.
 */
export function programOf(request: Request): string {
  // HTTP gives each byte as one character
  const name = utf8(Buffer.from(request.headers.get('user-agent') ?? '', 'latin1'));
  if (name === undefined) throw new TypeError('the name of the client program is not UTF-8');
  const harmless = name.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  if (Array.from(harmless).length > longestProgram) throw new RangeError('the name of the client program is too long');
  return harmless;
}

/** What the template of a mail gets to know of its reader, in the order of the table. */
const reader = [
  'id',
  'user_name',
  'email',
  'pass',
  'passwd',
  'uuid',
  'u',
  'd',
  'transfer_today',
  'transfer_total',
  'transfer_enable',
  'port',
  'last_detect_ban_time',
  'all_detect_number',
  'last_use_time',
  'last_check_in_time',
  'last_login_time',
  'reg_date',
  'money',
  'ref_by',
  'method',
  'reg_ip',
  'node_speedlimit',
  'node_iplimit',
  'is_admin',
  'im_type',
  'im_value',
  'contact_method',
  'daily_mail_enable',
  'class',
  'class_expire',
  'theme',
  'remark',
  'node_group',
  'is_banned',
  'banned_reason',
  'is_shadow_banned',
  'expire_notified',
  'traffic_notified',
  'auto_reset_day',
  'auto_reset_bandwidth',
  'api_token',
  'is_dark_mode',
  'is_inactive',
  'locale',
  'stripe_customer_id',
  'entry_group',
] as const;
/** The database gives them as text, and the mail has them as numbers. */
const wide: ReadonlySet<string> = new Set([
  'id',
  'u',
  'd',
  'transfer_today',
  'transfer_total',
  'transfer_enable',
  'ref_by',
]);

/** The largest whole number of PHP. */
const phpIntMax = 2n ** 63n - 1n;

function told(column: string, value: string | number | null): PhpValue {
  if (typeof value !== 'string') return value;
  // only printed, never calculated with: the old panel writes it as a number, and the template expects one
  if (column === 'money') return phpFloat(Number(value));
  if (!wide.has(column)) return value;
  const number = BigInt(value);
  if (number <= phpIntMax) return number;
  // PHP gets such a number as text, and the old panel makes a number only of this column, which cuts it
  return column === 'ref_by' ? phpIntMax : value;
}

/**
 * Whether the customer has never used this address. As in the old panel, one that is part of an earlier one counts as
 * used: 192.0.2.1 after 192.0.2.10.
 */
async function isNew(db: Unit, customer: Customer, address: string): Promise<boolean> {
  const earlier = await db
    .selectFrom('subscribe_log')
    .select('id')
    .where('user_id', '=', String(customer.id))
    .where('request_ip', 'like', `%${address}%`)
    .limit(1)
    .executeTakeFirst();
  return earlier === undefined;
}

/** Tells a customer about an address that is new. The task that sends mail finds it in `email_queue`. */
async function tell(
  { address, db, log, services: { config } }: RawCall,
  customer: Customer,
  settings: LogSettings,
  now: Date,
): Promise<void> {
  const row = await db
    .selectFrom('user')
    .select(reader)
    .where('id', '=', String(customer.id))
    .executeTakeFirstOrThrow();
  if (row.contact_method !== 1 && row.im_type !== 0) {
    // the task that builds the messengers takes this away
    const wish = 'a customer wants notices by messenger, and there is none yet';
    if (row.email === '') {
      log.warn(`${wish}, nor an address for mail: this one is lost`);
      return;
    }
    log.warn(`${wish}: this one goes out by mail`);
  }
  const title = `${settings.text('app_name', 'SSPanel-UIM')}-新订阅通知`;
  const text = `你的账号于 ${phpDateTime(now, config.timeZone)} 通过 ${address} 地址订阅了新的节点`;
  const user = Object.fromEntries(reader.map((column) => [column, told(column, row[column])]));
  const array = toPhpJson({ user, title, text });
  const mail = { to_email: row.email, subject: title, template: 'warn.tpl', array, time: phpTime(now) };
  await db.insertInto('email_queue').values(mail).execute();
}

/** Does a part of the notice. Whatever goes wrong with it is a line in the log, and costs nobody the subscription. */
async function attempt<T>(
  { address, log, request, services: { config } }: RawCall,
  { token, passwd, uuid }: Customer,
  work: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    const secrets = [...secretsOf(config), ...valuesOf(request, undefined, null), address, token, passwd, uuid];
    log.error({ error: describeFailure(error, secrets) }, 'the notice about a new address failed');
    return undefined;
  }
}

/**
 * Writes down who fetched a subscription with what, and tells the customer about a new address. Without the row nobody
 * gets the subscription. The notice comes after it, so that a customer hears of an address once, whatever happens.
 */
export async function logSubscription(
  call: RawCall,
  customer: Customer,
  format: string,
  settings: LogSettings,
): Promise<void> {
  if (!settings.yesOrNo('subscribe_log', false)) return;
  const { request, address, db, services } = call;
  const now = services.clock.now();
  const row = {
    user_id: String(customer.id),
    type: format,
    request_ip: address,
    request_time: phpTime(now),
    request_user_agent: programOf(request),
  };
  const isFirst =
    settings.yesOrNo('notify_new_subscribe', false) &&
    (await attempt(call, customer, () => isNew(db, customer, address))) === true;
  await db.insertInto('subscribe_log').values(row).execute();
  if (isFirst) await attempt(call, customer, () => tell(call, customer, settings, now));
}

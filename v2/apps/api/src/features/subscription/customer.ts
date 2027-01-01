import type { Settings, Unit } from '@panel/db';
import { z } from 'zod';
import { canonicalAddress, networkOf } from '../../access/address.ts';
import { withinLimits } from '../../access/limits.ts';
import { refuseHungUp } from '../../load/turns.ts';
import type { RawCall } from '../../routing/raw.ts';

/** A whole number of 64 bits, which the database gives as text. */
const int64 = z
  .string()
  .regex(/^[0-9]{1,20}$/)
  .transform((digits) => BigInt(digits));
const whole = z.int().min(0);

const row = z.object({
  id: int64,
  u: int64,
  d: int64,
  transfer_enable: int64,
  class: whole,
  class_expire: z.string(),
  node_group: whole,
  entry_group: whole,
  is_admin: whole,
  is_banned: whole,
  port: whole,
  passwd: z.string(),
  uuid: z.string(),
  method: z.string(),
  /** As it is stored, which can be in other letters than it was asked for. */
  token: z.string(),
});
/** Whose subscription it is. */
export type Customer = z.infer<typeof row>;

/**
 * Whoever has this token, a banned one too. The database decides which token is the same: it does not tell capitals
 * from small letters, nor é from e, and looks at no sign that takes no room.
 */
async function ownerOf(db: Unit, token: string): Promise<Customer | undefined> {
  const found = await db
    .selectFrom('link')
    .innerJoin('user', 'user.id', 'link.userid')
    .select([
      'user.id',
      'user.u',
      'user.d',
      'user.transfer_enable',
      'user.class',
      'user.class_expire',
      'user.node_group',
      'user.entry_group',
      'user.is_admin',
      'user.is_banned',
      'user.port',
      'user.passwd',
      'user.uuid',
      'user.method',
      'link.token',
    ])
    .where('link.token', '=', token)
    .limit(1)
    .executeTakeFirst();
  return found && row.parse(found);
}

/** The name that apps have to call the panel by, with its port if it has one. The case of the letters counts. */
const isHost = (request: Request, subUrl: string): boolean =>
  request.headers.get('host') === subUrl.slice(subUrl.indexOf('://') + 3);

/** The bytes as text, or undefined when they are none. */
export function utf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** The settings that decide who gets a subscription. */
export const accessSettings = [
  'subscribe_enabled',
  'enable_rate_limit',
  'rate_limit_sub_ip',
  'rate_limit_sub',
] as const;

/**
 * Decides who gets a subscription. There is one answer for everybody else, so a banned customer, a token that nobody
 * has and one that was asked for too often cannot be told apart.
 *
 * The order is that of the old panel, because it decides what is counted: nothing while subscriptions are switched
 * off or for the wrong name of the host, and no token when the limit of the address refuses. An address of IPv6 counts
 * as its network, in which one sender has as many as they like. A token counts as it is stored, however it was written
 * in the request, and as it was sent when nobody has it. Without Redis nothing can be counted, and the request fails.
 */
export async function customerFor(
  { request, address, services, db }: RawCall,
  token: Uint8Array,
  settings: Settings<(typeof accessSettings)[number]>,
): Promise<Customer | undefined> {
  if (!settings.yesOrNo('subscribe_enabled', true) || !isHost(request, services.config.subUrl)) return undefined;
  // both are read before anything is counted: a limit of 0 is a mistake of the operator, and fails as in the old panel
  const limits = settings.yesOrNo('enable_rate_limit', true) && {
    address: settings.number('rate_limit_sub_ip', 10, { min: 1 }),
    token: settings.number('rate_limit_sub', 10, { min: 1 }),
  };
  const isWithin = (name: string, who: string, most: number): Promise<boolean> =>
    withinLimits(services, [{ name, who, most }]);

  const sender = networkOf(canonicalAddress(address));
  if (limits && !(await isWithin('subscription-address', sender, limits.address))) return undefined;
  refuseHungUp(request.signal);
  const text = utf8(token);
  const owner = text === undefined ? undefined : await ownerOf(db, text);
  refuseHungUp(request.signal);
  const counted = owner?.token ?? text ?? Buffer.from(token).toString('latin1');
  if (limits && !(await isWithin('subscription-token', counted, limits.token))) return undefined;
  return owner?.is_banned === 0 ? owner : undefined;
}

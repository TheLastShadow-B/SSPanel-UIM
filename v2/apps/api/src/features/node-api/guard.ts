import { createHash, timingSafeEqual } from 'node:crypto';
import { readSettings, SettingError, type Unit } from '@panel/db';
import { phpArray, type PhpQuery } from '@panel/legacy';
import { withinLimits } from '../../access/limits.ts';
import type { Config } from '../../config/config.ts';
import type { RawCall, RawReply } from '../../routing/raw.ts';
import { refused } from './answer.ts';
import { page } from './pages.ts';

const digest = (text: string): Buffer => createHash('sha256').update(text).digest();

/** Takes as long for a key that is nearly right as for any other. */
const isKey = (given: string, own: string | undefined): boolean =>
  own !== undefined && timingSafeEqual(digest(given), digest(own));

/** The name that nodes have to call the panel by, with its port if it has one. The case of the letters counts. */
const isHost = (request: Request, { nodeApi }: Config): boolean =>
  request.headers.get('host') === nodeApi.url.slice(nodeApi.url.indexOf('://') + 3);

/** The machine itself, in every way of writing it that the old panel knows. */
const itself = new Set(['127.0.0.1', '::1', '0:0:0:0:0:0:0:1']);

/** Whether a node has this address. A node that is hidden counts too. */
async function isNode(db: Unit, address: string): Promise<boolean> {
  const node = await db
    .selectFrom('node')
    .select('id')
    .where((node) => node.or([node('ipv4', '=', address), node('ipv6', '=', address)]))
    .limit(1)
    .executeTakeFirst();
  return node !== undefined;
}

/**
 * Decides who may use the interface for nodes, and gives the answer for everybody else. Nobody learns what was wrong.
 *
 * The order is that of the old panel, because it decides what is counted: a request without a key is not, one with a
 * wrong key counts for its address and for that wrong key, and one that the limit of its address refuses counts for
 * no key. Without Redis nothing can be counted, and the request fails.
 */
export async function refusal(
  { request, address, services, db, log }: RawCall,
  query: PhpQuery,
): Promise<RawReply | undefined> {
  const no = refused('Invalid request.', 401);
  const key = query.get('key');
  if (key === undefined) return no;

  const settings = await readSettings(
    db,
    ['enable_rate_limit', 'rate_limit_webapi_ip', 'rate_limit_webapi', 'check_node_ip'],
    {
      onMisfit: ({ setting }) => {
        log.warn({ setting }, 'the value of this setting does not fit, so its default counts');
      },
    },
  );
  /** What is no number must not stop every node. A number below 1 does, as in the old panel. */
  const most = (name: 'rate_limit_webapi_ip' | 'rate_limit_webapi', usual: number): number => {
    const value = settings.number(name, usual);
    if (value < 1) throw new SettingError(name, 'must be a whole number from 1 on');
    return value;
  };
  if (settings.yesOrNo('enable_rate_limit', true)) {
    const ofAddress = { name: 'node-api-address', who: address, most: most('rate_limit_webapi_ip', 120) };
    const mostOfKey = most('rate_limit_webapi', 1200);
    const ofKey = key === phpArray ? [] : [{ name: 'node-api-key', who: key, most: mostOfKey }];
    if (!(await withinLimits(services, [ofAddress, ...ofKey]))) return no;
    // the old panel fails when it is to count a list
    if (key === phpArray) return page(500);
  }

  const { nodeApi } = services.config;
  if (!nodeApi.enabled || key === phpArray || !isKey(key, nodeApi.key) || !isHost(request, services.config)) return no;
  if (settings.yesOrNo('check_node_ip', true) && !itself.has(address) && !(await isNode(db, address))) {
    return refused('Invalid request IP.', 401);
  }
  return undefined;
}

import { request } from 'node:http';
import { parse } from 'yaml';
import { z } from 'zod';
import { tokenOf } from './customers.ts';
import { environment } from './environment.ts';
import { panelName } from './front.ts';

const text = z.union([z.string(), z.number()]).transform(String);
const entry = z.looseObject({
  name: z.string(),
  type: z.enum(['ss', 'vmess', 'vless', 'trojan', 'hysteria2', 'tuic']),
  server: z.string(),
  port: z.coerce.number(),
  cipher: z.string().optional(),
  password: text.optional(),
  uuid: z.string().optional(),
  flow: z.string().optional(),
  network: z.string().optional(),
  tls: z.boolean().optional(),
  sni: z.string().optional(),
  servername: z.string().optional(),
  'client-fingerprint': z.string().optional(),
  'ws-opts': z
    .object({ path: z.string().optional(), 'v2ray-http-upgrade': z.boolean().optional() })
    .nullish()
    .catch(undefined),
  'grpc-opts': z.object({ 'grpc-service-name': z.string() }).nullish().catch(undefined),
  'reality-opts': z.object({ 'public-key': z.string(), 'short-id': text }).optional(),
  up: text.optional(),
  down: text.optional(),
  obfs: z.string().optional(),
  'obfs-password': text.optional(),
  'obfs-min-packet-size': z.number().optional(),
  'obfs-max-packet-size': z.number().optional(),
});
/** One node in the file, in the words of Clash. */
export type Entry = z.infer<typeof entry>;

const file = z.looseObject({ proxies: z.array(entry) });

export interface AppFile {
  readonly text: string;
  /** By the name of the server. */
  readonly nodes: ReadonlyMap<string, Entry>;
}

/** Gets the file for Clash from the panel, as the app of a customer does. */
export async function appFileOf(customer: number): Promise<AppFile> {
  const said = await new Promise<string>((resolve, reject) => {
    const asked = request({
      ...environment.panel,
      agent: false,
      path: `/sub/${tokenOf(customer)}/clash`,
      headers: { host: panelName, 'user-agent': 'clash.meta' },
    });
    asked
      .once('response', (answer) => {
        const parts: Buffer[] = [];
        answer.on('data', (part: Buffer) => parts.push(part));
        answer.once('end', () => {
          if (answer.statusCode === 200) resolve(Buffer.concat(parts).toString());
          else reject(new Error(`the file of customer ${customer} was refused with ${answer.statusCode ?? 0}`));
        });
        answer.once('error', reject);
      })
      .once('error', reject)
      .end();
  });
  const { proxies } = file.parse(parse(said));
  return { text: said, nodes: new Map(proxies.map((one) => [one.server, one])) };
}

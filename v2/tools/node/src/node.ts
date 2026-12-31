import { z } from 'zod';
import { PanelClient, type Exchange, type PanelAddress } from './client.ts';
import { Random } from './random.ts';

const settings = z.looseObject({ sort: z.number() });
const customers = z.array(z.looseObject({ id: z.number() }));
const rules = z.array(z.looseObject({ id: z.number() }));
const probe = z.object({
  enabled: z.boolean(),
  config_hash: z.string().optional(),
  attempts: z.number().default(3),
  timeout_ms: z.number().default(3000),
  targets: z.array(z.looseObject({ id: z.number() })).default([]),
});

const megabyte = 1024 ** 2;

/** The addresses that a customer connects from. They stay the same, and are ones that belong to nobody. */
function addressesOf(seed: number, customer: number): string[] {
  const random = new Random(seed, 'customer', customer);
  return Array.from({ length: random.whole(1, 2) }, () =>
    random.chance(0.2)
      ? `2001:db8::${random.whole(1, 65_535).toString(16)}`
      : `${random.one(['198.51.100', '203.0.113'])}.${random.whole(1, 254)}`,
  );
}

export interface NodesOptions {
  readonly panel: PanelAddress;
  /** The numbers of the nodes to stand in for. */
  readonly nodes: readonly number[];
  /** How many cycles; without it, until `signal` ends them. */
  readonly cycles?: number;
  readonly seed: number;
  readonly now: () => Date;
  readonly report: (exchange: Exchange) => void;
  /** Called between two cycles. */
  readonly pause?: () => Promise<unknown>;
  readonly signal?: AbortSignal;
}

/** One node: reads what it has to know, then reports what its customers did. */
class StandInNode {
  readonly #client: PanelClient;
  readonly #id: number;
  readonly #seed: number;
  readonly #now: () => Date;

  constructor({ panel, seed, now, report }: NodesOptions, id: number) {
    this.#client = new PanelClient(panel, id, report);
    this.#id = id;
    this.#seed = seed;
    this.#now = now;
  }

  async cycle(number: number): Promise<void> {
    const client = this.#client;
    const random = new Random(this.#seed, 'node', this.#id, 'cycle', number);
    const query = { node_id: String(this.#id) };
    client.cycle = number;

    // a node that cannot read its settings does not start
    if (!(await client.read(`/mod_mu/nodes/${this.#id}/info`, settings))) return;
    const everybody = (await client.read('/mod_mu/users', customers, query)) ?? [];
    const allRules = (await client.read('/mod_mu/func/detect_rules', rules)) ?? [];

    // like the real program, it sends no report that would be empty
    const active = everybody.filter(() => random.chance(0.7));
    const traffic = active.map(({ id }) => ({
      user_id: id,
      u: random.whole(1024, 20 * megabyte),
      d: random.whole(1024, 200 * megabyte),
    }));
    if (traffic.length > 0) await client.send('/mod_mu/users/traffic', { data: traffic }, query);
    const online = active.flatMap(({ id }) => addressesOf(this.#seed, id).map((ip) => ({ user_id: id, ip })));
    if (online.length > 0) await client.send('/mod_mu/users/aliveip', { data: online }, query);
    const [first, ...others] = allRules;
    const detected = first
      ? active
          .filter(() => random.chance(0.2))
          .map(({ id }) => ({ list_id: random.one([first, ...others]).id, user_id: id }))
      : [];
    if (detected.length > 0) await client.send('/mod_mu/users/detectlog', { data: detected }, query);

    await this.#probe(random);
  }

  /** Makes up how long connections to the targets took. No connection is opened. */
  async #probe(random: Random): Promise<void> {
    const path = `/mod_mu/nodes/${this.#id}/tcp-probe`;
    const config = await this.#client.readAlways(path, probe);
    if (!config?.enabled || config.targets.length === 0) return;
    const { attempts, timeout_ms: timeout } = config;
    const results = config.targets.map(({ id }) => {
      const usual = random.whole(20, Math.min(180, timeout));
      const samples = Array.from({ length: attempts }, () =>
        random.chance(0.02)
          ? { latency_ms: null, error: random.one(['timeout', 'refused', 'unreachable', 'other']) }
          : { latency_ms: Math.round((usual + random.fraction() * 10) * 1000) / 1000, error: null },
      );
      return { target_id: id, samples };
    });
    const measuredAt = Math.floor(this.#now().getTime() / 1000);
    await this.#client.send(path, { config_hash: config.config_hash, measured_at: measuredAt, results });
  }
}

/** Runs the nodes, all at the same time, cycle after cycle. Returns whether every request worked. */
export async function runNodes(options: NodesOptions): Promise<boolean> {
  let good = true;
  const report = (exchange: Exchange): void => {
    if (exchange.failure !== undefined) good = false;
    options.report(exchange);
  };
  const nodes = options.nodes.map((id) => new StandInNode({ ...options, report }, id));
  const { cycles = Infinity, pause, signal } = options;
  const stopped = (): boolean => signal?.aborted ?? false;
  for (let number = 1; number <= cycles; number++) {
    if (number > 1) await pause?.();
    if (stopped()) break;
    await Promise.all(nodes.map((node) => node.cycle(number)));
  }
  return good;
}

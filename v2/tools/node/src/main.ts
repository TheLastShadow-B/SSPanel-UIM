/**
 * The stand-in node: does with a panel's /mod_mu what the program on a real node does, with made-up customers' traffic.
 * v2/docs/local-copy.md describes it.
 */
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { runNodes } from './node.ts';

const usage = `Usage: node v2/tools/node/src/main.ts --url <address> --nodes <numbers> [options]

  --url <address>       the panel, such as http://127.0.0.1:20210
  --nodes <numbers>     the nodes to stand in for, such as 1 or 1,3-6
  --key <key>           the node key; without it, the one in PANEL_NODE_KEY
  --host <name>         what the requests say in "Host", when it is not the name in the address
  --cycles <n>          stop after so many; without it, it goes on until it is stopped
  --once                the same as --cycles 1
  --interval <seconds>  from one cycle to the next (default 60)
  --seed <n>            other made-up values (default 1)
  --time <time>         the time that measurements carry, such as 2026-03-01T09:30:00+08:00, for a panel whose clock
                        stands still (default: the real one)

It writes one line for each request and ends with 1 when one of them did not work.`;

class UsageError extends Error {}

const whole = (text: string, what: string): number => {
  if (!/^\d{1,9}$/.test(text)) throw new UsageError(`${what} must be a whole number`);
  return Number(text);
};

function numbers(text: string): number[] {
  return text.split(',').flatMap((part) => {
    const [first = '', last = first] = part.split('-');
    const [from, to] = [whole(first, '--nodes'), whole(last, '--nodes')];
    if (to < from || to - from > 10_000) throw new UsageError('--nodes must be numbers such as 1,3-6');
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
}

function readOptions(): Parameters<typeof runNodes>[0] {
  const text = { type: 'string' } as const;
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        url: text,
        nodes: text,
        key: text,
        host: text,
        cycles: text,
        interval: text,
        seed: text,
        time: text,
        once: { type: 'boolean' },
      },
    }));
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : 'unknown option');
  }
  const { url, nodes, host, time, once } = values;
  const key = values.key ?? process.env['PANEL_NODE_KEY'];
  if (url === undefined || nodes === undefined || !key) throw new UsageError('--url, --nodes and a key are needed');
  if (!URL.canParse(url)) throw new UsageError('--url must be an address such as http://127.0.0.1:20210');
  const at = time === undefined ? undefined : new Date(time);
  if (at && Number.isNaN(at.getTime())) throw new UsageError('--time must be a time such as 2026-03-01T09:30:00+08:00');
  const cycles = once === true ? 1 : values.cycles === undefined ? undefined : whole(values.cycles, '--cycles');
  const interval = whole(values.interval ?? '60', '--interval');

  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      stop.abort();
    });
  }
  return {
    panel: { url: url.replace(/\/$/, ''), key, ...(host !== undefined && { host }) },
    nodes: numbers(nodes),
    ...(cycles !== undefined && { cycles }),
    seed: whole(values.seed ?? '1', '--seed'),
    now: () => at ?? new Date(),
    signal: stop.signal,
    pause: () => wait(interval * 1000, undefined, { signal: stop.signal }).catch(() => undefined),
    report: ({ node, cycle, method, path, status, failure }) => {
      const line = `node ${node}  cycle ${cycle}  ${method.padEnd(4)} ${path}  ${status ?? '-'}`;
      if (failure === undefined) console.log(line);
      else console.error(`${line}  FAILED: ${failure}`);
    },
  };
}

try {
  process.exitCode = (await runNodes(readOptions())) ? 0 : 1;
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  console.error(`${error.message}\n\n${usage}`);
  process.exitCode = 2;
}

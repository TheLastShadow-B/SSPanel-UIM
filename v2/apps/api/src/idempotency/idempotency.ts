import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { ProblemError } from '../errors/problem.ts';
import type { Log } from '../log/log.ts';

/** How long the first answer is given again. */
const keptForMs = 24 * 60 * 60 * 1000;
/** How long a request may run. If the server dies in the middle, the key is usable again after this. */
const runningForMs = 5 * 60 * 1000;

const entry = z.discriminatedUnion('state', [
  z.object({ state: z.literal('running'), request: z.string(), run: z.string() }),
  z.object({ state: z.literal('done'), request: z.string(), answer: z.string() }),
]);
const storedAnswer = z.object({
  status: z.int(),
  text: z.string().nullable(),
  headers: z.record(z.string(), z.union([z.string(), z.array(z.string()).readonly()])),
});
export type StoredAnswer = z.infer<typeof storedAnswer>;

// both do nothing when the entry is no longer the one of this run
const finish = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3]) end return 0`;
const release = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;

const derive = (key: string, purpose: string): Buffer => createHmac('sha256', key).update(purpose).digest();

// An answer can hold something that is shown once, such as a new key, so it is not readable in Redis.
function seal(secret: Buffer, text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, iv);
  const content = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), content]).toString('base64');
}

function open(secret: Buffer, sealed: string): string {
  const bytes = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(bytes.subarray(12, 28));
  return decipher.update(bytes.subarray(28), undefined, 'utf8') + decipher.final('utf8');
}

export interface OnceOptions {
  readonly redis: Redis;
  readonly log: Log;
  /** The secret of the installation. */
  readonly key: string;
  /** The Idempotency-Key header. */
  readonly idempotencyKey: string;
  /** Who is calling: the same key from two callers is two keys. */
  readonly caller: string;
  /** Everything that makes this request what it is: method, address and body. */
  readonly request: readonly (string | Uint8Array)[];
}

/**
 * Runs a request once for its Idempotency-Key. A repetition gets the first answer again; the same key with
 * another request is refused, and so is a repetition while the first is still running. Only an answer that
 * succeeded is kept: after a failure the same key may be tried again.
 */
export async function once(
  options: OnceOptions,
  perform: () => Promise<StoredAnswer>,
): Promise<StoredAnswer & { readonly repeated: boolean }> {
  const { redis, log, key, idempotencyKey, caller } = options;
  if (!/^[\x21-\x7e]{1,255}$/.test(idempotencyKey)) throw new ProblemError('invalid_idempotency_key');

  const name = `idempotency:${createHmac('sha256', key).update(`name\0${caller}\0${idempotencyKey}`).digest('hex')}`;
  const fingerprint = createHmac('sha256', key).update('request');
  for (const part of options.request) fingerprint.update(`\0${part.length}\0`).update(part);
  const request = fingerprint.digest('hex');
  const secret = derive(key, 'idempotency answers');

  const running = JSON.stringify({ state: 'running', request, run: randomUUID() });
  let isFirst: boolean;
  let found: string | null;
  try {
    // sets it only if there is none, in one step, so two requests cannot both be first
    isFirst = (await redis.set(name, running, 'PX', runningForMs, 'NX')) === 'OK';
    found = isFirst ? null : await redis.get(name);
  } catch (error) {
    // without Redis the promise of running once cannot be kept, so nothing runs
    log.error({ code: error instanceof Error ? error.name : 'unknown' }, 'idempotency: Redis does not answer');
    throw new ProblemError('unavailable', { headers: { 'retry-after': '5' } });
  }
  if (!isFirst) {
    // gone again since: the first one failed a moment ago, and the caller may try again
    if (found === null) throw new ProblemError('request_in_progress', { headers: { 'retry-after': '1' } });
    const first = entry.parse(JSON.parse(found));
    if (first.request !== request) throw new ProblemError('idempotency_key_reused');
    if (first.state === 'running') throw new ProblemError('request_in_progress', { headers: { 'retry-after': '1' } });
    return { ...storedAnswer.parse(JSON.parse(open(secret, first.answer))), repeated: true };
  }

  let answer: StoredAnswer;
  try {
    answer = await perform();
  } catch (error) {
    await redis.eval(release, 1, name, running).catch(() => {
      log.error('idempotency: a key could not be released and stays taken for some minutes');
    });
    throw error;
  }
  const done = JSON.stringify({ state: 'done', request, answer: seal(secret, JSON.stringify(answer)) });
  await redis.eval(finish, 1, name, running, done, keptForMs).catch(() => {
    // the work is done and the caller is told so; a repetition is refused until the entry ends
    log.error('idempotency: an answer could not be kept');
  });
  return { ...answer, repeated: false };
}

import { expect, test } from 'vitest';
import { testApp } from '../../testing/harness.ts';
import { done, nobody } from './answer.ts';
import { NobodyWaits, reportLine, type Booking } from './report-line.ts';

const ok = done('ok');

/** The line of a program, and a way to send a report to it. */
const bench = () => {
  const { services, clock } = testApp({ features: [] });
  const line = reportLine(services);
  return {
    clock,
    send: (name: string, book: (booking: Booking) => Promise<typeof ok>, signal?: AbortSignal) =>
      line.take(
        name,
        {
          arrived: clock.now(),
          request: new Request('https://panel.example.com/', { ...(signal && { signal }) }),
        },
        book,
      ),
  };
};

test('a report whose node has hung up keeps its place in the line when it is sent again', async () => {
  const { send } = bench();
  const finish = Promise.withResolvers<undefined>();
  const booked: string[] = [];
  const book = (name: string) => () => {
    booked.push(name);
    return Promise.resolve(ok);
  };
  const before = ['one', 'two'].map((name) =>
    send(name, async () => {
      await finish.promise;
      return ok;
    }),
  );
  const node = new AbortController();
  const waiting = [send('first', book('first'), node.signal), send('next', book('next'))];
  node.abort();
  const again = send('first', book('first, as another report'));
  finish.resolve(undefined);
  expect(await Promise.all([...before, ...waiting, again])).toEqual([ok, ok, ok, ok, ok]);
  expect(booked).toEqual(['first', 'next']);
});

test('a report that is being booked is kept when its node has hung up and sent it again', async () => {
  const { send } = bench();
  const [begun, finish] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  let times = 0;
  const book = async ({ isAwaited }: Booking) => {
    times++;
    begun.resolve(undefined);
    await finish.promise;
    if (!isAwaited()) throw new NobodyWaits();
    return ok;
  };
  const node = new AbortController();
  const first = send('report', book, node.signal);
  await begun.promise;
  node.abort();
  const again = send('report', book);
  finish.resolve(undefined);
  expect(await Promise.all([first, again])).toEqual([ok, ok]);
  expect(times).toBe(1);
});

test('a report that comes again while the first is being taken back is booked', async () => {
  const { send } = bench();
  const [takingBack, undone] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const node = new AbortController();
  const first = send(
    'report',
    async () => {
      node.abort();
      takingBack.resolve(undefined);
      await undone.promise;
      throw new NobodyWaits();
    },
    node.signal,
  );
  await takingBack.promise;
  const again = send('report', () => Promise.resolve(ok));
  undone.resolve(undefined);
  expect(await first).toBe(nobody);
  expect(await again).toBe(ok);
});

test('the next report with the same bytes is shared by those who send it again, also once the one before is done', async () => {
  const { send, clock } = bench();
  const finish = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  let times = 0;
  const book = async () => {
    await finish[times++]?.promise;
    return ok;
  };
  const first = send('report', book);
  clock.advance(30_000);
  const next = send('report', book);
  await expect.poll(() => times).toBe(2);
  finish[0]?.resolve(undefined);
  expect(await first).toBe(ok);
  const again = send('report', book);
  finish[1]?.resolve(undefined);
  expect(await Promise.all([next, again])).toEqual([ok, ok]);
  expect(times).toBe(2);
});

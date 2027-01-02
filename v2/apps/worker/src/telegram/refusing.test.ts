import { testDatabase } from '@panel/db/testing';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { refuse, saysWhoItIs, token, type Behaviour } from '../testing/telegram.ts';
import { World } from '../testing/world.ts';

// hours of the panel pass in some of them, and the machine has other things to do as well
vi.setConfig({ testTimeout: 60_000 });

const { database } = await testDatabase();
let world: World;

async function begin(nodes?: number): Promise<void> {
  world = await World.running(database, nodes);
  expect(await world.faults()).toEqual([]);
}
const dies = (...dead: readonly number[]): void => {
  world.die(...dead);
};
const messages = () => world.messages();
/** What a gateway says that stands before Telegram and does not reach it. */
const page =
  (status: number): Behaviour =>
  ({ response }) => {
    response.writeHead(status, { 'content-type': 'text/html' });
    response.end(`<html>${status}</html>`);
  };
const isLost: Behaviour = ({ take, response }) => {
  take();
  response.destroy();
};

afterEach(async () => {
  // whatever happened, the key of the bot is in no line of the log
  expect(world.logged).not.toContain(token);
  await world.end();
});

describe('Telegram does not take a message', () => {
  test('away for ten minutes: the log says loudly that nobody hears anything, and the message comes afterwards', async () => {
    await begin();
    dies(2);
    await world.telegram.close();
    await world.pass(280);
    expect(world.logged).not.toContain('nobody hears of faults');
    await world.pass(320);
    expect(world.logged).toContain('"level":50');
    expect(world.logged.split('nobody hears of faults')).toHaveLength(2);
    // it waits longer and longer, and does not knock every time
    expect(world.logged.split('Telegram did not take a message').length).toBeLessThan(12);
    await world.telegram.listen();
    await world.pass(135);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    expect(world.logged).toContain('Telegram takes messages again');
  });

  // it comes back at different moments of the longest wait
  test.each<[string, number, Behaviour]>([
    ['a gateway answers with a page', 2400, page(502)],
    ['a gateway answers with a page', 2430, page(502)],
    ['it hangs up', 2400, ({ response }) => void response.destroy()],
    ['it hangs up', 2430, ({ response }) => void response.destroy()],
    ['it gives no answer at all', 2415, () => undefined],
  ])(
    'away for 40 minutes, and %s (%i s): when it is back, everything comes within two minutes, once',
    async (_, seconds, behaviour) => {
      await begin();
      world.telegram.behave(behaviour);
      dies(2);
      await world.pass(1200);
      world.path = ({ node, watcher }) => (node === 2 || (node === 3 && watcher === 1) ? 'name' : 'page');
      await world.pass(seconds - 1200);
      expect(world.heard()).toEqual([]);
      world.telegram.behave();
      await world.pass(120);
      expect(world.heard()).toEqual(['节点故障：节点 2', '国内连不上节点：节点 3']);
      await world.pass(300);
      expect(world.heard()).toEqual([]);
    },
  );

  test('a message goes out: one whose answer was lost is due at once, and comes once more', async () => {
    await begin();
    dies(2);
    // only the answers about messages are lost, so nothing but a message shows that they arrive again
    world.telegram.behave(({ take }) => void take(), saysWhoItIs);
    // the next time would be after a quarter of an hour
    await world.pass(600);
    world.heard();
    world.path = ({ node, watcher }) => (node === 2 || (node === 3 && watcher === 1) ? 'name' : 'page');
    world.telegram.behave();
    await world.pass(120);
    expect(world.heard()).toEqual(['国内连不上节点：节点 3', '节点故障：节点 2']);
    expect((await messages()).filter(({ sent_at }) => sent_at === null)).toEqual([]);
  });

  test('the answer about one message is lost each time, and others go out: each brings it once more at most', async () => {
    await begin(6);
    world.telegram.behave((answer) => {
      const id = answer.take();
      if (answer.message.text.startsWith('节点故障：节点 2')) return;
      answer.response.writeHead(200, { 'content-type': 'application/json' });
      answer.response.end(JSON.stringify({ ok: true, result: { message_id: id } }));
    }, saysWhoItIs);
    dies(2);
    await world.pass(600);
    const before = world.heard().length;
    expect(before).toBeLessThanOrEqual(4);
    // three messages in the same round
    world.path = ({ node, watcher, entry }) =>
      node === 2 || (node === 3 && watcher === 1) || (node === 4 && watcher === 2) || entry === '192.0.2.5'
        ? 'name'
        : 'page';
    await world.pass(120);
    const heard = world.heard();
    const again = heard.filter((line) => line === '节点故障：节点 2');
    expect(heard.length - again.length).toBeGreaterThanOrEqual(2);
    expect(again.length).toBeLessThanOrEqual(heard.length - again.length);
  });

  test('429: nothing at all is sent for as long as it says', async () => {
    await begin();
    dies(2);
    const asked: number[] = [];
    world.telegram.behave((answer) => {
      asked.push(answer.message.at);
      return refuse(429, 'Too Many Requests: retry after 100', { retry_after: 100 })(answer);
    });
    while (asked.length === 0) await world.pass(15);
    world.telegram.behave();
    dies(2, 3);
    await world.pass(75);
    expect(world.telegram.asked).toBe(1);
    await world.pass(45);
    expect(world.heard()).toEqual(['节点故障：节点 2', '节点故障：节点 3']);
    expect((world.telegram.arrived[0]?.at ?? 0) - (asked[0] ?? 0)).toBeGreaterThanOrEqual(100);
  });

  test('429 for a whole day: it is asked again after ten minutes, and the log says loudly that nobody hears anything', async () => {
    await begin();
    dies(2);
    world.telegram.behave(refuse(429, 'Too Many Requests: retry after 86400', { retry_after: 86_400 }));
    while (world.telegram.asked === 0) await world.pass(15);
    world.telegram.behave();
    await world.pass(285);
    expect(world.logged).not.toContain('nobody hears of faults');
    await world.pass(30);
    expect(world.logged.split('nobody hears of faults')).toHaveLength(2);
    expect(world.telegram.asked).toBe(1);
    await world.pass(300);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  const oddAnswers: readonly [string, Behaviour][] = [
    ['gets lost', ({ take }) => void take()],
    [
      'makes no sense',
      ({ take, response }) => {
        take();
        response.end('{"ok":true,"result":true}');
      },
    ],
    [
      'is cut off',
      ({ take, response }) => {
        take();
        response.destroy();
      },
    ],
    [
      'comes too late for the gateway',
      (answer) => {
        answer.take();
        return page(504)(answer);
      },
    ],
  ];
  test.each([
    ...oddAnswers.map(([what, behaviour]) => [what, behaviour, behaviour] as const),
    ...oddAnswers.map(([what, behaviour]) => [`${what}, and no other one`, behaviour, saysWhoItIs] as const),
  ])(
    'it takes the message and its answer %s: the same one comes less and less often',
    async (_, behaviour, saysWho) => {
      await begin();
      dies(2);
      world.telegram.behave(behaviour, saysWho);
      await world.pass(1700);
      // after 1, 2, 4, 8 and 16 minutes more
      expect(world.telegram.arrived.length).toBeLessThanOrEqual(5);
      expect(world.logged).toContain('nobody hears of faults');
      // and the others are not held up by it
      world.telegram.behave();
      world.path = ({ node, watcher }) => (node === 2 || (node === 3 && watcher === 1) ? 'name' : 'page');
      world.heard();
      await world.pass(210);
      expect(world.heard()).toContain('国内连不上节点：节点 3');
    },
  );

  test.each<[string, Behaviour]>([
    ['its answer was lost', ({ take }) => void take()],
    ['it was refused', refuse(400, 'Bad Request: message is odd')],
  ])('%s, and the node works again meanwhile: nobody hears afterwards that it is broken', async (_, behaviour) => {
    await begin();
    dies(2);
    world.telegram.behave(behaviour);
    // after this it waits for a quarter of an hour
    await world.pass(1000);
    dies();
    await world.pass(120);
    expect(await world.open()).toEqual([]);
    world.heard();
    world.telegram.behave();
    await world.pass(1500);
    expect(world.heard()).toEqual(['恢复：节点 2']);
    expect((await messages()).filter(({ sent_at }) => sent_at === null)).toEqual([]);
  });

  test('every answer is lost, and the node works again meanwhile: from then on only that comes again', async () => {
    await begin();
    dies(2);
    world.telegram.behave(({ take }) => void take());
    await world.pass(200);
    dies();
    await world.pass(1500);
    const heard = world.heard();
    const afterwards = heard.slice(heard.indexOf('恢复：节点 2'));
    expect(afterwards.length).toBeGreaterThan(1);
    expect(new Set(afterwards)).toEqual(new Set(['恢复：节点 2']));
  });

  test('403, because the bot was thrown out: it goes on trying, and says why', async () => {
    await begin();
    dies(2);
    world.telegram.behave(refuse(403, 'Forbidden: bot was kicked from the supergroup chat'));
    await world.pass(600);
    expect(world.logged).toContain('bot was kicked from the supergroup chat');
    expect(world.logged).toContain('nobody hears of faults');
    world.telegram.behave();
    await world.pass(135);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  test('400 for one message: it does not hold up the others', async () => {
    await begin();
    const bad: Behaviour = (answer) => {
      if (answer.message.text.includes('节点 2')) return refuse(400, 'Bad Request: message is odd')(answer);
      answer.response.writeHead(200, { 'content-type': 'application/json' });
      answer.response.end(JSON.stringify({ ok: true, result: { message_id: answer.take() } }));
    };
    world.telegram.behave(bad);
    dies(2);
    await world.pass(120);
    dies(2, 3);
    await world.pass(120);
    expect(world.heard()).toEqual(['节点故障：节点 3']);
    await world.pass(360);
    expect(world.logged).toContain('nobody hears of faults');
    world.telegram.behave();
    await world.pass(900);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  test('it gives no answer: the message is tried again, and the next round is not held up', async () => {
    await begin();
    dies(2);
    world.telegram.behave(() => undefined);
    await world.pass(120);
    expect(world.telegram.asked).toBeGreaterThan(0);
    expect(await world.open()).toEqual(['node/node:2']);
    world.telegram.behave();
    await world.pass(135);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  test('an answer that makes no sense, or repeats the key of the bot, stays out of the log', async () => {
    await begin();
    dies(2);
    world.telegram.behave(refuse(500, `no bot ${token} here\n${'x'.repeat(5000)}`));
    await world.pass(120);
    world.telegram.behave(({ response }) => void response.end(`<html>${token}</html>`));
    await world.pass(120);
    expect(world.logged).toContain('[hidden]');
    expect(Math.max(...world.logged.split('\n').map((line) => line.length))).toBeLessThan(4000);
  });
});

describe('several faults in one message that Telegram does not take, and one of them ends meanwhile', () => {
  const began = '3 个节点故障';
  const waiting = async (): Promise<number> => (await messages()).filter(({ sent_at }) => sent_at === null).length;
  /** The nodes 2, 3 and 4 die together, and Telegram does this from then on. */
  async function dead(behaviour: Behaviour, saysWho?: Behaviour): Promise<void> {
    await begin(6);
    world.telegram.behave(behaviour, saysWho);
    dies(2, 3, 4);
  }

  test.each<[string, Behaviour]>([
    ['a gateway answers with a page', page(502)],
    ['it hangs up', ({ response }) => void response.destroy()],
    ['it is out of order itself', refuse(500, 'Internal Server Error')],
  ])(
    'away for 40 minutes, and %s: the message comes first, and then the end, within two minutes',
    async (_, behaviour) => {
      await dead(behaviour);
      await world.pass(1200);
      dies(3, 4);
      await world.pass(1200);
      expect(await world.open()).toEqual(['node/node:3', 'node/node:4']);
      expect(world.heard()).toEqual([]);
      world.telegram.behave();
      await world.pass(120);
      expect(world.heard()).toEqual([began, '恢复：节点 2']);
      const [first, end] = world.telegram.arrived;
      expect(end?.replyTo).toBe(first?.id);
      expect(end?.text).toContain('还没有恢复：节点 3、节点 4');
      expect(await waiting()).toBe(0);
      await world.pass(300);
      expect(world.heard()).toEqual([]);
    },
  );

  test('it is refused: the end waits until it is taken', async () => {
    await dead(refuse(400, 'Bad Request: message is odd'));
    await world.pass(300);
    dies(3, 4);
    await world.pass(300);
    expect(world.telegram.asked).toBeGreaterThan(2);
    expect(await waiting()).toBe(2);
    world.telegram.behave();
    await world.pass(900);
    expect(world.heard()).toEqual([began, '恢复：节点 2']);
    expect(await waiting()).toBe(0);
  });

  test('only the answers about messages are lost: the end does not have to wait until its message is due by itself', async () => {
    await dead(isLost, saysWhoItIs);
    // the next time would be after half an hour
    await world.pass(1200);
    world.heard();
    world.telegram.behave();
    dies(3, 4);
    await world.pass(150);
    expect(world.heard()).toEqual([began, '恢复：节点 2']);
    expect(await waiting()).toBe(0);
  });

  test('all of them end meanwhile: only the ends come, and nobody hears afterwards that a node is broken', async () => {
    await dead(({ response }) => void response.destroy());
    await world.pass(600);
    dies(3, 4);
    await world.pass(600);
    dies();
    await world.pass(1200);
    expect(await world.open()).toEqual([]);
    world.telegram.behave();
    await world.pass(120);
    expect(world.heard()).toEqual(['恢复：节点 2', '恢复：2 个节点']);
    expect(await waiting()).toBe(0);
    await world.pass(3700);
    expect(world.heard()).toEqual([]);
  });

  test.each([
    ['nothing is answered', undefined],
    ['only the answers about messages are lost', saysWhoItIs],
  ])('two ends one after the other, and %s: the later one is the last word', async (_, saysWho) => {
    await begin(6);
    dies(2, 3, 4);
    await world.pass(120);
    expect(world.heard()).toEqual([began]);
    world.telegram.behave(isLost, saysWho);
    dies(3, 4);
    await world.pass(600);
    dies(4);
    await world.pass(600);
    world.heard();
    world.telegram.behave();
    await world.pass(saysWho ? 1900 : 120);
    const heard = world.heard().filter((line) => line.startsWith('恢复'));
    expect(heard).toEqual(['恢复：节点 2', '恢复：节点 3']);
    expect(world.telegram.arrived.findLast(({ text }) => text.startsWith('恢复'))?.text).toContain(
      '还没有恢复：节点 4',
    );
  });

  test('a reminder in doubt, and the fault ends: nobody is reminded after the end', async () => {
    await begin();
    dies(2);
    await world.pass(1700);
    world.telegram.behave(isLost);
    await world.pass(300);
    expect((await messages()).map(({ kind, sent_at }) => [kind, sent_at === null])).toEqual([
      ['begin', false],
      ['reminder', true],
    ]);
    dies();
    await world.pass(600);
    world.heard();
    world.telegram.behave();
    await world.pass(3700);
    expect(world.heard()).toEqual(['恢复：节点 2']);
    expect(await waiting()).toBe(0);
  });
});

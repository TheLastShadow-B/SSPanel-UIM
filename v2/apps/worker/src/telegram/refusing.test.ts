import { testDatabase } from '@panel/db/testing';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { losesAnswer, pageOfGateway, refuse, saysWhoItIs, token, type Behaviour } from '../testing/telegram.ts';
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
    ['a gateway answers with a page', 2400, pageOfGateway(502)],
    ['a gateway answers with a page', 2430, pageOfGateway(502)],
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

  test('away while the message is tried, and back right after it: it comes within two minutes all the same', async () => {
    await begin();
    dies(2);
    world.telegram.behave(pageOfGateway(502));
    await world.pass(1000);
    const { asked } = world.telegram;
    while (world.telegram.asked === asked) await world.pass(15);
    world.telegram.behave();
    await world.pass(120);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  test.each<[string, number, Behaviour]>([
    ['a gateway answers with a page', 2400, pageOfGateway(502)],
    ['there is no answer at all', 2400, () => undefined],
    // that is just after a try, so the next one is almost ten minutes later
    ['a gateway answers with a page', 2760, pageOfGateway(502)],
    ['a gateway answers with a page', 3600, pageOfGateway(502)],
  ])(
    'only messages fail, %s, for %i s: when they do not any more, the message is there within ten minutes',
    async (_, seconds, behaviour) => {
      await begin();
      dies(2);
      world.telegram.behave(behaviour, saysWhoItIs);
      await world.pass(seconds);
      expect(world.heard()).toEqual([]);
      world.telegram.behave();
      await world.pass(600);
      expect(world.heard()).toEqual(['节点故障：节点 2']);
    },
  );

  /** How many seconds after the first one each of them arrived. */
  const arrivals = (words: string): number[] => {
    const at = world.telegram.arrived.filter(({ text }) => text.startsWith(words)).map((one) => one.at);
    return at.map((one) => one - (at[0] ?? 0));
  };

  test('every answer about a message is lost: it comes every ten minutes during its first hour, and then every hour', async () => {
    await begin();
    dies(2);
    world.telegram.behave(losesAnswer, saysWhoItIs);
    await world.pass(7800);
    expect(arrivals('节点故障：节点 2')).toEqual([0, 60, 180, 420, 900, 1500, 2100, 2700, 3300, 3900, 7500]);
  });

  test('every answer about a message is lost, and every other one about the bot: at most 13 come in the first hour', async () => {
    await begin();
    dies(2);
    let questions = 0;
    world.telegram.behave(losesAnswer, (answer) =>
      questions++ % 2 === 0 ? void answer.response.destroy() : saysWhoItIs(answer),
    );
    await world.pass(7800);
    const all = arrivals('节点故障：节点 2');
    const copies = (from: number, to: number): number => all.filter((at) => at >= from && at < to).length;
    expect(copies(0, 3600)).toBeGreaterThanOrEqual(9);
    expect(copies(0, 3600)).toBeLessThanOrEqual(13);
    // by itself it comes once in that hour
    expect(copies(3600, 7200)).toBeLessThanOrEqual(5);
    // a minute after the first one it comes by itself, and nothing makes it come sooner than two minutes after the last
    const gaps = all.slice(2).map((at, index) => at - (all[index + 1] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(120);
  });

  test('the answer about one message is lost each time, and others go out every three minutes: it comes at most 13 times in an hour', async () => {
    await begin(22);
    world.telegram.behave((answer) => {
      if (answer.message.text.startsWith('节点故障：节点 2\n')) return losesAnswer(answer);
      answer.response.writeHead(200, { 'content-type': 'application/json' });
      answer.response.end(JSON.stringify({ ok: true, result: { message_id: answer.take() } }));
    }, saysWhoItIs);
    const dead = [2];
    dies(...dead);
    await world.pass(180);
    for (let node = 3; node <= 21; node++) {
      dead.push(node);
      dies(...dead);
      await world.pass(180);
    }
    expect(world.telegram.arrived.length).toBeGreaterThan(25);
    const copies = arrivals('节点故障：节点 2\n').filter((at) => at < 3600);
    expect(copies.length).toBeGreaterThanOrEqual(9);
    expect(copies.length).toBeLessThanOrEqual(13);
  });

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
    ['is cut off', losesAnswer],
    [
      'comes too late for the gateway',
      (answer) => {
        answer.take();
        return pageOfGateway(504)(answer);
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
      // after 1, 2, 4, 8 and 10 minutes more
      expect(world.telegram.arrived.length).toBeLessThanOrEqual(6);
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
    ['its answer was lost', losesAnswer],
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
    world.telegram.behave(losesAnswer);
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

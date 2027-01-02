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
    ['a gateway answers with a page', pageOfGateway(502)],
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
    await dead(losesAnswer, saysWhoItIs);
    // the next time would be after more than five minutes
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
    world.telegram.behave(losesAnswer, saysWho);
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
    world.telegram.behave(losesAnswer);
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

describe('what happens to the faults while Telegram is away', () => {
  const isAway = pageOfGateway(502);
  const from = (watcher: number, ...nodes: readonly number[]): void => {
    world.path = (way) => (way.watcher === watcher && nodes.includes(way.node) ? 'name' : 'page');
  };
  /** Telegram is back. Returns what comes within two minutes, and nothing more may come after it. */
  async function back(): Promise<string[]> {
    expect(world.heard()).toEqual([]);
    world.telegram.behave();
    await world.pass(120);
    const heard = world.heard();
    await world.pass(600);
    expect(world.heard()).toEqual([]);
    expect((await messages()).filter(({ sent_at }) => sent_at === null)).toEqual([]);
    return heard;
  }

  test('the watcher that saw one is switched off: nobody reads that it is over', async () => {
    await begin();
    world.telegram.behave(isAway);
    from(1, 2);
    await world.pass(600);
    await world.switchOff(1, 86_400);
    await world.pass(600);
    // they are about different things, so either can be the first
    expect((await back()).sort()).toEqual(['不再监测：节点 2', '国内的观察点都已停用']);
  });

  test('of two in one message one works again, and the watcher falls silent: the message, and that end', async () => {
    await begin(6);
    world.telegram.behave(isAway);
    from(1, 2, 3);
    await world.pass(600);
    from(1, 3);
    await world.pass(200);
    world.watcher(1).silent = true;
    await world.pass(600);
    const heard = await back();
    const arrived = (words: string) => world.telegram.arrived.find(({ text }) => text.startsWith(words));
    // the one about the watcher is about something else, so it can come before them
    expect(heard.filter((line) => line !== '观察点没有消息：上海')).toEqual(['国内连不上 2 个节点', '恢复：节点 2']);
    expect(heard).toHaveLength(3);
    expect(arrived('恢复：节点 2')?.text).toContain('还没有恢复：节点 3');
    await world.pass(3000);
    expect(arrived('不再监测：节点 3')?.replyTo).toBe(arrived('国内连不上 2 个节点')?.id);
  });

  test('one of three works every other minute: it is not over, so only the message comes', async () => {
    await begin(6);
    world.telegram.behave(isAway);
    world.path = ({ node }) =>
      node === 3 || node === 4 || (node === 2 && Math.floor(world.now / 60) % 2 === 0) ? 'name' : 'page';
    await world.pass(2400);
    const heard = await back();
    expect(heard[0]).toMatch(/节点故障/);
    expect(heard.filter((line) => !line.includes('故障'))).toEqual([]);
    expect((await world.faults()).filter(({ ended_at }) => ended_at !== null)).toEqual([]);
  });
});

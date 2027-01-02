import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { systemClock } from '@panel/core';
import { openDatabase } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { gateTo } from '../testing/gate.ts';
import { refuse, saysWhoItIs, token, chat, type Behaviour } from '../testing/telegram.ts';
import { through, World } from '../testing/world.ts';

// hours of the panel pass in some of them, and the machine has other things to do as well
vi.setConfig({ testTimeout: 60_000 });

const { database, options } = await testDatabase();
let world: World;

async function begin(nodes = 4, settings?: Readonly<Record<string, string>>): Promise<void> {
  world = await World.begin(database, settings && { settings });
  await world.addWatchers({ id: 1, name: '上海', inChina: true }, { id: 2, name: '东京', inChina: false });
  await world.addNodes(
    ...Array.from({ length: nodes }, (_, index) => ({
      id: index + 1,
      name: `节点 ${index + 1}`,
      entries: [`192.0.2.${index + 1}`],
    })),
  );
  await world.pass(240);
  expect(await world.faults()).toEqual([]);
}
const dies = (...dead: readonly number[]): void => {
  world.path = ({ node }) => (dead.includes(node) ? 'name' : 'page');
};
/** What a gateway says that stands before Telegram and does not reach it. */
const page =
  (status: number): Behaviour =>
  ({ response }) => {
    response.writeHead(status, { 'content-type': 'text/html' });
    response.end(`<html>${status}</html>`);
  };
const messages = () =>
  world.db.selectFrom('health_message').select(['id', 'kind', 'sent_at', 'telegram_id']).orderBy('id').execute();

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

describe('who is told', () => {
  /** What the log says once when it begins, and what it says whenever something could not be told. */
  const [atTheStart, missed] = ['nobody is told of faults', 'nobody hears of faults'];
  const said = (words: string): number => world.logged.split(words).length - 1;
  const somebody = { telegram_token: token, telegram_operator_chat: chat };

  // the stand-in takes every message for `chat`, which is the group of the customers here
  const group = { telegram_token: token, telegram_chatid: chat };
  describe.each<[string, Readonly<Record<string, string>>, string]>([
    ['is missing', group, 'is empty'],
    ['is empty', { ...group, telegram_operator_chat: '' }, 'is empty'],
    ['holds only spaces', { ...group, telegram_operator_chat: '  ' }, 'is empty'],
    [
      'is the group of the customers',
      { ...group, telegram_operator_chat: ` ${chat}` },
      'is the group of the customers',
    ],
    ['is a name', { ...group, telegram_operator_chat: '@our_customers' }, 'must be the number of a chat'],
    ['is no number', { ...group, telegram_operator_chat: `${chat}x` }, 'must be the number of a chat'],
  ])('nobody, when the chat of the operators %s', (_, settings, reason) => {
    beforeEach(() => begin(4, settings));

    test('the log says it once at the start, and again for every fault that nobody hears of', async () => {
      expect(said(atTheStart)).toBe(1);
      expect(said(missed)).toBe(0);
      dies(2);
      await world.pass(600);
      expect(said(missed)).toBe(1);
      const line = world.logged.split('\n').find((one) => one.includes(missed)) ?? '';
      expect(JSON.parse(line)).toMatchObject({ level: 50 });
      expect(line).toContain(`telegram_operator_chat ${reason}`);
      // nothing has gone to the group of the customers
      expect(world.telegram.asked).toBe(0);
      dies(2, 3);
      await world.pass(600);
      expect(said(missed)).toBe(2);
      expect(said(atTheStart)).toBe(1);
    });

    test('no fault counts as told, and whoever is set later hears of every one that is still open', async () => {
      dies(2, 3, 4);
      await world.pass(120);
      dies(2, 3);
      await world.pass(240);
      expect(await world.open()).toEqual(['node/node:2', 'node/node:3']);
      expect((await world.faults()).map(({ message_id }) => message_id)).toEqual([null, null, null]);
      expect(await messages()).toEqual([]);
      expect(world.telegram.asked).toBe(0);
      await world.configure(somebody);
      await world.pass(30);
      expect(world.heard()).toEqual(['2 个节点故障']);
      expect(world.telegram.arrived[0]?.text).toContain('节点 3');
      expect(world.telegram.arrived[0]?.text).not.toContain('节点 4');
    });
  });

  test('nobody any more, while a message waits: it does not count as sent, the log says so, and it goes out later', async () => {
    await begin();
    dies(2);
    world.telegram.behave(({ response }) => void response.destroy());
    await world.pass(90);
    expect(await messages()).toMatchObject([{ sent_at: null }]);
    world.telegram.behave();
    await world.configure({ telegram_token: token });
    const { asked } = world.telegram;
    await world.pass(600);
    expect(world.telegram.asked).toBe(asked);
    expect(await messages()).toMatchObject([{ sent_at: null }]);
    expect(said(atTheStart)).toBe(1);
    expect(said(missed)).toBe(1);
    await world.configure(somebody);
    await world.pass(30);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  test('nobody any more, when a fault ends that was told: the end is kept for whoever is set later', async () => {
    await begin();
    dies(2);
    await world.pass(120);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    await world.configure({ telegram_token: token });
    dies();
    await world.pass(240);
    expect(await world.faults()).toMatchObject([{ end_reason: 'over', end_told: 0 }]);
    expect(said(missed)).toBe(1);
    await world.configure(somebody);
    await world.pass(30);
    expect(world.heard()).toEqual(['恢复：节点 2']);
    expect(world.telegram.arrived.at(-1)?.replyTo).toBe(1);
    expect(await world.faults()).toMatchObject([{ end_told: 1 }]);
  });

  test('nobody, when a setting is of no use: the log names the setting and not what it holds', async () => {
    await begin(4, { telegram_token: 'bot-of-nobody/../x', telegram_operator_chat: chat });
    dies(2);
    await world.pass(120);
    expect(world.telegram.asked).toBe(0);
    expect(world.logged).toContain('telegram_token');
    expect(world.logged).not.toContain('bot-of-nobody');
  });
});

describe('two workers', () => {
  test('at once, again and again: one fault, and one message for each thing that happens', async () => {
    await begin(6);
    world.addWorker();
    const own = openDatabase(options);
    world.addWorker(own);
    for (let times = 0; times < 3; times++) {
      dies(1 + times);
      await world.pass(120);
      dies();
      await world.pass(180);
    }
    expect(world.heard()).toEqual([1, 2, 3].flatMap((id) => [`节点故障：节点 ${id}`, `恢复：节点 ${id}`]));
    expect(await world.faults()).toHaveLength(3);
    expect(world.logged).not.toContain('"level":50');
    await own.close();
  });

  test('one sends, and the other has nothing to send meanwhile', async () => {
    await begin();
    const [first] = world.workers;
    const second = world.addWorker();
    world.workers.pop();
    dies(2);
    world.telegram.behave(async ({ take, response }) => {
      // the other one comes while this one is still at it
      await second.send();
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: true, result: { message_id: take() } }));
    });
    await world.pass(120);
    expect(first).toBeDefined();
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    expect(world.telegram.asked).toBe(1);
  });
});

test('a message is stored before it is sent', async () => {
  await begin();
  dies(2);
  const stored: number[] = [];
  world.telegram.behave(async ({ take, response }) => {
    stored.push((await messages()).length);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, result: { message_id: take() } }));
  });
  await world.pass(120);
  expect(stored).toEqual([1]);
});

describe('the database is away', () => {
  test('for five minutes: nobody is told that nodes are broken, and it goes on as soon as it is back', async () => {
    await begin();
    world.workers.pop();
    const gate = await gateTo(options.server);
    const own = through(options, gate.address);
    world.addWorker(own);
    try {
      await world.pass(60);
      gate.shut();
      // nobody writes results or check-ins either
      world.isPanelAway = true;
      await world.pass(300);
      gate.open();
      await world.pass(5);
      world.isPanelAway = false;
      await world.pass(300);
      expect(world.heard()).toEqual([]);
      expect(await world.faults()).toEqual([]);
      expect(world.logged.split('the database is away')).toHaveLength(2);
      expect(world.logged).toContain('the database is back');
      dies(2);
      await world.pass(120);
      expect(world.heard()).toEqual(['节点故障：节点 2']);
    } finally {
      await own.close();
      await gate.close();
    }
  });

  test('between sending a message and noting it: it is noted later, and not sent again', async () => {
    await begin();
    world.workers.pop();
    const gate = await gateTo(options.server);
    const own = through(options, gate.address);
    world.addWorker(own);
    try {
      dies(2);
      world.telegram.behave(({ take, response }) => {
        gate.shut();
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ ok: true, result: { message_id: take() } }));
      });
      await world.pass(120);
      expect(world.telegram.asked).toBe(1);
      expect(await messages()).toMatchObject([{ sent_at: null }]);
      world.telegram.behave();
      gate.open();
      await world.pass(60);
      expect(await messages()).toMatchObject([{ telegram_id: '1' }]);
      expect(world.telegram.asked).toBe(1);
    } finally {
      await own.close();
      await gate.close();
    }
  });
});

test('two messages that nobody could note one after the other: both are noted later, and neither is sent again', async () => {
  await begin();
  world.workers.pop();
  const gate = await gateTo(options.server);
  const own = through(options, gate.address);
  const worker = world.addWorker(own);
  try {
    world.path = ({ node, watcher }) => (node === 2 || (node === 3 && watcher === 1) ? 'name' : 'page');
    world.telegram.behave(({ take, response }) => {
      // the database goes away while the message is on its way, each time
      gate.shut();
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: true, result: { message_id: take() } }));
    });
    while (world.telegram.asked === 0) await world.pass(1);
    gate.open();
    await worker.send();
    expect(world.telegram.asked).toBe(2);
    expect(await messages()).toMatchObject([{ sent_at: null }, { sent_at: null }]);
    world.telegram.behave();
    gate.open();
    await world.pass(60);
    expect(await messages()).toMatchObject([{ telegram_id: '1' }, { telegram_id: '2' }]);
    expect(world.telegram.asked).toBe(2);
  } finally {
    await own.close();
    await gate.close();
  }
});

describe('the program', () => {
  const programs = new Set<ChildProcess>();
  afterEach(() => {
    for (const one of programs) one.kill('SIGKILL');
    programs.clear();
  });

  /** The worker as it is delivered, with the time of the system. */
  function start(environment: Readonly<Record<string, string>> = {}): ChildProcess {
    if (!('host' in options.server)) throw new Error('the database server has no host');
    const program = spawn(process.execPath, [resolve(import.meta.dirname, '../main.ts')], {
      env: {
        PATH: process.env['PATH'],
        PANEL_ENV: 'test',
        PANEL_LOG_LEVEL: 'trace',
        PANEL_DB_HOST: options.server.host,
        PANEL_DB_PORT: String(options.server.port),
        PANEL_DB_NAME: options.name,
        PANEL_DB_USER: options.user,
        PANEL_DB_PASSWORD: options.password,
        PANEL_TELEGRAM_URL: world.telegram.url,
        ...environment,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    program.stdout.on('data', (part: Buffer) => (world.logged += part.toString()));
    program.stderr.on('data', (part: Buffer) => (world.logged += part.toString()));
    programs.add(program);
    return program;
  }
  async function until(what: string, happens: () => Promise<boolean> | boolean): Promise<void> {
    for (let times = 0; times < 300; times++) {
      if (await happens()) return;
      await setTimeout(50);
    }
    throw new Error(`it did not happen: ${what}\n${world.logged}`);
  }
  const kill = async (program: ChildProcess): Promise<void> => {
    const ended = once(program, 'exit');
    program.kill('SIGKILL');
    await ended;
  };
  /** A panel at the time of the system, in which node 2 has been dead for a minute. */
  async function broken(): Promise<void> {
    const start = Math.floor(systemClock.now().getTime() / 1000) * 1000 - 300_000;
    world = await World.begin(database, { start: new Date(start).toISOString() });
    await world.addWatchers({ id: 1, name: '上海', inChina: true }, { id: 2, name: '东京', inChina: false });
    await world.addNodes(...[1, 2, 3].map((id) => ({ id, name: `节点 ${id}`, entries: [`192.0.2.${id}`] })));
    dies(2);
    await world.pass(300, { works: false });
  }

  test('killed between storing a message and sending it: the next one sends it, once', async () => {
    await broken();
    // it is killed while Telegram has the request and has not taken it
    world.telegram.behave(() => undefined);
    const first = start();
    await until('the message is on its way', () => world.telegram.asked === 1);
    await kill(first);
    expect(await messages()).toMatchObject([{ kind: 'begin', sent_at: null }]);
    world.telegram.behave();
    start();
    await until('the message arrives', () => world.telegram.arrived.length > 0);
    await until('it is noted', async () => (await messages()).every(({ sent_at }) => sent_at !== null));
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    expect(await world.faults()).toHaveLength(1);
  });

  test('killed between sending a message and noting it: it may come twice, and the fault is the same one', async () => {
    await broken();
    world.telegram.behave(({ take }) => void take());
    const first = start();
    await until('the message arrives', () => world.telegram.arrived.length === 1);
    await kill(first);
    world.telegram.behave();
    start();
    await until('it is noted', async () => (await messages()).some(({ sent_at }) => sent_at !== null));
    expect(world.heard()).toEqual(['节点故障：节点 2', '节点故障：节点 2']);
    expect(await world.faults()).toHaveLength(1);
    expect(await messages()).toHaveLength(1);
  });

  test('ends by itself when it is asked to, with everything done that it had begun', async () => {
    await broken();
    const program = start();
    await until('the message arrives', () => world.telegram.arrived.length > 0);
    const ended = once(program, 'exit');
    program.kill('SIGTERM');
    expect(await ended).toEqual([0, null]);
    expect(world.logged).toContain('"msg":"stopped"');
    expect((await messages())[0]?.sent_at).not.toBeNull();
  });

  test('does not start with a configuration that is wrong, and names what is wrong', async () => {
    await broken();
    const program = start({ PANEL_TELEGRAM_URL: 'not an address', PANEL_DB_NAME: '' });
    expect(await once(program, 'exit')).toEqual([1, null]);
    expect(world.logged).toContain('panel-worker: the configuration is not valid');
    expect(world.logged).toContain('PANEL_TELEGRAM_URL: ');
    expect(world.logged).toContain('PANEL_DB_NAME: ');
  });
});

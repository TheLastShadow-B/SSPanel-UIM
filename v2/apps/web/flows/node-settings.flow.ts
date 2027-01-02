import { sql } from '@panel/db';
import { canaries } from './stage/canaries.ts';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { addNodes, atTheNodes, openNode, usualNodes } from './stage/nodes.ts';
import { expectSettings, settingsToSee } from './stage/node-settings.ts';

/** One of each kind, and with its key where it has one. */
const kinds = [1, 2, 3, 4, 5, 6, 7, 8, 13, 21, 69];
/** REALITY without its options, with a text for them, with none, with TLS, and where it does not belong. */
const reality = [12, 14, 15, 16, 17, 18];
/** Empty, a list, one value, and what is no JSON. Names and values that are odd. Switches written by hand. */
const odd = [29, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 48, 49, 64, 65];

const secret = (place: string): string => `canary-config-${place}`;
/** Everything that somebody reads by its name, each with a value of its own, and secrets wherever one can stand. */
const everything = {
  plugin_option: { host: 'plugin.example.com', mode: 'tls' },
  'plugin-opts': { mode: 'http', host: 'plugin-2.example.com' },
  offset_port_node: 8443,
  offset_port_user: '443',
  host: 'www.example.com',
  sni: 'sni.example.com',
  servicename: 'service.example.com',
  path: '/live?ed=2048',
  network: 'ws',
  'ws-opts': { path: '/ws-1', headers: { Host: 'ws-1.example.com', Authorization: secret('in-a-header') } },
  ws_opts: { path: '/ws-2', headers: { Host: 'ws-2.example.com' }, 'max-early-data': 2048 },
  'grpc-opts': { 'grpc-service-name': 'g-1', serviceName: 'g-2' },
  grpc_opts: { 'grpc-service-name': 'g-3', serviceName: 'g-4' },
  'h2-opts': { host: [secret('h2')], path: secret('h2') },
  h2_opts: { path: secret('h2') },
  'http-opts': { headers: { Cookie: secret('http') } },
  http_opts: secret('http'),
  security: 'reality',
  tls: true,
  method: '2022-blake3-aes-128-gcm',
  server_key: secret('server-key'),
  encryption: 'none',
  flow: 'xtls-rprx-vision',
  fingerprint: 'chrome',
  allow_insecure: '0',
  verify_cert: 1,
  enable_vless: '1',
  enable_xtls: false,
  enable_reality: null,
  header: { type: 'http', request: { headers: { Host: [secret('header')] } } },
  'reality-opts': {
    dest: 'dest.example.com:443',
    private_key: secret('reality'),
    proxy_protocol_ver: 0,
    server_names: ['one.example.com', '', { name: secret('name') }],
    public_key: 'a-public-key',
    min_client_ver: '25.1.1',
    max_client_ver: null,
    max_time_diff: 60_000,
    short_ids: ['', '0123abcd'],
    short_id: secret('short-id'),
  },
  udp: true,
  uot: 0,
  congestion_control: 'bbr',
  obfs: 'salamander',
  plugin: 'obfs',
  Hy2Opts: {
    up_mbps: 100.5,
    down_mbps: '500',
    obfs: 'gecko',
    obfs_password: secret('obfs'),
    obfs_min_packet_size: 100,
    obfs_max_packet_size: 1200,
    hop_ports: '20000-20100',
    hop_interval: 30,
    masquerade: {
      type: 'proxy',
      url: `https://www.example.com:8443/${secret('url')}?token=${secret('url')}#${secret('url')}`,
      rewrite_host: true,
      insecure: false,
      dir: '/srv/www',
      content: secret('content'),
      status_code: 404,
    },
  },
  password: secret('unknown'),
  constructor: secret('unknown'),
  // the same as a readable name
  路径: secret('unknown'),
};
const lists = {
  'ws-opts': [{ path: '/a', key: secret('in-a-list') }, secret('in-a-list'), null, []],
  'reality-opts': secret('instead-of-a-group'),
  Hy2Opts: {
    masquerade: {
      // of these nobody can be sure which host is meant, or whether there is one
      url: [
        `https://user:${secret('url')}@www.example.com/`,
        `https:${secret('url')}`,
        `https://www.example.com\\@${secret('url')}/`,
        `https://www.example.com ${secret('url')}`,
        `file:///${secret('url')}`,
        '',
        null,
        'http://www.example.com',
      ],
    },
  },
  'grpc-opts': { 'grpc-service-name': [['a', 'b'], ['c'], [[true]]] },
  path: { '/': secret('inside-a-value') },
};

export default flow({
  goal: 'An operator goes through a node of each kind with the keyboard and reads all its settings by name, as they are in the database, or that they are hidden, empty or cannot be read.',
  run: async (stage) => {
    const { world } = stage;
    await usualNodes(world);
    const unit = world.database.unit();
    await unit
      .deleteFrom('node')
      .where('id', 'not in', [...kinds, ...reality, ...odd].map(String))
      .execute();
    await addNodes(world, [
      { id: 501, name: 'everything', row: { custom_config: JSON.stringify(everything) } },
      { id: 502, name: 'lists', row: { custom_config: JSON.stringify(lists) } },
      { id: 503, name: 'nothing at all' },
    ]);
    // the database does not take it today, and can have it from before
    await sql`SET STATEMENT check_constraint_checks = 0 FOR UPDATE node SET custom_config = '' WHERE id = 503`.execute(
      unit,
    );

    const { operator, page } = await atTheNodes(stage);
    const answers: Promise<string>[] = [];
    page.on('response', (response) => {
      if (response.url().includes('/api/')) answers.push(response.text().catch(() => ''));
    });
    const wanted = await settingsToSee(world);
    const openId = (): string => new URL(page.url()).searchParams.get('open') ?? '';

    const first = await page.locator('[data-row]').first().getAttribute('data-row');
    await page.goto(`/admin/nodes?open=${first ?? ''}&part=settings`);
    const seen: string[] = [];
    for (;;) {
      const id = openId();
      seen.push(id);
      await expectSettings(page, id, wanted.get(id));
      if (seen.length === wanted.size) break;
      await page.keyboard.press('j');
      await expect.poll(openId, { message: `the next one after ${id}`, intervals: [10, 20, 50] }).not.toBe(id);
    }
    expect(seen.toSorted()).toEqual([...wanted.keys()].toSorted());
    // nothing that is written there became a part of the page
    await expect(openNode(page).locator('a, img, script')).toHaveCount(0);

    await operator.hasAnswers();
    const texts = await Promise.all(answers);
    expect(texts.filter((text) => text.includes('"config_problem"')).length).toBeGreaterThanOrEqual(seen.length);
    const everywhere = [...texts, await page.content()];
    expect(canaries().filter((canary) => everywhere.some((text) => text.includes(canary)))).toEqual([]);
  },
});

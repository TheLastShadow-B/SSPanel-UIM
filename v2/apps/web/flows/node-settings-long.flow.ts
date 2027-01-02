import type { Page } from 'playwright';
import { canaries } from './stage/canaries.ts';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectSettings, settingsToSee } from './stage/node-settings.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';
import { contentOf, part } from './stage/open-node.ts';

const markup = '<img src="/x" onerror="alert(1)"><b>粗体</b> &amp; "x"';
const path = `/live/${'0123456789abcdef'.repeat(20)}?ed=2048`;
const host = 'a-name-that-needs-a-line-of-its-own.static.cdn.example.com';
const nobodyKnows = 'a_name_that_nobody_knows_and_that_is_longer_than_a_line_of_a_phone';

/** The same settings with another secret everywhere. */
const settings = (secret: string) => ({
  host: markup,
  path,
  server_key: secret,
  [nobodyKnows]: secret,
  'ws-opts': { headers: { Host: host, [nobodyKnows]: secret } },
  'grpc-opts': [{ 'grpc-service-name': `two\nlines`, token: secret }, null],
  'reality-opts': { server_names: [host, 'example.com', ''], private_key: secret },
  Hy2Opts: { obfs_password: secret, masquerade: { url: `https://www.example.com/${secret}`, content: secret } },
});
/** As short as a secret can be, and a long one. */
const secrets = ['', 'x', `canary-config-${'long'.repeat(100)}`];

/**
 * What cannot be read: a name or a value with a line that is not seen where it stands once somebody scrolls to it, or is
 * wider than its place. And what makes the page wider than the window.
 */
const unread = (page: Page): Promise<readonly string[]> =>
  contentOf(page).evaluate((content) => {
    const around = content.getBoundingClientRect();
    const all = [...content.querySelectorAll<HTMLElement>('bdi, dd span:not([data-slot])')];
    const canBeRead = (one: HTMLElement): boolean => {
      const lines = one.getClientRects().length;
      return (
        lines > 0 &&
        Array.from({ length: lines }, (_, at) => at).every((at) => {
          const line = (): DOMRect => one.getClientRects()[at] ?? new DOMRect();
          // only what a person can scroll: a box that cuts something off stays as it is
          content.scrollBy(0, line().top - innerHeight / 2);
          const { left, right, top, height } = line();
          const found = document.elementFromPoint((left + right) / 2, top + height / 2);
          return left >= around.left && right <= around.right && found !== null && one.contains(found);
        })
      );
    };
    const hidden = all.filter((one) => !canBeRead(one));
    content.scrollTo(0, 0);
    const tooWide = document.documentElement.scrollWidth - innerWidth;
    return [
      ...(all.length < 20 ? [`only ${all.length} texts are there`] : []),
      ...hidden.map((one) => one.textContent),
      ...(tooWide > 0 ? [`the page is ${tooWide} px too wide`] : []),
    ];
  });

export default flow({
  goal: 'A node has long settings, with markup, with several lines, in lists and inside others. Each can be read in full in every window, and nothing tells how long a hidden one is.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(
      world,
      secrets.map((secret, index) => ({
        id: index + 1,
        name: `香港 0${index + 1}`,
        row: { custom_config: JSON.stringify(settings(secret)), ipv6: '2001:db8:1234:5678:9abc:def0:1234:5678' },
      })),
    );
    const { operator, page } = await atTheNodes(stage);
    const answers: Promise<unknown>[] = [];
    page.on('response', (response) => {
      if (/\/nodes\/\d+$/.test(response.url())) answers.push(response.json());
    });
    const wanted = await settingsToSee(world);
    await opener(page, 1).click();
    await part(page, '设置').click();
    await expectSettings(page, '1', wanted.get('1'));
    await expect(openNode(page).locator('img, b')).toHaveCount(0);
    for (const width of size.isPhone ? [360, 390] : [1024, 1280, 1366, 1440]) {
      await page.setViewportSize({ width, height: size.height });
      await expect.poll(() => unread(page), `what cannot be read at ${width}`).toEqual([]);
    }
    named('IPv', 'GB', 'ms', 'K', 'J', 'WebSocket', 'gRPC', 'REALITY', 'Hysteria2', 'ID', markup, path, host);
    named(
      '2001:db8:1234:5678:9abc:def0:1234:5678',
      'www.example.com',
      'example.com',
      nobodyKnows,
      'token',
      'two',
      'lines',
    );
    await picture(page, 'node-settings');

    // somebody without a pointer comes to the last one too
    await part(page, '设置').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('End');
    await expect(contentOf(page).locator('dd').last()).toBeInViewport({ ratio: 1 });

    // all three look the same, down to the last letter of the page, and so do the answers
    const look = (): Promise<string> => openNode(page).getByRole('tabpanel', { name: '设置' }).innerHTML();
    const first = await look();
    for (const id of ['2', '3']) {
      await page.keyboard.press('j');
      await expect(openNode(page).getByRole('heading')).toHaveText(`香港 0${id}`);
      await expectSettings(page, id, wanted.get(id));
      expect(await look()).toBe(first);
    }
    await operator.hasAnswers();
    const texts = (await Promise.all(answers)).map((answer) => JSON.stringify(answer));
    expect(texts.length).toBeGreaterThanOrEqual(3);
    expect(new Set(texts.map((text) => /"config":(.*),"config_problem"/.exec(text)?.[1])).size).toBe(1);
    expect(canaries().filter((canary) => texts.some((text) => text.includes(canary)))).toEqual([]);
  },
});

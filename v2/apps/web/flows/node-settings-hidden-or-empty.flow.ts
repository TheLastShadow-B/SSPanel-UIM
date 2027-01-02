import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectSettings, settingsSeen, settingsToSee } from './stage/node-settings.ts';
import { atTheNodes, onlyNodes, opener } from './stage/nodes.ts';
import { part } from './stage/open-node.ts';

export default flow({
  goal: 'A setting that is empty, one that is hidden and one that is not set stand below each other, and somebody can tell which is which.',
  run: async (stage) => {
    const { world, picture, named } = stage;
    const settings = { host: 'www.example.com', method: '', server_key: 'canary-config-server-key', encryption: null };
    await onlyNodes(world, [{ id: 1, name: '香港 01', row: { custom_config: JSON.stringify(settings) } }]);
    const { page } = await atTheNodes(stage);
    await opener(page, 1).click();
    await part(page, '设置').click();
    await expectSettings(page, '1', (await settingsToSee(world)).get('1'));
    // only what is hidden has a lock, and each has a word of its own
    expect((await settingsSeen(page)).slice(-3)).toEqual(['加密方式: 空', '服务端密钥: 🔒已隐藏', '数据加密: 未设置']);
    named('IPv', 'GB', 'ms', 'K', 'J', 'www.example.com');
    await picture(page, 'node-settings-hidden-or-empty');
  },
});

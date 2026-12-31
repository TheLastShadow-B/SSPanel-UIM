import { readSettings } from '@panel/db';
import { fromPhpJson, PhpMap, phpMap, type PhpValue } from '@panel/legacy';
import { dataWithEtag } from './answer.ts';
import type { NodeCall } from './mount.ts';
import { forNode } from './node.ts';

/** The version of the panel that nodes hear. They compare it with the one they need, so it stays the old panel's. */
const version = '2025.1.0';

const vless = 12;

/** An array of PHP, whichever kind of keys it has. */
function arrayOf(value: PhpValue | undefined): PhpMap | undefined {
  if (value instanceof PhpMap) return value;
  return Array.isArray(value) ? phpMap(value.map((item: PhpValue, index) => [index, item] as const)) : undefined;
}

/**
 * The programs on the nodes do not look at `sort`. They want VLESS and REALITY switched on by name, and without
 * `min_client_ver` their REALITY refuses every Clash app, so the panel adds these.
 */
function withSwitches(settings: PhpMap): PhpMap {
  settings.set('enable_vless', '1');
  if (settings.get('security') !== 'reality') return settings;
  settings.set('enable_reality', true);
  const options = arrayOf(settings.get('reality-opts'));
  if (options && (options.get('min_client_ver') ?? null) === null) {
    settings.set('reality-opts', options.set('min_client_ver', '0.0.0'));
  }
  return settings;
}

/** GET /mod_mu/nodes/{id}/info: what a node has to know about itself. */
export const nodeInfo = ({ params, request, db }: NodeCall) =>
  forNode(db, params['id'], async (node) => {
    // text that is no array counts as no settings
    const settings = arrayOf(fromPhpJson(node.custom_config)) ?? phpMap();
    return dataWithEtag(request, {
      node_speedlimit: node.node_speedlimit,
      sort: node.sort,
      server: node.server,
      custom_config: node.sort === vless ? withSwitches(settings) : settings,
      type: (await readSettings(db, ['app_name'])).text('app_name', 'SSPanel-UIM'),
      version,
    });
  });

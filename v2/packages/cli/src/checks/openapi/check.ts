import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { object, parseJson } from '../../lib/json.ts';
import { out, v2 } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { compareDescriptions } from './compare.ts';
import { describeServer } from './description.ts';

const committed = resolve(v2, 'packages/contract/openapi.json');
const renewed = resolve(out, 'openapi.json');
const folder = resolve(v2, 'apps/api/src/features');

const check: Check = {
  name: 'openapi',
  goal: 'every route names its module and level (or public, or customer), and openapi.json says what the routes say',
  needs: [],
  async run() {
    rmSync(renewed, { force: true });
    const { features, routes, faults, document } = await describeServer();
    const differences = faults.map(({ where, fault }) => `${where} ${fault}`);
    const faulty = new Set(faults.map(({ where }) => where));

    // a folder that is not in the list would never be served, and nobody would notice
    const folders = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory());
    const strays = folders.filter(({ name }) => !features.includes(name)).map(({ name }) => name);
    differences.push(...strays.map((name) => `apps/api/src/features/${name} has no line in features/index.ts`));

    let parts = 0;
    let different = 0;
    if (document) {
      const text = existsSync(committed) ? readFileSync(committed, 'utf8') : '{}';
      const compared = compareDescriptions(object(parseJson(text), 'openapi.json'), document);
      parts = compared.total;
      different = compared.differences.length;
      if (different > 0) {
        const options = { ...(await resolveConfig(committed)), filepath: committed };
        writeFileSync(renewed, await format(JSON.stringify(document), options));
        differences.push('to renew it: cp v2/.out/openapi.json v2/packages/contract/openapi.json');
        differences.push(...compared.differences);
      }
    }
    const total = routes.length + folders.length + parts + (document ? 0 : 1);
    const wrong = faulty.size + strays.length + different;
    return { passed: Math.max(0, total - wrong), total, differences };
  },
};
export default check;

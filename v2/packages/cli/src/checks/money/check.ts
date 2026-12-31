import { exec } from '../../lib/exec.ts';
import { array, object, parseJson, string } from '../../lib/json.ts';
import type { Check } from '../../runner/check.ts';

const check: Check = {
  name: 'money',
  goal: 'nothing named like an amount of money is a floating-point number; use Money from packages/core',
  needs: [],
  heavy: true,
  async run() {
    const { code, stdout, output } = await exec(process.execPath, ['packages/cli/src/checks/money/look.ts']);
    if (code !== 0) throw new Error(`the types could not be read: ${output.slice(-2000)}`);
    const found = object(parseJson(stdout), 'what was found');
    const list = (name: string): string[] => array(found[name], name).map((item) => string(item, name));
    const total = list('files').length;
    return { passed: total - list('wrong').length, total, differences: list('differences') };
  },
};
export default check;

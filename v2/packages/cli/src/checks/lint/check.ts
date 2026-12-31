import { relative } from 'node:path';
import { tool } from '../../lib/exec.ts';
import { array, number, object, parseJson, string } from '../../lib/json.ts';
import { root } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';

const check: Check = {
  name: 'lint',
  goal: 'no file breaks a rule of eslint.config.ts (unawaited promises, any, unchecked casts and more)',
  needs: [],
  heavy: true,
  async run() {
    // the flag lets Node read the TypeScript settings file by itself
    const { code, stdout, output } = await tool('eslint', [
      '--flag=unstable_native_nodejs_ts_config',
      '--format=json',
      '--max-warnings=0',
      '.',
    ]);
    if (code > 1) return { notRun: `eslint failed with exit code ${code}: ${output.slice(0, 2000)}` };
    const differences: string[] = [];
    let passed = 0;
    const files = array(parseJson(stdout), "eslint's output").map((file) => object(file, 'a file'));
    for (const file of files) {
      const path = relative(root, string(file['filePath'], 'filePath'));
      const messages = array(file['messages'], 'messages').map((message) => object(message, 'a message'));
      if (messages.length === 0) passed++;
      for (const message of messages) {
        const line = typeof message['line'] === 'number' ? `:${number(message['line'], 'line')}` : '';
        const rule = typeof message['ruleId'] === 'string' ? ` [${message['ruleId']}]` : '';
        differences.push(`${path}${line} ${string(message['message'], 'message')}${rule}`);
      }
    }
    if (code !== 0 && differences.length === 0) differences.push(`eslint failed with exit code ${code}`);
    return { passed, total: files.length, differences };
  },
};
export default check;

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { exec } from '../../lib/exec.ts';
import { array, number, object, parseJson, string } from '../../lib/json.ts';
import { v2 } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { describeServer } from '../openapi/description.ts';
import { judgeAnswers, type Tried } from './judge.ts';

const check: Check = {
  name: 'api',
  goal: 'the tests get every answer that a route describes at least once, and each one matches its description',
  needs: [],
  async run() {
    const temporary = mkdtempSync(join(tmpdir(), 'panel-answers-'));
    try {
      const file = join(temporary, 'answers.jsonl');
      // the unit check reports the tests themselves; here they only have to ask the routes
      const [{ routes }, { code, output }] = await Promise.all([
        describeServer(),
        exec(resolve(v2, 'node_modules/.bin/vitest'), ['run', 'apps/api/src/features'], {
          env: { PANEL_ANSWERS_FILE: file },
        }),
      ]);
      let lines: string[];
      try {
        lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
      } catch {
        return { notRun: `the tests asked no route anything: ${output.slice(-2000)}` };
      }
      const tried = lines.map((line): Tried => {
        const one = object(parseJson(line), 'an answer');
        return {
          route: string(one['route'], 'route'),
          status: String(number(one['status'], 'status')),
          wrong: array(one['wrong'], 'wrong').map((place) => string(place, 'a place')),
        };
      });
      const { passed, total, differences } = judgeAnswers(routes, tried);
      const failed = code === 0 ? [] : ['a test in apps/api/src/features fails; `panel check unit` says which'];
      return { passed, total, differences: [...differences, ...failed], detail: output };
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  },
};
export default check;

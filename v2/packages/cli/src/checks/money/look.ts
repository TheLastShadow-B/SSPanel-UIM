import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { compilerSettings } from '../../lib/files.ts';
import { root } from '../../lib/paths.ts';
import { floatingMoney } from './scan.ts';

/*
 * A program of its own. The compiler works without a pause, for many seconds on a small machine, and in the
 * program of the checks nothing else could go on meanwhile: a connection that another check opens would time out.
 */
const seen = new Set<string>();
const wrong = new Set<string>();
const differences: string[] = [];
for (const settings of await compilerSettings()) {
  const path = resolve(root, settings);
  const config: unknown = ts.readConfigFile(path, (file) => ts.sys.readFile(file)).config;
  const { fileNames, options } = ts.parseJsonConfigFileContent(config, ts.sys, dirname(path), undefined, path);
  const program = ts.createProgram(fileNames, options);
  const checker = program.getTypeChecker();
  for (const name of fileNames) {
    const file = relative(root, name);
    const source = program.getSourceFile(name);
    if (!source || seen.has(file) || !/^v2\/(apps|packages)\//.test(file)) continue;
    seen.add(file);
    for (const { line, name: money } of floatingMoney(checker, source)) {
      wrong.add(file);
      differences.push(
        `${file}:${line} "${money}" is a number; use Money, a whole number as bigint, or a decimal string`,
      );
    }
  }
}
console.log(JSON.stringify({ files: [...seen], wrong: [...wrong], differences }));

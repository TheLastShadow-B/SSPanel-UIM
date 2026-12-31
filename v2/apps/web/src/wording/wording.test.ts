import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const source = resolve(import.meta.dirname, '..');
/** Attributes whose text people see or hear. */
const spoken = new Set([
  'alt',
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'label',
  'placeholder',
  'title',
]);

/** Text that a component says itself instead of taking it from the wording. */
function ownWords(file: string, text: string): string[] {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const add = (node: ts.Node, words: string): void => {
    found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${words.trim()}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) && /\p{Letter}/u.test(node.text)) add(node, node.text);
    else if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      const attribute = node.parent;
      const isSpoken = ts.isJsxAttribute(attribute) && spoken.has(attribute.name.getText());
      if (/\p{Script=Han}/u.test(node.text) || (isSpoken && node.text !== '')) add(node, node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe('the wording', () => {
  it('is nowhere but in the wording files', () => {
    const files = globSync('**/*.{ts,tsx}', { cwd: source }).filter(
      (file) => !/(?:^|\/)wording\//.test(file) && !file.endsWith('.test.ts'),
    );
    expect(files.length).toBeGreaterThan(40);
    expect(files.flatMap((file) => ownWords(file, readFileSync(resolve(source, file), 'utf8')))).toEqual([]);
  });

  it('is found when a component has some', () => {
    const text = 'const A = () => <p title="Name">Hello {`名称 ${1}`} <b>{"ok"}</b></p>;';
    expect(ownWords('a.tsx', text)).toEqual(['a.tsx:1 Name', 'a.tsx:1 Hello', 'a.tsx:1 名称']);
  });
});

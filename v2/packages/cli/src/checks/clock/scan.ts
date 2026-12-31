import ts from 'typescript';

const message = 'take the time from the injected clock (packages/core/src/clock)';

/** Uses of the global Date that do not read the system's time. */
function isHarmlessDate(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isNewExpression(parent) && parent.expression === node) {
    const first = parent.arguments?.[0];
    return first !== undefined && !ts.isSpreadElement(first);
  }
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
    return parent.name.text === 'UTC' || parent.name.text === 'parse';
  }
  return ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword;
}

/** A name that is only a label here: obj.Date, { Date: … }, or part of a type. */
function isLabel(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent)) {
    const owner = parent.expression;
    return (
      parent.name === node && !(ts.isIdentifier(owner) && (owner.text === 'globalThis' || owner.text === 'global'))
    );
  }
  if (ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) {
    return parent.name === node;
  }
  return ts.isPartOfTypeNode(node) || ts.isTypeReferenceNode(parent) || ts.isQualifiedName(parent);
}

/**
 * The lines on which this code reads the system's time. `Date` may be used only in the few ways that do
 * not, and the other sources of time not at all, so a renamed or stored `Date` is found as well.
 */
export function readsSystemTime(file: string, text: string): { line: number; message: string }[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: { line: number; message: string }[] = [];
  const report = (node: ts.Node, what: string): void => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    found.push({ line: line + 1, message: `${what}: ${message}` });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !isLabel(node)) {
      if (node.text === 'Date' && !isHarmlessDate(node)) report(node, 'Date gives the system time here');
      if (node.text === 'performance') report(node, 'performance reads the system time');
      if (node.text === 'Temporal' && ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === 'Now') {
        report(node, 'Temporal.Now reads the system time');
      }
    }
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'hrtime')
      report(node, 'hrtime reads the system time');
    if (ts.isStringLiteral(node) && /^(node:)?perf_hooks$/.test(node.text))
      report(node, 'perf_hooks reads the system time');
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

import ts from 'typescript';

const moneyWords = new Set(
  (
    'money amount price balance fee cost revenue income earning turnover payout payment refund commission rebate ' +
    'subtotal cent cents fen yuan'
  ).split(' '),
);

/** Whether the last word of a name is a word for money: `refundAmount` and `unit_price` are, `priceCount` is not. */
export function isMoneyName(name: string): boolean {
  const last = name
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .at(-1)
    ?.toLowerCase();
  return last !== undefined && (moneyWords.has(last) || moneyWords.has(last.replace(/s$/, '')));
}

function holdsNumber(checker: ts.TypeChecker, type: ts.Type): boolean {
  if (type.isUnion()) return type.types.some((part) => holdsNumber(checker, part));
  if ((type.flags & ts.TypeFlags.NumberLike) !== 0) return true;
  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    return element !== undefined && holdsNumber(checker, element);
  }
  return type.getCallSignatures().some((signature) => holdsNumber(checker, signature.getReturnType()));
}

/** Every kind of declaration that gives a value its name. */
const givesName = (node: ts.Node): node is ts.Node & { readonly name: ts.Node } =>
  ts.isVariableDeclaration(node) ||
  ts.isParameter(node) ||
  ts.isBindingElement(node) ||
  ts.isPropertySignature(node) ||
  ts.isPropertyDeclaration(node) ||
  ts.isPropertyAssignment(node) ||
  ts.isShorthandPropertyAssignment(node) ||
  ts.isMethodSignature(node) ||
  ts.isMethodDeclaration(node) ||
  ts.isAccessor(node) ||
  (ts.isFunctionDeclaration(node) && node.name !== undefined);

/** The names in this file that stand for money and have the type `number`, or give one back. */
export function floatingMoney(checker: ts.TypeChecker, source: ts.SourceFile): { line: number; name: string }[] {
  const found: { line: number; name: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (givesName(node)) {
      const { name } = node;
      if ((ts.isIdentifier(name) || ts.isStringLiteral(name)) && isMoneyName(name.text)) {
        if (holdsNumber(checker, checker.getTypeAtLocation(name))) {
          found.push({ line: source.getLineAndCharacterOfPosition(name.getStart(source)).line + 1, name: name.text });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

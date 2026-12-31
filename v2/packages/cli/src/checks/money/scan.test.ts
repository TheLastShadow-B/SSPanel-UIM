import ts from 'typescript';
import { expect, test } from 'vitest';
import { floatingMoney, isMoneyName } from './scan.ts';

test.each(['price', 'totalPrice', 'refund_amount', 'userBalance', 'PRICE', 'prices', 'balances', 'priceInCents'])(
  '"%s" is a name for money',
  (name) => {
    expect(isMoneyName(name)).toBe(true);
  },
);

test.each(['priceCount', 'pricedAt', 'coffee', 'total', 'trafficRate', ''])('"%s" is not', (name) => {
  expect(isMoneyName(name)).toBe(false);
});

function scan(code: string): string[] {
  const file = '/example.ts';
  const options: ts.CompilerOptions = { strict: true, target: ts.ScriptTarget.ESNext, types: [] };
  const host = ts.createCompilerHost(options);
  const readFile = host.getSourceFile.bind(host);
  host.getSourceFile = (name, target) =>
    name === file ? ts.createSourceFile(name, code, target, true) : readFile(name, target);
  const program = ts.createProgram([file], options, host);
  const source = program.getSourceFile(file);
  if (!source) throw new Error('the example was not read');
  return floatingMoney(program.getTypeChecker(), source).map(({ line, name }) => `${line} ${name}`);
}

test('finds money that is a number, wherever the name is given', () => {
  const code = `
    const price = 1.5;
    interface Order { amount: number; fee?: number; refunds: number[] }
    function totalPrice() { return 2; }
    function pay(balance: number | null) { return { cost: 1, balance }; }
    class Plan { price = 3; get fee() { return 1; } }
    const { amount } = { amount: 4 };`;
  expect(scan(code)).toEqual([
    '2 price',
    '3 amount',
    '3 fee',
    '3 refunds',
    '4 totalPrice',
    '5 balance',
    '5 cost',
    '5 balance',
    '6 price',
    '6 fee',
    '7 amount',
    '7 amount',
  ]);
});

test('accepts text, whole numbers as bigint, objects, and numbers with other names', () => {
  const code = `
    interface Order { amount: string; fee: bigint; price: { minor: bigint }; days: number; priceCount: number }
    const cost = '1.50';`;
  expect(scan(code)).toEqual([]);
});

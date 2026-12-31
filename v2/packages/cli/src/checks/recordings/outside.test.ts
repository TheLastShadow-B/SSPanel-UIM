import { expect, test } from 'vitest';
import { outside, written } from './outside.ts';

const found = (text: string): string[] => outside(text).map(({ line, what }) => `${line} ${what}`);

test('what belongs to the documentation is nobody’s', () => {
  expect(
    found('header Host: panel.example.com\n> "ip":"192.0.2.1", 2001:db8::10, 3fff:0:41:1::1, files-7.example.net, fe80::1'),
  ).toEqual([]);
  expect(found('clock 1772328600 = 2026-03-01T09:30:00+08:00\n<link href="/theme/cafe/app.css?v=1">')).toEqual([]);
});

test('names and addresses of real machines are found', () => {
  // put together here, so that this file does not hold them itself
  const name = ['panel', 'somebody', 'net'].join('.');
  expect(found(`ok\nheader Host: ${name}`)).toEqual(['2 a name that is not made up']);
  expect(found(`> "server":"${['a', 'example', 'com', 'org'].join('.')}"`)).toEqual(['1 a name that is not made up']);
  expect(found(`+ ip = ${['2a00', '1', '', '7'].join(':')}`)).toEqual(['1 a public IPv6 address']);
  expect(found(`+ ip = ${[8, 8, 4, 4].join('.')}`)).toEqual(['1 a public IPv4 address']);
});

test('what stands in the old texts is accepted exactly as it stands there', () => {
  const [name, address, six] = [
    ['rules', 'somebody', 'net'].join('.'),
    [8, 8, 8, 8].join('.'),
    ['2a00', '1', '', '7'].join(':'),
  ];
  const accepted = written(`'https://${name}/list', '${address}', '[${six}]'`);
  const count = (text: string): number => outside(text, accepted).length;
  expect(count(`- https://${name}/another\n- ${address}\n- '${six}'`)).toBe(0);
  expect(count(`- https://more.${name}/list`)).toBe(1);
  expect(count(`- https://${name}.org/list`)).toBe(1);
  expect(count(`- ${address}0`)).toBe(1);
  expect(count(`- '${six}7'`)).toBe(1);
});

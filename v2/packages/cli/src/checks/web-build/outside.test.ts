import { describe, expect, it } from 'vitest';
import { outsideAddresses } from './outside.ts';

describe('addresses of other servers', () => {
  it.each([
    ['<img src="https://cdn.example.com/icon.svg">', 'cdn.example.com'],
    ['<script src=//cdn.example.com/a.js></script>', 'cdn.example.com'],
    ['@import"//fonts.example.com/css";', 'fonts.example.com'],
    ['a{background:url(//cdn.example.com/a.png)}', 'cdn.example.com'],
    ['fetch(`https://api.example.com/x`)', 'api.example.com'],
    ['new WebSocket("wss://live.example.com")', 'live.example.com'],
  ])('finds the one in %s', (text, host) => {
    expect(outsideAddresses(text)).toEqual([host]);
  });

  it('leaves names, comments and own addresses alone', () => {
    const text = 'createElementNS("http://www.w3.org/2000/svg"); // see below\nimport("/assets/a.js"); a//b.com';
    expect(outsideAddresses(text)).toEqual([]);
  });
});

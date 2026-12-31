import { describe, expect, it } from 'vitest';
import { isHeadingFor } from './triangle.ts';

const right = { left: 200, right: 360, top: 90, bottom: 210 };
const from = { x: 100, y: 100 };

describe('the way to a submenu', () => {
  it('is any way that ends on the edge facing the pointer', () => {
    expect(isHeadingFor({ x: 110, y: 100 }, from, right)).toBe(true);
    expect(isHeadingFor({ x: 110, y: 110 }, from, right)).toBe(true);
    expect(isHeadingFor({ x: 190, y: 190 }, from, right)).toBe(true);
  });

  it('is not one past its corners, straight down, or back', () => {
    expect(isHeadingFor({ x: 104, y: 120 }, from, right)).toBe(false);
    expect(isHeadingFor({ x: 110, y: 90 }, from, right)).toBe(false);
    expect(isHeadingFor({ x: 100, y: 108 }, from, right)).toBe(false);
    expect(isHeadingFor({ x: 90, y: 100 }, from, right)).toBe(false);
  });

  it('is the same for a submenu that opened to the left', () => {
    const left = { left: 0, right: 60, top: 90, bottom: 210 };
    expect(isHeadingFor({ x: 90, y: 108 }, from, left)).toBe(true);
    expect(isHeadingFor({ x: 110, y: 100 }, from, left)).toBe(false);
  });
});

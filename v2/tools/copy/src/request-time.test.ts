import { newRequestId } from '@panel/api/src/log/request-id.ts';
import { fixedClock } from '@panel/core';
import { expect, test } from 'vitest';
import { timeOfRequest } from './request-time.ts';

test('the time that the program had when it made the id', () => {
  const time = new Date('2031-12-31T23:59:58.123Z');
  expect(timeOfRequest(newRequestId(fixedClock(time)))).toEqual(time);
  expect(() => timeOfRequest('')).toThrow('no request id');
});

import { expect, test } from 'vitest';
import { nodeProblem, nodeState, type NodeCondition } from './node-state.ts';

const now = 1_800_000_000;

test.each([
  [0, 'online'],
  [179, 'online'],
  [180, 'late'],
  [599, 'late'],
  [600, 'offline'],
  // the clock of the node does not matter, but the panel may have been set back
  [-30, 'online'],
  [now - 1, 'offline'],
] as const)('a node that checked in %i seconds ago is %s', (ago, state) => {
  expect(nodeState(now - ago, now)).toBe(state);
});

test('a node that never checked in is neither', () => {
  expect(nodeState(0, now)).toBe('never');
});

const fine: NodeCondition = {
  visible: true,
  state: 'online',
  usedBytes: 5n,
  limitBytes: 0n,
  carriers: ['ok', 'ok'],
  isUnmeasured: false,
};
const allWrong: NodeCondition = {
  ...fine,
  state: 'offline',
  limitBytes: 5n,
  carriers: ['slow', 'down', 'unknown'],
  isUnmeasured: true,
};

test('of several problems the worst one counts', () => {
  expect(nodeProblem(fine)).toBeUndefined();
  expect(nodeProblem(allWrong)).toBe('offline');
  expect(nodeProblem({ ...allWrong, state: 'late' })).toBe('late');
  expect(nodeProblem({ ...allWrong, state: 'online' })).toBe('out_of_traffic');
  expect(nodeProblem({ ...allWrong, state: 'online', limitBytes: 6n })).toBe('carrier_down');
  expect(nodeProblem({ ...fine, carriers: ['ok', 'slow'], isUnmeasured: true })).toBe('carrier_slow');
  expect(nodeProblem({ ...fine, carriers: ['unknown', 'unknown'], isUnmeasured: true })).toBe('not_measured');
  expect(nodeProblem({ ...fine, carriers: ['ok', 'slow'] })).toBe('carrier_slow');
});

test('what is not known or not tested about a carrier is no problem', () => {
  expect(nodeProblem({ ...fine, carriers: ['unknown', 'not_tested'] })).toBeUndefined();
});

test('a node that is hidden or was never there needs nobody', () => {
  expect(nodeProblem({ ...allWrong, visible: false })).toBeUndefined();
  expect(nodeProblem({ ...allWrong, state: 'never' })).toBeUndefined();
});

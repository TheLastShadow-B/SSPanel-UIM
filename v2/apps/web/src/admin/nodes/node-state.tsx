import { StateBadge, type State } from '../../components/state-badge.tsx';
import { useWording } from '../wording/index.ts';
import { carriersWith, conditionOf, type Condition, type Node } from './condition.ts';

const looks: Record<Condition, State> = {
  offline: 'down',
  late: 'slow',
  out_of_traffic: 'trouble',
  carrier_down: 'trouble',
  carrier_slow: 'trouble',
  not_measured: 'trouble',
  online: 'normal',
  never: 'unknown',
  awaited: 'waiting',
  hidden: 'hidden',
  gone: 'unknown',
};

/** How a node is, in one word: its problem when it has one, and its state when it has none. */
export function NodeState({ node }: { readonly node: Node }) {
  const words = useWording().nodes;
  const condition = conditionOf(node);
  let word: string;
  if (condition === 'carrier_down' || condition === 'carrier_slow') {
    const isDown = condition === 'carrier_down';
    const [only, ...others] = carriersWith(node, isDown ? 'down' : 'slow');
    const who = only === undefined || others.length > 0 ? words.severalCarriers : words.carriers[only];
    word = `${who}${isDown ? words.carrierDown : words.carrierSlow}`;
  } else word = words.conditions[condition];
  return <StateBadge state={looks[condition]} word={word} />;
}

import { useWording } from '../wording/index.ts';
import { CheckIn } from './freshness.tsx';
import type { Outage } from './outage.ts';

/** Says that many nodes stopped together, and what that means. It is read out with the news, and not each time it changes. */
export function OutageNote({ outage: { count, lastCheckIn } }: { readonly outage: Outage }) {
  const words = useWording().nodes.outage;
  return (
    // when it takes two lines, it breaks between what happened and why
    <p className="text-sm font-medium">
      <span className="inline-block">
        {words.who(count)}
        {/* a finger can press it, and the line is no higher for that */}
        <span className="-my-3 inline-flex px-1">
          <CheckIn time={lastCheckIn} />
        </span>
        {words.what}
      </span>
      <span className="inline-block">{words.why}</span>
    </p>
  );
}

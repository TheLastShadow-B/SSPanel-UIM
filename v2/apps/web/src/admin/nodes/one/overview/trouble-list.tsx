import type { ReactNode } from 'react';
import { isSignedOut } from '../../../../api/ask-again.ts';
import { amountOf } from '../../../../components/bytes.ts';
import { problemText } from '../../../../components/problem-text.ts';
import { endText, lengthText, spanText, whenText } from '../../../../components/time.ts';
import { useNow } from '../../../../components/use-now.ts';
import { useComponentWording, type ComponentWording } from '../../../../components/wording.ts';
import { Button } from '../../../../ui/button.tsx';
import { FieldError } from '../../../../ui/field.tsx';
import { useWording, type Wording } from '../../../wording/index.ts';
import { conditionOf, type Node } from '../../condition.ts';
import { Answer } from '../answer.tsx';
import type { Connectivity } from '../answers.ts';
import type { PartProps } from '../part.ts';
import { troublesOf, type Trouble } from './troubles.ts';

type Words = Wording['nodes'];

/** So many of those that are over are shown. All of them are in the connectivity. */
const mostShown = 5;

/** "03:10 to 04:40, China Unicom down, 90 minutes", or "03:10 on, China Unicom down, not measured after 04:40". */
export function troubleText(
  { what, from, isFromBefore, to, isEndKnown }: Trouble,
  now: number,
  words: Words,
  wording: ComponentWording,
): string {
  const { troubles } = words.overview;
  const name =
    typeof what === 'string'
      ? words.conditions[what]
      : `${words.carriers[what.carrier]}${what.state === 'down' ? words.carrierDown : words.carrierSlow}`;
  if (from === null) return name;
  const begin = whenText(from, now, wording);
  if (to !== null && !isEndKnown) {
    const last = endText(from, to, now, wording);
    if (isFromBefore) return troubles.lastSeenFromBefore(begin, name, last);
    return from === to ? troubles.seenOnce(begin, name) : troubles.lastSeen(begin, name, last);
  }
  const length = (to === null ? now : Date.parse(to)) - Date.parse(from);
  const took = lengthText(length, wording);
  if (to !== null) {
    const span = spanText(from, to, now, wording);
    return isFromBefore ? troubles.overFromBefore(span, name, took) : troubles.over(span, name, took);
  }
  return isFromBefore ? troubles.sinceBefore(begin, name, took) : troubles.since(begin, name, took);
}

/** What stands first when there is more to say than since when something is so, or nothing is wrong. */
function sentenceOf(node: Node, limit: number | null, day: Connectivity | undefined, words: Words): string | undefined {
  switch (conditionOf(node)) {
    case 'hidden':
      return words.open.hidden;
    case 'never':
      return words.open.never;
    case 'out_of_traffic':
      return words.open.usedUp(amountOf(node.traffic.used_bytes), limit === null ? words.noLimit : amountOf(limit));
    case 'online':
      return words.open.fine;
    case 'not_measured':
      return day?.last_measured === null ? words.open.notMeasured : undefined;
    case 'gone':
    case 'offline':
    case 'late':
    case 'awaited':
    case 'carrier_down':
    case 'carrier_slow':
      return undefined;
  }
}

/** What goes on stands out, what is over steps back, and of what nobody saw the end neither is true. */
const lookOf = ({ to, isEndKnown }: Trouble): string | undefined =>
  to === null ? 'font-medium' : isEndKnown ? 'text-muted-foreground' : undefined;

/** One sentence below the other. */
export const Sentences = ({ name, children }: { readonly name: string; readonly children: ReactNode }) => (
  <ul aria-label={name} className="flex flex-col gap-3 text-balance break-keep wrap-anywhere">
    {children}
  </ul>
);

/** A sentence for each trouble, in the order in which they are given. */
export function Troubles({ all }: { readonly all: readonly Trouble[] }) {
  const words = useWording().nodes;
  const wording = useComponentWording();
  const now = useNow(1000);
  if (all.length === 0) return null;
  return (
    <Sentences name={words.overview.troubles.name}>
      {all.map((trouble, index) => (
        <li key={index} className={lookOf(trouble)}>
          {troubleText(trouble, now, words, wording)}
        </li>
      ))}
    </Sentences>
  );
}

/** What is wrong with the node, since when, and what was wrong in the last 24 hours. */
export function TroubleList({
  node,
  limit,
  connectivity,
  show,
}: Pick<PartProps, 'node' | 'connectivity' | 'show'> & {
  /** Of its traffic, in bytes, as the rest of the page has it. */
  readonly limit: number | null;
}) {
  const words = useWording().nodes;
  const wording = useComponentWording();
  const day = connectivity.data?.value;
  const sentence = sentenceOf(node, limit, day, words);
  const all = troublesOf(node, day);
  const over = all.filter(({ to }) => to !== null);
  const shown = all.slice(0, all.length - over.length + mostShown);
  return (
    <div className="flex flex-col gap-3">
      {sentence !== undefined && <p>{sentence}</p>}
      <Troubles all={shown} />
      {over.length > mostShown && (
        <Button
          variant="link"
          className="-my-2 w-fit px-0"
          onClick={() => {
            show('connectivity');
          }}
        >
          {words.overview.troubles.all(over.length)}
        </Button>
      )}
      <Answer
        to={connectivity}
        rows={1}
        failed={(error, retry) => (
          <FieldError>
            {wording.failed(words.overview.troubles.failed)}
            {isSignedOut(error) ? wording.signIn.over : problemText(error, wording)}
            <Button variant="link" className="-my-2 h-10 px-2" onClick={retry}>
              {isSignedOut(error) ? wording.signIn.again : wording.retry}
            </Button>
          </FieldError>
        )}
      >
        {() => null}
      </Answer>
    </div>
  );
}

import type { ReactNode } from 'react';
import { amountOf } from '../../../../components/bytes.ts';
import { useWording, type Wording } from '../../../wording/index.ts';
import { carrierNames } from '../../answers.ts';
import { carrierText, countries } from '../../columns.tsx';
import type { Node } from '../../condition.ts';
import { CheckIn } from '../../freshness.tsx';
import { Answer } from '../answer.tsx';
import type { WholeNode } from '../answers.ts';
import type { PartProps } from '../part.ts';
import { rateText } from './rate.ts';
import { TroubleList } from './trouble-list.tsx';

type Words = Wording['nodes'];

/** What is wrong with a node, how it is used, and for whom it is at what price. */
export function Overview({ node, whole, connectivity, show }: PartProps) {
  const words = useWording().nodes;
  // somebody may have changed it since the list was read
  const limit = (whole.data?.value ?? node).traffic.limit_bytes;
  return (
    <div className="flex flex-col gap-6">
      <TroubleList node={node} limit={limit} connectivity={connectivity} show={show} />
      <Use node={node} limit={limit} words={words} />
      <Answer to={whole} rows={4} failed={words.overview.failed}>
        {(value) => <Terms node={value} words={words} />}
      </Answer>
    </div>
  );
}

/** No wider than the eye gets from a name to its value. */
const Facts = ({ children }: { readonly children: ReactNode }) => (
  <dl className="flex max-w-120 flex-col">{children}</dl>
);

/** One value with its name. */
const Fact = ({ name, children }: { readonly name: string; readonly children: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-6 py-2">
    <dt className="shrink-0 text-muted-foreground">{name}</dt>
    <dd className="min-w-0 text-right break-keep wrap-anywhere tabular-nums">{children}</dd>
  </div>
);

/** What changes all the time. It is there as soon as the list is. */
function Use({ node, limit, words }: { readonly node: Node; readonly limit: number | null; readonly words: Words }) {
  const { overview, columns } = words;
  const { status, traffic, carriers, visible } = node;
  const isTested = carrierNames.some((name) => carriers[name].state !== 'not_tested');
  return (
    <Facts>
      <Fact name={overview.lastCheckIn}>
        {status.last_check_in === null ? (
          overview.never
        ) : (
          // it is taller than its row, as a finger needs it, and the row is like the others
          <span className="inline-flex h-5 items-center">
            <CheckIn time={status.last_check_in} />
          </span>
        )}
      </Fact>
      <Fact name={columns.users}>{words.users(status.users_online)}</Fact>
      <Fact name={columns.traffic}>{amountOf(traffic.used_bytes)}</Fact>
      <Fact name={columns.limit}>{limit === null ? words.noLimit : amountOf(limit)}</Fact>
      {/* what was measured before a node was hidden says nothing about it now */}
      {visible && !isTested && <Fact name={overview.carriers}>{words.notTested}</Fact>}
      {visible &&
        isTested &&
        carrierNames.map((name) => (
          <Fact key={name} name={words.carriers[name]}>
            {carriers[name].state === 'slow' && carriers[name].latency_ms !== null && `${words.carrierSlow} `}
            {carrierText(carriers[name], words)}
          </Fact>
        ))}
    </Facts>
  );
}

/** Of the longest month. Billing looks for the nodes that have the day of today, so a later one never comes. */
const lastDay = 31;

function resetText(day: number | null, { noReset, resetOn, resetNever }: Words['overview']): string {
  if (day === null) return noReset;
  return day > lastDay ? resetNever(day) : resetOn(day);
}

/** What only the operator changes: for whom the node is, and what it costs them. */
function Terms({ node, words }: { readonly node: WholeNode; readonly words: Words }) {
  const { overview, filters } = words;
  const { traffic, speed_limit_mbps: speed, level, group, country, country_source, protocol, address } = node;
  const rate = rateText(node.rate, overview);
  return (
    <Facts>
      <Fact name={overview.reset}>{resetText(traffic.reset_day, overview)}</Fact>
      <Fact name={overview.rate.name}>
        {rate.value}
        {rate.more !== null && <span className="block">{rate.more}</span>}
      </Fact>
      <Fact name={overview.speed}>{speed === null ? words.noLimit : overview.speedOf(speed)}</Fact>
      <Fact name={filters.level}>{level}</Fact>
      <Fact name={filters.group}>{group === 0 ? overview.everyGroup : group}</Fact>
      <Fact name={filters.country}>
        {country === null || country_source === null
          ? filters.noCountry
          : overview.countryOf(countries.of(country) ?? country, country_source)}
      </Fact>
      <Fact name={filters.protocol}>
        {protocol === 'unknown' ? overview.unknownProtocol(node.protocol_number) : filters.protocols[protocol]}
      </Fact>
      <Fact name={overview.address}>{address.trim() === '' ? overview.noAddress : <bdi>{address}</bdi>}</Fact>
    </Facts>
  );
}

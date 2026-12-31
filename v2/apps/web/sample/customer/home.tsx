import { Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import ChevronDown from 'reicon-react/icons/ChevronDown';
import { Icon } from '../../src/components/icon.tsx';
import { Meter } from '../../src/components/meter.tsx';
import { StateBadge, type State } from '../../src/components/state-badge.tsx';
import { PageHeader } from '../../src/shell/page-header.tsx';
import { Button } from '../../src/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../src/ui/dropdown-menu.tsx';

/** What needs attention stands first. */
const regions: readonly { name: string; state: State; word: string; time: number }[] = [
  { name: '台湾', state: 'slow', word: '缓慢', time: 240 },
  { name: '香港', state: 'normal', word: '正常', time: 36 },
  { name: '日本', state: 'normal', word: '正常', time: 82 },
  { name: '美国', state: 'normal', word: '正常', time: 160 },
];

function Block({
  title,
  side,
  place = '',
  children,
}: {
  title: string;
  side?: ReactNode;
  place?: string;
  children: ReactNode;
}) {
  return (
    <section className={`reveal-area ${place}`}>
      <div className="mb-4 flex h-11 items-center justify-between gap-4">
        <h2 className="text-lg font-bold">{title}</h2>
        {side}
      </div>
      {children}
    </section>
  );
}

function Carrier() {
  const [carrier, setCarrier] = useState('中国移动');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" className="-mr-2 pr-2 pl-4 text-muted-foreground" />}>
        {carrier}
        <Icon of={ChevronDown} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={carrier}
          onValueChange={(next: string) => {
            setCarrier(next);
          }}
        >
          {['中国电信', '中国联通', '中国移动'].map((name) => (
            <DropdownMenuRadioItem key={name} value={name}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const link =
  'inline-flex min-h-11 items-center rounded-sm text-base font-medium text-primary underline-offset-4 hover:underline';

/** The customer's home as it was drawn in the design, with made-up data. */
export function Page() {
  return (
    <>
      <PageHeader title="首页" namedByMenu />
      <div className="grid items-start gap-x-24 gap-y-12 lg:grid-cols-2 lg:gap-y-16">
        <Block title="标准套餐" side={<StateBadge state="normal" word="有效" />}>
          <p className="mb-3 flex items-baseline justify-between gap-4">
            <span className="text-lg font-bold text-primary tabular-nums">剩余 312 GB</span>
            <span className="text-muted-foreground tabular-nums">共 500 GB</span>
          </p>
          <Meter label="剩余流量" text="剩余 312 GB，共 500 GB" value={312} max={500} />
          <p className="mt-3 text-muted-foreground">1 月 14 日重置，流量够用</p>
          <div className="mt-8 flex flex-col gap-2 lg:flex-row">
            <Button size="lg">连接这台设备</Button>
            <Button variant="ghost" size="lg" className="reveal">
              其他设备
            </Button>
          </div>
        </Block>
        <Block title="线路" place="lg:col-start-2 lg:row-span-2 lg:row-start-1" side={<Carrier />}>
          <ul>
            {regions.map(({ name, state, word, time }) => (
              <li key={name} className="flex h-13 items-center gap-4">
                <span className="flex-1 font-medium">{name}</span>
                <StateBadge state={state} word={word} />
                <span className="w-16 text-right text-muted-foreground tabular-nums">{time} ms</span>
              </li>
            ))}
          </ul>
          <Link to="/lines" className={link}>
            查看全部
          </Link>
        </Block>
        <Block
          title="下次付款"
          side={
            <Link to="/billing" className={link}>
              管理
            </Link>
          }
        >
          <p className="flex items-center justify-between gap-4">
            <span className="font-medium">1 月 14 日</span>
            <span className="text-muted-foreground tabular-nums">银行卡，30 元</span>
          </p>
        </Block>
      </div>
    </>
  );
}

import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Meter } from '../../src/components/meter.tsx';
import { StateBadge, type State } from '../../src/components/state-badge.tsx';
import { PageHeader } from '../../src/shell/page-header.tsx';
import { Button } from '../../src/ui/button.tsx';

const regions: readonly { name: string; state: State; word: string; time: number }[] = [
  { name: '香港', state: 'normal', word: '正常', time: 36 },
  { name: '日本', state: 'normal', word: '正常', time: 82 },
  { name: '台湾', state: 'slow', word: '缓慢', time: 240 },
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
    <section className={`rounded-xl border p-4 lg:p-5 ${place}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {side}
      </div>
      {children}
    </section>
  );
}

const more = 'inline-flex min-h-6 items-center text-sm underline underline-offset-4 pointer-coarse:min-h-11';

/** The customer's home as it was drawn in the design, with made-up data. */
export function Page() {
  return (
    <>
      <PageHeader title="首页" />
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <Block title="标准套餐" side={<StateBadge state="normal" word="有效" />}>
          <p className="mb-3">
            <span className="text-2xl font-semibold tabular-nums">312 GB</span>
            <span className="text-muted-foreground"> 剩余，共 500 GB</span>
          </p>
          <Meter label="剩余流量" text="剩余 312 GB，共 500 GB" value={312} max={500} />
          <p className="mt-3 text-sm text-muted-foreground">1 月 14 日重置。按现在的用量，可以用到那一天。</p>
          <div className="mt-5 flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
            <Button size="lg" className="lg:w-auto">
              连接这台设备
            </Button>
            <Link to="/help" className={`${more} justify-center`}>
              其他设备
            </Link>
          </div>
        </Block>
        <Block
          title="线路"
          place="lg:col-start-2 lg:row-span-2 lg:row-start-1"
          side={<span className="text-sm text-muted-foreground">中国移动</span>}
        >
          <ul className="flex flex-col divide-y">
            {regions.map(({ name, state, word, time }) => (
              <li key={name} className="grid h-11 grid-cols-[1fr_auto_4.5rem] items-center gap-2 text-sm">
                <span>{name}</span>
                <StateBadge state={state} word={word} />
                <span className="text-right text-muted-foreground tabular-nums">{time} ms</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>1 分钟前测量</span>
            <Link to="/lines" className={`${more} text-foreground`}>
              查看全部
            </Link>
          </div>
        </Block>
        <Block
          title="下次付款"
          side={
            <Link to="/billing" className={more}>
              管理
            </Link>
          }
        >
          <p className="text-sm">1 月 14 日从你的银行卡扣款 30 元。</p>
        </Block>
      </div>
    </>
  );
}

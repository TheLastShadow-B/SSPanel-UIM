import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import type { Column, Filter } from '../../src/components/data-table/column.ts';
import { DataTable } from '../../src/components/data-table/data-table.tsx';
import { rulesOf, useListAddress, useOpenItem } from '../../src/components/data-table/use-list-address.ts';
import { StateBadge } from '../../src/components/state-badge.tsx';
import { useMessages } from '../../src/components/toaster.tsx';
import { PageHeader } from '../../src/shell/page-header.tsx';
import { Button } from '../../src/ui/button.tsx';
import { countryNames, makeNodes, stateOf, wait, type Node } from '../shared/fake.ts';
import { NodePanel } from './node-panel.tsx';

const time = (id: 'telecom' | 'unicom' | 'mobile', header: string): Column<Node> => ({
  id,
  header,
  value: (node) => node[id],
  cell: (node) => (node[id] === null ? '没有数据' : `${node[id]} ms`),
  numeric: true,
  sortable: true,
  fromWidth: 720,
});

const columns: readonly Column<Node>[] = [
  { id: 'name', header: '名称', value: (node) => node.name, sortable: true, phone: 'title' },
  {
    id: 'state',
    header: '状态',
    value: (node) => stateOf[node.state].order,
    searchText: (node) => stateOf[node.state].word,
    cell: (node) => <StateBadge state={stateOf[node.state].state} word={stateOf[node.state].word} />,
    sortable: true,
    phone: 'state',
  },
  {
    id: 'country',
    header: '地区',
    value: (node) => countryNames[node.country],
    phone: 'detail',
    fromWidth: 880,
  },
  time('telecom', '电信'),
  time('unicom', '联通'),
  {
    ...time('mobile', '移动'),
    phone: 'detail',
    phoneText: (node) => (node.mobile === null ? null : `移动 ${node.mobile} ms`),
  },
  {
    id: 'users',
    header: '人数',
    value: (node) => node.users,
    numeric: true,
    sortable: true,
    phone: 'detail',
    phoneText: (node) => `${node.users} 人`,
  },
];
const filters: readonly Filter<Node>[] = [
  {
    id: 'state',
    label: '状态',
    value: (node) => node.state,
    options: [
      { value: 'offline', label: '离线' },
      { value: 'late', label: '延迟' },
      { value: 'online', label: '在线' },
    ],
  },
  {
    id: 'country',
    label: '地区',
    value: (node) => node.country,
    options: Object.entries(countryNames).map(([value, label]) => ({ value, label })),
  },
];
const rules = rulesOf(columns, filters);

function Nodes({ count }: { readonly count: number }) {
  const [nodes] = useState(() => makeNodes(count).sort((a, b) => stateOf[a.state].order - stateOf[b.state].order));
  const [list, setList] = useListAddress(rules);
  const { openId, open } = useOpenItem();
  const messages = useMessages();
  const current = nodes.find((node) => node.id === openId);
  const states = (state: Node['state']): number => nodes.filter((node) => node.state === state).length;
  return (
    <div className="flex">
      <div className="min-w-0 flex-1">
        <PageHeader
          title="节点"
          summary={`${states('online')} 个在线，${states('late')} 个延迟，${states('offline')} 个离线`}
          action={
            <Button>
              <PlusIcon aria-hidden />
              添加节点
            </Button>
          }
        />
        <DataTable
          name="节点"
          load={{ state: 'ready', rows: nodes }}
          columns={columns}
          filters={filters}
          rowId={(node) => node.id}
          rowName={(node) => node.name}
          list={list}
          onListChange={setList}
          openId={openId}
          onOpen={(node) => {
            open(node.id);
          }}
          selectionActions={(chosen, clear) => (
            <Button
              variant="outline"
              onClick={() => {
                messages.undoable(`已隐藏 ${chosen.length} 个节点`, () => wait(300));
                clear();
              }}
            >
              隐藏
            </Button>
          )}
          empty={{ title: '还没有节点', help: '添加第一个节点后，客户就能连接了。' }}
          failedTitle="节点没有加载成功"
        />
      </div>
      <NodePanel
        node={current}
        onClose={() => {
          open(null);
        }}
      />
    </div>
  );
}

export const Page = () => <Nodes count={24} />;
export const Many = () => <Nodes count={10_000} />;

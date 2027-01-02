import { useState } from 'react';
import Plus from 'reicon-react/icons/Plus';
import type { Column, Filter } from '../../src/components/data-table/column.ts';
import { DataTable } from '../../src/components/data-table/data-table.tsx';
import { rulesOf, useListAddress, useOpenItem } from '../../src/components/data-table/use-list-address.ts';
import { Icon } from '../../src/components/icon.tsx';
import { StateBadge } from '../../src/components/state-badge.tsx';
import { Submenu } from '../../src/components/submenu.tsx';
import { useMessages } from '../../src/components/toaster.tsx';
import { PageHeader } from '../../src/shell/page-header.tsx';
import { Button } from '../../src/ui/button.tsx';
import { DropdownMenuItem } from '../../src/ui/dropdown-menu.tsx';
import { countryNames, makeNodes, stateOf, wait, type Node } from '../shared/fake.ts';
import { NodePanel } from './node-panel.tsx';

const time = (id: 'telecom' | 'unicom' | 'mobile', header: string): Column<Node> => ({
  id,
  header,
  value: (node) => node[id],
  cell: (node) => (node[id] === null ? '–' : `${node[id]} ms`),
  numeric: true,
  sortable: true,
  width: '5.5rem',
  fromWidth: 640,
});

const columns: readonly Column<Node>[] = [
  { id: 'name', header: '名称', value: (node) => node.name, sortable: true, phone: 'title' },
  {
    id: 'state',
    header: '状态',
    value: (node) => stateOf[node.state].order,
    cell: (node) => <StateBadge state={stateOf[node.state].state} word={stateOf[node.state].word} />,
    sortable: true,
    phone: 'state',
  },
  {
    id: 'country',
    header: '地区',
    value: (node) => countryNames[node.country],
    fromWidth: 800,
  },
  time('telecom', '电信'),
  time('unicom', '联通'),
  time('mobile', '移动'),
  {
    id: 'users',
    header: '人数',
    value: (node) => node.users,
    numeric: true,
    sortable: true,
    width: '5rem',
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
      { value: 'late', label: '上报中断' },
      { value: 'online', label: '正常' },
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
const searchIn = (node: Node): readonly string[] => [node.name, stateOf[node.state].word, countryNames[node.country]];

function Nodes({ count }: { readonly count: number }) {
  const [nodes] = useState(() => makeNodes(count).sort((a, b) => stateOf[a.state].order - stateOf[b.state].order));
  const [list, setList] = useListAddress(rules);
  const { openId, open } = useOpenItem();
  const messages = useMessages();
  const current = nodes.find((node) => node.id === openId);
  return (
    <div className="flex">
      <div className="min-w-0 flex-1">
        <PageHeader
          title="节点"
          action={
            // while a node is open, saving it is the main action
            <Button variant={current ? 'secondary' : 'default'}>
              <Icon of={Plus} />
              添加节点
            </Button>
          }
        />
        <DataTable
          name="节点"
          load={{ state: 'ready', rows: nodes, at: 0 }}
          columns={columns}
          filters={filters}
          searchIn={searchIn}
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
              variant="ghost"
              onClick={() => {
                messages.undoable(`已隐藏 ${chosen.length} 个节点`, () => wait(300));
                clear();
              }}
            >
              隐藏
            </Button>
          )}
          rowMenu={(node) => (
            <>
              <DropdownMenuItem
                onClick={() => {
                  messages.undoable(`已隐藏 ${node.name}`, () => wait(300));
                }}
              >
                隐藏
              </DropdownMenuItem>
              <Submenu label="移到等级">
                {['0', '1', '2'].map((level) => (
                  <DropdownMenuItem
                    key={level}
                    onClick={() => {
                      messages.undoable(`${node.name} 已移到等级 ${level}`, () => wait(300));
                    }}
                  >
                    等级 {level}
                  </DropdownMenuItem>
                ))}
              </Submenu>
            </>
          )}
          empty={{ title: '还没有节点。' }}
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

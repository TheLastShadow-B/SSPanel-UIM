/** Every component in every state, for the checks. The words here are examples and belong to no app. */
import { useRef, useState } from 'react';
import Copy from 'reicon-react/icons/Copy';
import Folder from 'reicon-react/icons/Folder';
import Pen from 'reicon-react/icons/Pen';
import Plus from 'reicon-react/icons/Plus';
import Trash from 'reicon-react/icons/Trash7';
import { ConfirmDialog } from '../../src/components/confirm-dialog.tsx';
import { CheckboxField, SelectField, TextareaField, TextField } from '../../src/components/fields.tsx';
import { Icon } from '../../src/components/icon.tsx';
import { Meter } from '../../src/components/meter.tsx';
import { Modal } from '../../src/components/modal.tsx';
import { ActionButton, ProgressButton } from '../../src/components/progress-button.tsx';
import { SidePanel } from '../../src/components/side-panel.tsx';
import { Submenu } from '../../src/components/submenu.tsx';
import { StateBadge } from '../../src/components/state-badge.tsx';
import { EmptyState, FailedState, LoadingRows } from '../../src/components/states.tsx';
import { useMessages } from '../../src/components/toaster.tsx';
import { ApiProblem } from '../../src/api/problem.ts';
import { Button } from '../../src/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../src/ui/dropdown-menu.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../src/ui/tabs.tsx';
import { anything, endSession, fakeApi, wait } from './fake.ts';
import { Row, Section } from './section.tsx';

const save = { idle: '保存', working: '正在保存', done: '已保存', failed: '没有保存，重试' };
const levels = [
  { value: '0', label: '等级 0' },
  { value: '1', label: '等级 1' },
  { value: '2', label: '等级 2' },
];
const lost = new ApiProblem({ title: '', status: 0, code: 'no_connection', errors: [], request_id: null });

export function Buttons() {
  return (
    <Section title="按钮">
      <div className="flex flex-col gap-6">
        <Row>
          <Button>
            <Icon of={Plus} />
            添加节点
          </Button>
          <Button variant="secondary">导出</Button>
          <Button variant="strong">删除</Button>
          <Button variant="ghost">更多</Button>
          <Button variant="link">查看记录</Button>
          <Button variant="ghost" size="icon" aria-label="编辑">
            <Icon of={Pen} />
          </Button>
          <Button disabled>不可用</Button>
        </Row>
        <Row>
          <ProgressButton progress="working" labels={save} />
          <ProgressButton progress="done" labels={save} />
          <ProgressButton progress="failed" labels={save} />
        </Row>
        <Row>
          <ActionButton action={() => fakeApi.send('POST', '/fine', anything)} labels={save} />
          <ActionButton
            variant="secondary"
            action={() => fakeApi.send('POST', '/broken', anything)}
            labels={{ ...save, idle: '保存（会失败）' }}
          />
        </Row>
      </div>
    </Section>
  );
}

export function Fields() {
  const [name, setName] = useState('HK 01');
  const [address, setAddress] = useState('node.example');
  const [level, setLevel] = useState('1');
  const [note, setNote] = useState('');
  const [hidden, setHidden] = useState(false);
  const [notify, setNotify] = useState(true);
  return (
    <Section title="表单">
      <div className="grid max-w-3xl items-start gap-6 lg:grid-cols-2">
        <TextField label="名称" value={name} onValueChange={setName} />
        <TextField label="地址" error="这不是一个完整的域名。" value={address} onValueChange={setAddress} />
        <SelectField label="等级" options={levels} value={level} onValueChange={setLevel} />
        <TextField label="端口" value="443" onValueChange={() => undefined} disabled />
        <TextareaField label="备注" optional placeholder="例如：下周换机器" value={note} onValueChange={setNote} />
        <div className="flex flex-col gap-4">
          <CheckboxField label="对客户隐藏" checked={hidden} onCheckedChange={setHidden} />
          <CheckboxField label="通知客户群" checked={notify} onCheckedChange={setNotify} />
          <CheckboxField
            label="同意条款"
            error="需要勾选才能继续。"
            checked={false}
            onCheckedChange={() => undefined}
          />
        </div>
      </div>
    </Section>
  );
}

export function Windows() {
  const [open, setOpen] = useState<'modal' | 'confirm' | 'panel' | null>(null);
  const messages = useMessages();
  const close = (): void => {
    setOpen(null);
  };
  const follow = (next: boolean): void => {
    if (!next) close();
  };
  // a list brings the keyboard back to the item that was open; here is none
  const opener = useRef<HTMLButtonElement>(null);
  const closePanel = (): void => {
    close();
    requestAnimationFrame(() => opener.current?.focus());
  };
  return (
    <Section title="窗口、菜单和提示">
      <Row>
        <Button
          variant="secondary"
          onClick={() => {
            setOpen('modal');
          }}
        >
          打开窗口
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setOpen('confirm');
          }}
        >
          打开确认
        </Button>
        <Button
          ref={opener}
          variant="secondary"
          onClick={() => {
            setOpen('panel');
          }}
        >
          打开侧栏
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="secondary" />}>更多操作</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>
              <Icon of={Pen} />
              编辑
            </DropdownMenuItem>
            <Submenu
              label={
                <>
                  <Icon of={Folder} />
                  移到分组
                </>
              }
            >
              <DropdownMenuItem>标准</DropdownMenuItem>
              <DropdownMenuItem>高级</DropdownMenuItem>
              <DropdownMenuItem>家庭</DropdownMenuItem>
              <DropdownMenuItem>测试</DropdownMenuItem>
            </Submenu>
            <DropdownMenuItem disabled>
              <Icon of={Copy} />
              复制
            </DropdownMenuItem>
            <DropdownMenuItem>
              <Icon of={Trash} />
              删除
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="secondary"
          onClick={() => {
            messages.undoable('已隐藏 HK 01', () => wait(300));
          }}
        >
          可撤销的提示
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            messages.fail(lost);
          }}
        >
          出错的提示
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            endSession();
            const ask = (): void => {
              void fakeApi.get('/me', anything).then(
                () => {
                  messages.tell('请求已完成');
                },
                (error: unknown) => {
                  messages.fail(error, undefined, ask);
                },
              );
            };
            ask();
          }}
        >
          登录失效
        </Button>
      </Row>
      <Modal
        open={open === 'modal'}
        onOpenChange={follow}
        title="添加分组"
        footer={<Button onClick={close}>添加</Button>}
      >
        <TextField label="分组名称" value="" onValueChange={() => undefined} />
      </Modal>
      <ConfirmDialog
        open={open === 'confirm'}
        onOpenChange={follow}
        question="删除 HK 01？"
        effect="有 18 人正在使用这个节点，他们会立刻断线。删除后不能恢复。"
        destructive
        labels={{ idle: '删除 HK 01', working: '正在删除', done: '已删除', failed: '没有删除，重试' }}
        action={() => fakeApi.send('DELETE', '/broken', anything)}
      />
      <SidePanel
        open={open === 'panel'}
        onClose={closePanel}
        title="HK 01"
        status={<StateBadge state="normal" word="正常" />}
        footer={<Button onClick={closePanel}>完成</Button>}
      >
        <p>侧栏里的内容。</p>
      </SidePanel>
    </Section>
  );
}

export function TabsAndStates() {
  return (
    <Section title="标签页、状态和用量">
      <div className="flex flex-col gap-8">
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <StateBadge state="normal" word="正常" />
          <StateBadge state="slow" word="缓慢" />
          <StateBadge state="down" word="中断" />
          <StateBadge state="unknown" word="没有数据" />
        </div>
        <div className="max-w-sm">
          <Meter label="剩余流量" text="剩余 312 GB，共 500 GB" value={312} max={500} />
        </div>
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">概览</TabsTrigger>
            <TabsTrigger value="settings">设置</TabsTrigger>
            <TabsTrigger value="history">记录</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">最近 24 小时没有中断。</TabsContent>
          <TabsContent value="settings">设置的内容。</TabsContent>
          <TabsContent value="history">记录的内容。</TabsContent>
        </Tabs>
      </div>
    </Section>
  );
}

export function Waiting() {
  return (
    <Section title="加载中、没有内容和加载失败">
      <div className="grid gap-12 lg:grid-cols-3">
        <LoadingRows rows={4} />
        <EmptyState title="还没有工单。" action={<Button variant="secondary">新建工单</Button>} />
        <FailedState title="工单没有加载成功" error={lost} onRetry={() => undefined} />
      </div>
    </Section>
  );
}

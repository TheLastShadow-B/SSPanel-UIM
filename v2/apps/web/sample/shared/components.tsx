/** Every component in every state, for the checks. The words here are examples and belong to no app. */
import { PencilIcon, PlusIcon, TrashIcon } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '../../src/components/confirm-dialog.tsx';
import { CheckboxField, SelectField, TextareaField, TextField } from '../../src/components/fields.tsx';
import { Meter } from '../../src/components/meter.tsx';
import { Modal } from '../../src/components/modal.tsx';
import { ActionButton, ProgressButton } from '../../src/components/progress-button.tsx';
import { SidePanel } from '../../src/components/side-panel.tsx';
import { SignInAgain } from '../../src/components/sign-in-again.tsx';
import { StateBadge } from '../../src/components/state-badge.tsx';
import { EmptyState, FailedState, LoadingRows } from '../../src/components/states.tsx';
import { useMessages } from '../../src/components/toaster.tsx';
import { ApiProblem } from '../../src/api/problem.ts';
import { Button } from '../../src/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../src/ui/dropdown-menu.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../src/ui/tabs.tsx';
import { anything, endSession, fakeApi, signIn, signInRequest, wait } from './fake.ts';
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
      <div className="flex flex-col gap-4">
        <Row>
          <Button>
            <PlusIcon aria-hidden />
            添加节点
          </Button>
          <Button variant="outline">编辑</Button>
          <Button variant="secondary">导出</Button>
          <Button variant="ghost">更多</Button>
          <Button variant="destructive">删除</Button>
          <Button variant="link">查看记录</Button>
          <Button variant="outline" size="icon" aria-label="编辑">
            <PencilIcon aria-hidden />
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
            variant="outline"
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
      <div className="grid max-w-3xl gap-5 lg:grid-cols-2">
        <TextField label="名称" help="客户在应用里看到的名字。" value={name} onValueChange={setName} />
        <TextField
          label="地址"
          error="这不是一个完整的域名，例如 node.example.com。"
          value={address}
          onValueChange={setAddress}
        />
        <SelectField label="等级" options={levels} value={level} onValueChange={setLevel} />
        <TextField label="端口" value="443" onValueChange={() => undefined} disabled />
        <TextareaField label="备注" optional placeholder="例如：下周换机器" value={note} onValueChange={setNote} />
        <div className="flex flex-col gap-4">
          <CheckboxField
            label="对客户隐藏"
            help="已经连上的人不受影响。"
            checked={hidden}
            onCheckedChange={setHidden}
          />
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
  return (
    <Section title="窗口、菜单和提示">
      <Row>
        <Button
          variant="outline"
          onClick={() => {
            setOpen('modal');
          }}
        >
          打开窗口
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setOpen('confirm');
          }}
        >
          打开确认
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setOpen('panel');
          }}
        >
          打开侧栏
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" />}>更多操作</DropdownMenuTrigger>
          <DropdownMenuContent className="w-auto">
            <DropdownMenuItem>
              <PencilIcon aria-hidden />
              编辑
            </DropdownMenuItem>
            <DropdownMenuItem disabled>复制</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">
              <TrashIcon aria-hidden />
              删除
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          onClick={() => {
            messages.undoable('已隐藏 HK 01', () => wait(300));
          }}
        >
          可撤销的提示
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            messages.fail(lost);
          }}
        >
          出错的提示
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            endSession();
            void fakeApi.get('/me', anything).then(
              () => {
                messages.tell('请求已完成');
              },
              (error: unknown) => {
                messages.fail(error);
              },
            );
          }}
        >
          登录失效
        </Button>
      </Row>
      <Modal
        open={open === 'modal'}
        onOpenChange={follow}
        title="添加分组"
        description="分组决定客户能看到哪些节点。"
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
        onClose={close}
        title="HK 01"
        status={<StateBadge state="normal" word="在线" />}
        footer={<Button onClick={close}>完成</Button>}
      >
        <p>侧栏里的内容。</p>
      </SidePanel>
      <SignInAgain request={signInRequest} account="user@example.com" signIn={signIn} />
    </Section>
  );
}

export function TabsAndStates() {
  return (
    <Section title="标签页、状态和用量">
      <div className="flex flex-col gap-5">
        <Row>
          <StateBadge state="normal" word="正常" />
          <StateBadge state="slow" word="缓慢" />
          <StateBadge state="down" word="中断" />
          <StateBadge state="unknown" word="没有数据" />
        </Row>
        <div className="max-w-sm">
          <Meter label="剩余流量" text="剩余 312 GB，共 500 GB" value={312} max={500} />
        </div>
        <Tabs defaultValue="overview">
          <TabsList variant="line">
            <TabsTrigger value="overview">概览</TabsTrigger>
            <TabsTrigger value="settings">设置</TabsTrigger>
            <TabsTrigger value="history">记录</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="pt-2">
            最近 24 小时没有中断。
          </TabsContent>
          <TabsContent value="settings" className="pt-2">
            设置的内容。
          </TabsContent>
          <TabsContent value="history" className="pt-2">
            记录的内容。
          </TabsContent>
        </Tabs>
      </div>
    </Section>
  );
}

export function Waiting() {
  return (
    <Section title="加载中、没有内容和加载失败">
      <div className="grid gap-6 lg:grid-cols-3">
        <LoadingRows rows={4} />
        <EmptyState title="还没有工单" help="遇到问题时，可以在这里联系我们。" action={<Button>新建工单</Button>} />
        <FailedState title="工单没有加载成功" error={lost} onRetry={() => undefined} />
      </div>
    </Section>
  );
}

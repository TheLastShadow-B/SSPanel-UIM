import { useState } from 'react';
import { ConfirmDialog } from '../../src/components/confirm-dialog.tsx';
import { Form, useAppForm, useSave } from '../../src/components/form.tsx';
import { SidePanel } from '../../src/components/side-panel.tsx';
import { StateBadge } from '../../src/components/state-badge.tsx';
import { Button } from '../../src/ui/button.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../src/ui/tabs.tsx';
import { anything, fakeApi, stateOf, type Node } from '../shared/fake.ts';

/** One node beside the list, with a form that a server can refuse: the name "HK 02" is taken. */
export function NodePanel({ node, onClose }: { readonly node: Node | undefined; readonly onClose: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <SidePanel
      open={node !== undefined}
      onClose={onClose}
      title={node?.name ?? ''}
      status={node && <StateBadge state={stateOf[node.state].state} word={stateOf[node.state].word} />}
    >
      {node && (
        <Tabs defaultValue="settings" key={node.id}>
          <TabsList variant="line" className="w-full">
            <TabsTrigger value="overview">概览</TabsTrigger>
            <TabsTrigger value="settings">设置</TabsTrigger>
            <TabsTrigger value="connection">连通情况</TabsTrigger>
            <TabsTrigger value="history">记录</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="pt-3">
            有 {node.users} 人正在使用。
          </TabsContent>
          <TabsContent value="settings" className="pt-3">
            <NodeForm node={node} />
            <div className="mt-8 border-t pt-5">
              <Button
                variant="destructive"
                onClick={() => {
                  setAsking(true);
                }}
              >
                删除节点
              </Button>
            </div>
          </TabsContent>
          <TabsContent value="connection" className="pt-3">
            <ul className="flex flex-col divide-y">
              <li className="py-2">03:10 至 04:40，联通中断，90 分钟</li>
              <li className="py-2">昨天 21:05 至 21:20，移动缓慢，15 分钟</li>
            </ul>
          </TabsContent>
          <TabsContent value="history" className="pt-3">
            昨天 18:20，限速从不限改为 200 Mbps。
          </TabsContent>
        </Tabs>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        question={`删除 ${node?.name ?? ''}？`}
        effect={`有 ${node?.users ?? 0} 人正在使用这个节点，他们会立刻断线。删除后不能恢复。`}
        destructive
        labels={{ idle: '删除节点', working: '正在删除', done: '已删除', failed: '没有删除，重试' }}
        action={() => fakeApi.send('DELETE', '/broken', anything)}
      />
    </SidePanel>
  );
}

function NodeForm({ node }: { readonly node: Node }) {
  const save = useSave((values: { name: string; speed: string; level: string; hidden: boolean }) =>
    fakeApi.send('PATCH', `/admin/nodes/${node.id}`, anything, { body: values }),
  );
  const form = useAppForm({
    defaultValues: { name: node.name, speed: '200', level: '1', hidden: false },
    validators: { onSubmitAsync: save.validate },
  });
  return (
    <Form className="flex flex-col gap-5" onSend={() => form.handleSubmit()}>
      <form.AppField name="name" validators={{ onBlur: ({ value }) => (value.trim() ? undefined : '请填写名称。') }}>
        {(field) => <field.TextField label="名称" autoComplete="off" />}
      </form.AppField>
      <form.AppField name="speed">
        {(field) => <field.TextField label="限速（Mbps）" help="留空表示不限速。" inputMode="numeric" />}
      </form.AppField>
      <form.AppField name="level">
        {(field) => (
          <field.SelectField
            label="等级"
            options={['0', '1', '2'].map((value) => ({ value, label: `等级 ${value}` }))}
          />
        )}
      </form.AppField>
      <form.AppField name="hidden">
        {(field) => <field.CheckboxField label="对客户隐藏" help="已经连上的人不受影响。" />}
      </form.AppField>
      <form.AppForm>
        <form.FormProblem />
        <div>
          <form.SubmitButton
            saved={save.saved}
            labels={{ idle: '保存', working: '正在保存', done: '已保存', failed: '重试' }}
          />
        </div>
      </form.AppForm>
    </Form>
  );
}

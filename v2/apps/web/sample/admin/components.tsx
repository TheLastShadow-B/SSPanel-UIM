import { PageHeader } from '../../src/shell/page-header.tsx';
import { Buttons, Fields, TabsAndStates, Waiting, Windows } from '../shared/components.tsx';

export function Page() {
  return (
    <div className="flex">
      <div className="min-w-0 flex-1">
        <PageHeader title="组件" summary="每个组件和它的每种状态，数据都是虚构的。" />
        <Buttons />
        <Fields />
        <Windows />
        <TabsAndStates />
        <Waiting />
      </div>
    </div>
  );
}

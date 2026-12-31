import { PageHeader } from '../../src/shell/page-header.tsx';
import { Buttons, Fields, TabsAndStates, Waiting, Windows } from '../shared/components.tsx';

export function Page() {
  return (
    <div className="flex">
      <div className="min-w-0 flex-1">
        <PageHeader title="组件" />
        <Buttons />
        <Fields />
        <Windows />
        <TabsAndStates />
        <Waiting />
      </div>
    </div>
  );
}

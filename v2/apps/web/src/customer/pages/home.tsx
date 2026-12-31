import { EmptyState } from '../../components/states.tsx';
import { PageHeader } from '../../shell/page-header.tsx';
import { useWording } from '../wording/index.ts';

export function Page() {
  const wording = useWording();
  return (
    <>
      <PageHeader title={wording.menu.home} namedByMenu />
      <EmptyState {...wording.empty} />
    </>
  );
}

import { EmptyState } from '../../../../components/states.tsx';
import { useWording } from '../../../wording/index.ts';

/** The last 24 hours for each carrier. They are not built yet. */
export const Connectivity = () => <EmptyState title={useWording().nodes.partInTheMaking} />;

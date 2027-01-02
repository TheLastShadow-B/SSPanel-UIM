import { EmptyState } from '../../../../components/states.tsx';
import { useWording } from '../../../wording/index.ts';

/** The settings of the protocol of a node. They are not built yet. */
export const Settings = () => <EmptyState title={useWording().nodes.partInTheMaking} />;

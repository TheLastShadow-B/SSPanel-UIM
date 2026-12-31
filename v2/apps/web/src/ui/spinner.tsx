import { cn } from 'cn';
import Loader from 'reicon-react/icons/Loader';

import { Icon } from '../components/icon.tsx';

function Spinner({ className }: { className?: string }) {
  return <Icon of={Loader} className={cn('animate-spin', className)} />;
}

export { Spinner };

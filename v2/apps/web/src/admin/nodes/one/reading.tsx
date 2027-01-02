import { cn } from 'cn';
import { useWording } from '../../wording/index.ts';
import type { Carrier } from '../answers.ts';
import { carrierText } from '../columns.tsx';

/** How a carrier or a target is reached now. A word goes with what is wrong, also where there are milliseconds. */
export function Reading({ line }: { readonly line: Carrier }) {
  const words = useWording().nodes;
  const isWrong = line.state === 'down' || line.state === 'slow';
  return (
    <span className={cn('whitespace-nowrap', isWrong && 'font-medium')}>
      {line.state === 'slow' && line.latency_ms !== null && `${words.carrierSlow} `}
      {carrierText(line, words)}
    </span>
  );
}

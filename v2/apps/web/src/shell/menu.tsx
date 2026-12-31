import { Link } from '@tanstack/react-router';
import { cn } from 'cn';
import type { LucideIcon } from 'lucide-react';

export interface MenuItem {
  readonly to: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** How many things wait there. */
  readonly waiting?: number;
}

const focus = 'outline-none focus-visible:ring-3 focus-visible:ring-ring/50';

/** The menu at the left of a wide screen, and in the operator's drawer on a phone. */
export function SideMenu({
  items,
  label,
  onChoose,
}: {
  readonly items: readonly MenuItem[];
  readonly label: string;
  readonly onChoose?: () => void;
}) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-col gap-0.5">
        {items.map(({ to, label: text, icon: Icon, waiting = 0 }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact: to === '/' }}
              onClick={onChoose}
              className={cn(
                'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:h-11',
                'data-[status=active]:bg-accent data-[status=active]:font-medium data-[status=active]:text-foreground',
                focus,
              )}
            >
              <Icon aria-hidden className="size-4 shrink-0" />
              {text}
              {waiting > 0 && <span className="ml-auto tabular-nums">{waiting}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The menu at the bottom of a phone, within reach of the thumb. */
export function BottomMenu({ items, label }: { readonly items: readonly MenuItem[]; readonly label: string }) {
  return (
    <nav
      aria-label={label}
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="grid auto-cols-fr grid-flow-col">
        {items.map(({ to, label: text, icon: Icon }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact: to === '/' }}
              className={cn(
                'flex h-14 flex-col items-center justify-center gap-1 text-xs text-muted-foreground',
                'data-[status=active]:font-medium data-[status=active]:text-foreground',
                focus,
                'focus-visible:ring-inset',
              )}
            >
              <Icon aria-hidden className="size-5" />
              {text}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

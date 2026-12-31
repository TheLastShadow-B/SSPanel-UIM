import { Link } from '@tanstack/react-router';
import { Icon, type Glyph } from '../components/icon.tsx';

export interface MenuItem {
  readonly to: string;
  readonly label: string;
  readonly icon: Glyph;
  /** How many things wait there. */
  readonly waiting?: number;
}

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
      <ul className="flex flex-col gap-1">
        {items.map(({ to, label: text, icon, waiting = 0 }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact: to === '/' }}
              onClick={onChoose}
              className="flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-muted-strong data-[status=active]:text-primary pointer-coarse:h-12"
            >
              <Icon of={icon} />
              {text}
              {waiting > 0 && <span className="ml-auto tabular-nums">{waiting}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The menu of a phone. It floats above the lower edge, within reach of the thumb. */
export function BottomMenu({ items, label }: { readonly items: readonly MenuItem[]; readonly label: string }) {
  return (
    <nav
      aria-label={label}
      className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 rounded-xl bg-popover shadow-float lg:hidden"
    >
      <ul className="grid auto-cols-fr grid-flow-col">
        {items.map(({ to, label: text, icon }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact: to === '/' }}
              className="flex h-16 flex-col items-center justify-center rounded-xl text-sm font-medium text-muted-foreground focus-visible:-outline-offset-4 data-[status=active]:text-primary"
            >
              <Icon of={icon} />
              {text}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

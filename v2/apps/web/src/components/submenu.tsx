import { useEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '../ui/dropdown-menu.tsx';
import { isHeadingFor, type Point } from './triangle.ts';

/** How long the pointer rests on an item before its submenu opens, and how long it may be away before that closes. */
export const submenuDelays = { open: 150, close: 250 };
/** A shorter way than this, in pixels, does not say yet where the pointer is going. */
const step = 4;

type OpenChange = NonNullable<ComponentProps<typeof DropdownMenuSub>['onOpenChange']>;

/**
 * When a submenu opens and closes for the pointer. Base UI has an area of its own for the way to a submenu, but closes
 * the submenu when the pointer slows down or stops in it. So the pointer is looked after here, and the keyboard, touch
 * and screen readers stay with Base UI.
 *
 * While the pointer is on its way, the other items of the parent menu do not notice it.
 */
function usePointerIntent(item: RefObject<HTMLElement | null>, menu: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState(false);
  /** Where the pointer was last on its way. Null when it has no part in this submenu being open. */
  const from = useRef<Point | null>(null);
  const onTheWay = useRef(false);

  useEffect(() => {
    const trigger = item.current;
    if (open || !trigger) return;
    from.current = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const rest = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      from.current = { x: event.clientX, y: event.clientY };
      timer ??= setTimeout(() => {
        setOpen(true);
      }, submenuDelays.open);
    };
    const leave = (): void => {
      clearTimeout(timer);
      timer = undefined;
      from.current = null;
    };
    trigger.addEventListener('pointermove', rest);
    trigger.addEventListener('pointerleave', leave);
    return () => {
      clearTimeout(timer);
      trigger.removeEventListener('pointermove', rest);
      trigger.removeEventListener('pointerleave', leave);
    };
  }, [open, item]);

  useEffect(() => {
    const trigger = item.current;
    if (!open || !trigger) return;
    const parent = trigger.closest<HTMLElement>('[role="menu"]');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stay = (): void => {
      clearTimeout(timer);
      timer = undefined;
    };
    const hold = (held: boolean): void => {
      onTheWay.current = held;
      if (held) {
        parent?.style.setProperty('pointer-events', 'none');
        trigger.style.setProperty('pointer-events', 'auto');
      } else {
        parent?.style.removeProperty('pointer-events');
        trigger.style.removeProperty('pointer-events');
      }
    };
    const move = (event: PointerEvent): void => {
      const popup = menu.current;
      if (event.pointerType === 'touch' || !popup) return;
      const at = { x: event.clientX, y: event.clientY };
      const over = event.target instanceof Node ? event.target : null;
      if (trigger.contains(over) || popup.contains(over)) {
        stay();
        hold(false);
        from.current = at;
        return;
      }
      // opened with the keyboard, or a submenu of this submenu is open and looks after the pointer itself
      if (!from.current || popup.querySelector('[aria-expanded="true"]')) return;
      if (Math.hypot(at.x - from.current.x, at.y - from.current.y) < step) return;
      if (isHeadingFor(at, from.current, popup.getBoundingClientRect())) {
        stay();
        hold(true);
      } else {
        hold(false);
        timer ??= setTimeout(() => {
          setOpen(false);
        }, submenuDelays.close);
      }
      from.current = at;
    };
    document.addEventListener('pointermove', move);
    return () => {
      document.removeEventListener('pointermove', move);
      stay();
      hold(false);
    };
  }, [open, item, menu]);

  const onOpenChange: OpenChange = (next, { reason }) => {
    // an item that the pointer passes on its way does not close the submenu, nor does a click on the one it came from
    if (!next && reason === 'sibling-open' && onTheWay.current) return;
    if (!next && reason === 'trigger-press' && from.current) return;
    setOpen(next);
  };
  return { open, onOpenChange };
}

/** An item of a menu that opens another menu beside it. */
export function Submenu({ label, children }: { readonly label: ReactNode; readonly children: ReactNode }) {
  const item = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const { open, onOpenChange } = usePointerIntent(item, menu);
  return (
    <DropdownMenuSub open={open} onOpenChange={onOpenChange}>
      <DropdownMenuSubTrigger ref={item} openOnHover={false} closeDelay={submenuDelays.close}>
        {label}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent ref={menu}>{children}</DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

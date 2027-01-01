import { Dialog } from '@base-ui/react/dialog';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import ArrowLeft from 'reicon-react/icons/ArrowLeft';
import ChevronDown from 'reicon-react/icons/ChevronDown';
import ChevronUp from 'reicon-react/icons/ChevronUp';
import X from 'reicon-react/icons/X';
import { Button } from '../ui/button.tsx';
import { Icon, type Glyph } from './icon.tsx';
import { useWideScreen } from './use-media.ts';
import { useComponentWording } from './wording.ts';

/** The items before and after the open one in its list. Null: there is none. */
export interface Neighbours {
  readonly previous: (() => void) | null;
  readonly next: (() => void) | null;
}

/**
 * An item, opened beside its list. On a wide screen it floats at the right and the list, still in use, makes room; on a
 * phone the item fills the screen. Whether it is open belongs in the address, so that "back" closes it.
 */
export function SidePanel({
  open,
  onClose,
  title,
  status,
  children,
  footer,
  neighbours,
  returnsFocus = true,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly status?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  /** Leads on through the list, with J and K too. Without it there are no buttons for that. */
  readonly neighbours?: Neighbours;
  /** False when the list itself brings the keyboard back to the item: see `openId` of the DataTable. */
  readonly returnsFocus?: boolean;
}) {
  const wording = useComponentWording();
  const beside = useWideScreen();
  const popup = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof HTMLElement)) return;
    if (event.target.closest('input, textarea, select, [contenteditable], [role="menu"]')) return;
    const go = { j: neighbours?.next, k: neighbours?.previous }[event.key.toLowerCase()];
    if (!go) return;
    event.preventDefault();
    go();
  };
  return (
    <>
      {/* the room the panel takes up beside the page's own margin; the panel stays in place while the list scrolls */}
      {open && beside && <div aria-hidden className="w-116 shrink-0" />}
      <Dialog.Root
        open={open}
        modal={!beside}
        disablePointerDismissal
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <Dialog.Portal>
          <Dialog.Popup
            ref={popup}
            // the panel itself, so that its name is read out first and no button looks chosen
            initialFocus={popup}
            finalFocus={returnsFocus}
            onKeyDown={onKeyDown}
            data-slot="side-panel"
            className="reveal-area fixed inset-0 z-40 flex flex-col bg-background text-sm outline-none lg:inset-y-4 lg:right-4 lg:left-auto lg:w-108 lg:rounded-xl lg:bg-popover lg:shadow-float"
          >
            <div className="flex min-h-16 items-start gap-2 py-3 pr-6 pl-3 lg:px-8 lg:pt-7">
              <Dialog.Close render={<Button variant="ghost" size="icon" className="lg:hidden" />}>
                <Icon of={ArrowLeft} />
                <span className="sr-only">{wording.back}</span>
              </Dialog.Close>
              {/*
                The buttons stay in their corner, so that one can be pressed again and again. They float, because a name
                that does not fit beside them then begins below them and has the whole width, and a state that does not
                fit beside the name goes below the name.
              */}
              <div className="min-w-0 flex-1">
                <div className="float-right -mr-3 ml-2 flex max-lg:hidden">
                  {neighbours && (
                    <div className="reveal flex">
                      <Step to={neighbours.previous} name={wording.previous} keys="K" glyph={ChevronUp} />
                      <Step to={neighbours.next} name={wording.next} keys="J" glyph={ChevronDown} />
                    </div>
                  )}
                  <Dialog.Close render={<Button variant="ghost" size="icon" />}>
                    <Icon of={X} />
                    <span className="sr-only">{wording.close}</span>
                  </Dialog.Close>
                </div>
                {/* read out each time when another item takes the place of the one before */}
                <Dialog.Title
                  aria-live="polite"
                  className="float-left mr-4 flex min-h-10 w-max max-w-full items-center text-lg font-bold wrap-anywhere pointer-coarse:min-h-11"
                >
                  {title}
                </Dialog.Title>
                {status !== undefined && (
                  <div className="float-left flex min-h-10 items-center pointer-coarse:min-h-11">{status}</div>
                )}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-8 lg:px-8">{children}</div>
            {footer !== undefined && (
              <div className="flex items-center gap-2 px-6 pt-3 lg:px-8 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                {footer}
              </div>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/** At the end of the list the button stays where it is and keeps the keyboard, so nothing else gets the next press. */
function Step({
  to,
  name,
  keys,
  glyph,
}: {
  readonly to: (() => void) | null;
  readonly name: string;
  readonly keys: string;
  readonly glyph: Glyph;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      title={name}
      aria-label={name}
      aria-keyshortcuts={keys}
      aria-disabled={to === null || undefined}
      className="aria-disabled:cursor-default aria-disabled:bg-transparent aria-disabled:text-muted-foreground"
      onClick={() => {
        to?.();
      }}
    >
      <Icon of={glyph} />
    </Button>
  );
}

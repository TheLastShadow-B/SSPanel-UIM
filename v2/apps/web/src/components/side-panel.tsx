import { Dialog } from '@base-ui/react/dialog';
import { cn } from 'cn';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import ArrowLeft from 'reicon-react/icons/ArrowLeft';
import ChevronDown from 'reicon-react/icons/ChevronDown';
import ChevronUp from 'reicon-react/icons/ChevronUp';
import X from 'reicon-react/icons/X';
import { Button } from '../ui/button.tsx';
import { Icon, type Glyph } from './icon.tsx';
import { useRoomBeside } from './use-media.ts';
import { useComponentWording } from './wording.ts';

/** Which items stand before and after the open one in its list. Null: there is none. */
export interface Neighbours {
  readonly previous: string | null;
  readonly next: string | null;
}

/** How far an arrow goes, in pixels, as in a browser. */
const arrowStep = 40;
/** How much of what is seen a page has. The rest is seen twice, so that nobody loses the line. */
const pageShare = 0.875;

/** Where the keys lead that scroll a page. Undefined: this is none of them. */
function scrolledBy(
  { key, shiftKey }: Pick<KeyboardEvent, 'key' | 'shiftKey'>,
  { scrollTop, scrollHeight, clientHeight }: HTMLElement,
): number | undefined {
  // in whole pixels, so that one page down and one up lead to the same place
  const page = Math.round(clientHeight * pageShare);
  if (key === ' ') return scrollTop + (shiftKey ? -page : page);
  if (shiftKey) return undefined;
  const places: Readonly<Record<string, number>> = {
    Home: 0,
    End: scrollHeight,
    PageUp: scrollTop - page,
    PageDown: scrollTop + page,
    ArrowUp: scrollTop - arrowStep,
    ArrowDown: scrollTop + arrowStep,
  };
  return places[key];
}

/**
 * An item, opened beside its list. Where the list keeps enough room it floats at the right, and the list is still in
 * use; elsewhere, as on a phone, it covers the window. Whether it is open belongs in the address, so that "back" closes
 * it. The list brings the keyboard back to the item when it is closed: give `openId` to the DataTable.
 */
export function SidePanel({
  open,
  item,
  onClose,
  title,
  status,
  children,
  footer,
  neighbours,
  onStep,
  notice,
}: {
  readonly open: boolean;
  /** Which item it is, such as its number. Another one that is opened from the list gets the keyboard, as the first did. */
  readonly item?: string | null;
  readonly onClose: () => void;
  readonly title: string;
  readonly status?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  /** Where the buttons and the keys K and J lead. Without it there are no buttons for that. */
  readonly neighbours?: Neighbours;
  /** Opens one of the neighbours. */
  readonly onStep?: (id: string) => void;
  /**
   * What has to be known of all that is shown, such as how old it is. It floats over the end of it, however far that is
   * scrolled. Where the item covers the page (`useRoomBeside`), what the page says about everything belongs here too.
   */
  readonly notice?: ReactNode;
}) {
  const wording = useComponentWording();
  const isBeside = useRoomBeside();
  const popup = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // while the item closes its page may not know its name any more, and another word would be read out
  const [name, setName] = useState(title);
  if (open && name !== title) setName(title);

  // The window got wider or narrower. A button that is only there beside the list, or only over it, took the keyboard
  // along when it went, and an item that covers the list now has covered whatever had the keyboard there.
  useLayoutEffect(() => {
    const now = document.activeElement;
    const isLost = now === null || now === document.body;
    const isCovered = !isBeside && !now?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]');
    if (isLost || isCovered) popup.current?.focus({ preventScroll: true });
  }, [isBeside]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof HTMLElement)) return;
    if (event.target.closest('input, textarea, select, [contenteditable], [role="menu"]')) return;
    const id = { j: neighbours?.next, k: neighbours?.previous }[event.key.toLowerCase()];
    if (typeof id === 'string') {
      event.preventDefault();
      onStep?.(id);
      return;
    }
    scroll(event, event.target);
  };
  /**
   * The browser scrolls only what the keyboard is in, and it is on the item itself when that has just been opened, or on
   * a button above the text. In the text the browser does it.
   */
  const scroll = (event: KeyboardEvent<HTMLElement>, from: HTMLElement): void => {
    const text = content.current;
    // what is open over the item is in another place of the page
    if (!text || text.contains(from) || !popup.current?.contains(from) || event.defaultPrevented) return;
    // a button is pressed with it
    if (event.key === ' ' && from !== popup.current) return;
    const top = scrolledBy(event, text);
    if (top === undefined) return;
    event.preventDefault();
    text.scrollTo(0, top);
  };

  return (
    <>
      {/* the room the panel takes up beside the page's own margin; the panel stays in place while the list scrolls */}
      {open && isBeside && <div aria-hidden className="w-116 shrink-0" />}
      <Dialog.Root
        open={open}
        modal={!isBeside}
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
            finalFocus={false}
            onKeyDown={onKeyDown}
            data-slot="side-panel"
            className={cn(
              'reveal-area fixed z-40 flex flex-col text-sm outline-none',
              isBeside ? 'inset-y-4 right-4 w-108 rounded-xl bg-popover shadow-float' : 'inset-0 bg-background',
            )}
          >
            <div className={cn('flex min-h-16 items-start gap-2 pb-3', isBeside ? 'px-8 pt-7' : 'pt-3 pr-6 pl-3')}>
              {!isBeside && (
                <Dialog.Close render={<Button variant="ghost" size="icon" />}>
                  <Icon of={ArrowLeft} />
                  <span className="sr-only">{wording.back}</span>
                </Dialog.Close>
              )}
              {/*
                The buttons stay in their corner, so that one can be pressed again and again. They float, because a name
                that does not fit beside them then begins below them and has the whole width, and a state that does not
                fit beside the name goes below the name.
              */}
              <div className="min-w-0 flex-1">
                {isBeside && (
                  <div className="float-right -mr-3 ml-2 flex">
                    {neighbours && (
                      <div className="reveal flex">
                        <Step
                          to={neighbours.previous}
                          name={wording.previous}
                          keys="K"
                          glyph={ChevronUp}
                          onStep={onStep}
                        />
                        <Step to={neighbours.next} name={wording.next} keys="J" glyph={ChevronDown} onStep={onStep} />
                      </div>
                    )}
                    <Dialog.Close render={<Button variant="ghost" size="icon" />}>
                      <Icon of={X} />
                      <span className="sr-only">{wording.close}</span>
                    </Dialog.Close>
                  </div>
                )}
                {/* read out each time when another item takes the place of the one before */}
                <Dialog.Title
                  aria-live="polite"
                  className="float-left mr-4 flex min-h-10 w-max max-w-full items-center text-lg font-bold wrap-anywhere pointer-coarse:min-h-11"
                >
                  {name}
                </Dialog.Title>
                {status !== undefined && (
                  <div className="float-left flex min-h-10 items-center pointer-coarse:min-h-11">{status}</div>
                )}
              </div>
            </div>
            <div
              ref={content}
              data-slot="side-panel-content"
              className={cn('flex flex-1 flex-col overflow-y-auto pt-3', isBeside ? 'px-8' : 'px-6', !notice && 'pb-8')}
            >
              <div>{children}</div>
              {notice && (
                // it has its own room after the last line, however high it is, so that line can be scrolled out from
                // under it. The room stays as it is while the notice comes and goes, and no line moves for that
                <div
                  className={cn(
                    'pointer-events-none sticky bottom-0 mt-auto flex min-h-28 shrink-0 flex-col justify-end pt-4 pb-4 *:pointer-events-auto',
                    isBeside ? '-mx-4' : '-mx-2',
                  )}
                >
                  {notice}
                </div>
              )}
            </div>
            {footer !== undefined && (
              <div
                className={cn(
                  'flex items-center gap-2 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]',
                  isBeside ? 'px-8' : 'px-6',
                )}
              >
                {footer}
              </div>
            )}
            <TakeKeyboard open={open} item={item} content={content} />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/**
 * The item has the keyboard as soon as it is there. The library moves it a frame later, and a key that is pressed until
 * then goes to the list and is lost; and it does nothing when another item takes the place of the one before. Whoever is
 * in the item already stays where they are. It comes last in the item, when the rest of it is there.
 */
function TakeKeyboard({
  open,
  item,
  content,
}: {
  readonly open: boolean;
  readonly item: string | null | undefined;
  readonly content: RefObject<HTMLElement | null>;
}) {
  useLayoutEffect(() => {
    const panel = content.current?.closest<HTMLElement>('[data-slot="side-panel"]');
    if (open && panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }, [open, item, content]);
  return null;
}

/** At the end of the list the button stays where it is and keeps the keyboard, so nothing else gets the next press. */
function Step({
  to,
  name,
  keys,
  glyph,
  onStep,
}: {
  readonly to: string | null;
  readonly name: string;
  readonly keys: string;
  readonly glyph: Glyph;
  readonly onStep: ((id: string) => void) | undefined;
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
        if (to !== null) onStep?.(to);
      }}
    >
      <Icon of={glyph} />
    </Button>
  );
}

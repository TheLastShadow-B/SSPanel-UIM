import { Dialog } from '@base-ui/react/dialog';
import { useRef, type ReactNode } from 'react';
import ArrowLeft from 'reicon-react/icons/ArrowLeft';
import X from 'reicon-react/icons/X';
import { Button } from '../ui/button.tsx';
import { Icon } from './icon.tsx';
import { useWideScreen } from './use-media.ts';
import { useComponentWording } from './wording.ts';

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
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly status?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  const wording = useComponentWording();
  const beside = useWideScreen();
  const popup = useRef<HTMLDivElement>(null);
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
            data-slot="side-panel"
            className="reveal-area fixed inset-0 z-40 flex flex-col bg-background text-sm outline-none lg:inset-y-4 lg:right-4 lg:left-auto lg:w-108 lg:rounded-xl lg:bg-popover lg:shadow-float"
          >
            <div className="flex min-h-16 items-center gap-2 py-3 pr-6 pl-3 lg:pt-7 lg:pr-5 lg:pl-8">
              <Dialog.Close render={<Button variant="ghost" size="icon" className="lg:hidden" />}>
                <Icon of={ArrowLeft} />
                <span className="sr-only">{wording.back}</span>
              </Dialog.Close>
              <Dialog.Title className="min-w-0 flex-1 truncate text-lg font-bold">{title}</Dialog.Title>
              {status}
              <Dialog.Close render={<Button variant="ghost" size="icon" className="max-lg:hidden" />}>
                <Icon of={X} />
                <span className="sr-only">{wording.close}</span>
              </Dialog.Close>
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

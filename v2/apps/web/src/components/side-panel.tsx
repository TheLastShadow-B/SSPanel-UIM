import { Dialog } from '@base-ui/react/dialog';
import { ArrowLeftIcon, XIcon } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Button } from '../ui/button.tsx';
import { useWideScreen } from './use-media.ts';
import { useComponentWording } from './wording.ts';

/**
 * An item, opened beside its list. On a wide screen the list stays in use and makes room; on a phone the item fills the
 * screen. Whether it is open belongs in the address, so that "back" closes it.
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
      {/* the room the panel takes up; the panel itself stays in place while the list scrolls */}
      {open && beside && <div aria-hidden className="w-104 shrink-0" />}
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
            className="fixed inset-0 z-40 flex flex-col bg-background text-sm outline-none lg:left-auto lg:w-104 lg:border-l"
          >
            <div className="flex items-center gap-2 border-b py-2 pr-4 pl-2 lg:py-3 lg:pr-3 lg:pl-5">
              <Dialog.Close render={<Button variant="ghost" size="icon" className="lg:hidden" />}>
                <ArrowLeftIcon aria-hidden />
                <span className="sr-only">{wording.back}</span>
              </Dialog.Close>
              <Dialog.Title className="min-w-0 flex-1 truncate text-base font-semibold">{title}</Dialog.Title>
              {status}
              <Dialog.Close render={<Button variant="ghost" size="icon" className="max-lg:hidden" />}>
                <XIcon aria-hidden />
                <span className="sr-only">{wording.close}</span>
              </Dialog.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-5">{children}</div>
            {footer !== undefined && (
              <div className="flex items-center gap-3 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:px-5">
                {footer}
              </div>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

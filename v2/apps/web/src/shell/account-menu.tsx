import { useId, useState } from 'react';
import Alert from 'reicon-react/icons/AlertCircle';
import ArrowRight from 'reicon-react/icons/ArrowRight';
import Logout from 'reicon-react/icons/Logout';
import User from 'reicon-react/icons/User';
import { Icon } from '../components/icon.tsx';
import { problemText } from '../components/problem-text.ts';
import { useAction } from '../components/progress-button.tsx';
import { useWideScreen } from '../components/use-media.ts';
import { useComponentWording } from '../components/wording.ts';
import { useAccount, useSession } from '../session/context.ts';
import { Button } from '../ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.tsx';
import { Spinner } from '../ui/spinner.tsx';
import type { ShellWording } from '../wording/create.ts';
import type { OtherApp } from './gate.tsx';

/** Who is signed in, the way to the other app for an operator, and signing out. */
export default function AccountMenu({
  wording,
  otherApp,
  opensAtOnce,
}: {
  readonly wording: ShellWording;
  readonly otherApp: OtherApp;
  /** Its button was pressed before this code was there. */
  readonly opensAtOnce: boolean;
}) {
  const account = useAccount();
  const { signOut } = useSession();
  const words = useComponentWording();
  const isWide = useWideScreen();
  const label = useId();
  const [isOpen, setIsOpen] = useState(opensAtOnce);
  // The menu stays while it signs out, and the message stands in it, below what was pressed. Whoever closed the menu
  // meanwhile gets it back with the message: nobody may think that they are signed out.
  const { progress, error, run, forget } = useAction(() =>
    signOut().catch((reason: unknown) => {
      setIsOpen(true);
      throw reason;
    }),
  );
  const isLeaving = progress === 'working';
  return (
    <DropdownMenu
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (!next) forget();
      }}
    >
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={wording.account} aria-busy={isLeaving} />}
      >
        {isLeaving ? <Spinner /> : <Icon of={User} />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={isWide ? 'start' : 'end'} className="max-w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col px-3 py-2">
            <span className="truncate font-medium">{account.name}</span>
            <span className="truncate text-muted-foreground">{account.email}</span>
          </DropdownMenuLabel>
          {account.operator && (
            <DropdownMenuLinkItem href={otherApp.href}>
              <Icon of={ArrowRight} />
              {otherApp.label}
            </DropdownMenuLinkItem>
          )}
          <DropdownMenuItem
            closeOnClick={false}
            className="grid h-auto min-h-10 grid-cols-[auto_1fr] gap-x-2 gap-y-0 py-2 leading-6 whitespace-normal"
            aria-labelledby={label}
            aria-disabled={isLeaving || undefined}
            onClick={run}
          >
            {isLeaving ? <Spinner /> : <Icon of={Logout} />}
            <span id={label}>{isLeaving ? wording.signingOut : wording.signOut}</span>
            {/* a menu may hold nothing but its items, so the message is a part of this one */}
            {progress === 'failed' && <Icon of={Alert} className="self-start" />}
            <span aria-live="polite" className="col-start-2 font-medium">
              {progress === 'failed' && (
                <>
                  <span className="inline-block">{words.failed(wording.notSignedOut)}</span>
                  <span className="inline-block">{problemText(error, words)}</span>
                </>
              )}
            </span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

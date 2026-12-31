import ArrowRight from 'reicon-react/icons/ArrowRight';
import Logout from 'reicon-react/icons/Logout';
import User from 'reicon-react/icons/User';
import { Icon } from '../components/icon.tsx';
import { useAction } from '../components/progress-button.tsx';
import { useMessages } from '../components/toaster.tsx';
import { useWideScreen } from '../components/use-media.ts';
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
  const messages = useMessages();
  const isWide = useWideScreen();
  // the menu closes with the choice, so what becomes of it is seen at its button, and a failure is told as a message
  const { progress, run } = useAction(() =>
    signOut().catch((error: unknown) => {
      messages.fail(error, wording.notSignedOut);
    }),
  );
  const isLeaving = progress === 'working';
  return (
    <DropdownMenu defaultOpen={opensAtOnce}>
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
          <DropdownMenuItem onClick={run}>
            <Icon of={Logout} />
            {wording.signOut}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

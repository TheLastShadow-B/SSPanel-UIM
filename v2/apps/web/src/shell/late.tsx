/** What a page can do without for a moment. Its code comes after the page, so that the page itself is there sooner. */
import { CatchBoundary } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import User from 'reicon-react/icons/User';
import { Icon } from '../components/icon.tsx';
import { useMessages } from '../components/toaster.tsx';
import { useComponentWording } from '../components/wording.ts';
import { useSession } from '../session/context.ts';
import { Button } from '../ui/button.tsx';
import type { ShellWording } from '../wording/create.ts';
import type { OtherApp } from './gate.tsx';

// a failed load is kept by "lazy", so another try needs another one
const loadMenu = () => lazy(() => import('./account-menu.tsx'));

/** The account menu. Its button is there at once. */
export function AccountCorner({ wording, otherApp }: { readonly wording: ShellWording; readonly otherApp: OtherApp }) {
  const [Menu, setMenu] = useState(loadMenu);
  const [tries, setTries] = useState(0);
  // somebody was quicker than the code: the menu opens as soon as it is there
  const [isWanted, setIsWanted] = useState(false);
  const button = (pressed: () => void) => (
    <Button variant="ghost" size="icon" aria-label={wording.account} aria-busy={isWanted} onClick={pressed}>
      <Icon of={User} />
    </Button>
  );
  return (
    <CatchBoundary
      getResetKey={() => tries}
      errorComponent={() =>
        button(() => {
          setMenu(loadMenu());
          setTries(tries + 1);
          setIsWanted(true);
        })
      }
    >
      <Suspense
        fallback={button(() => {
          setIsWanted(true);
        })}
      >
        <Menu wording={wording} otherApp={otherApp} opensAtOnce={isWanted} />
      </Suspense>
    </CatchBoundary>
  );
}

const loadWindow = () => import('./sign-in-window.tsx');
const SignInWindow = lazy(loadWindow);

/**
 * Opens the window that asks to sign in again, when a request finds out that the session has ended. Whoever goes to
 * another page meanwhile hears that what they changed was not saved.
 */
export function AskAgain() {
  const { request, onLeftBehind } = useSession();
  const { warn } = useMessages();
  const { leftBehind } = useComponentWording().signIn;
  const isOpen = useSyncExternalStore(request.subscribe, request.isOpen);
  const [wasOpen, setWasOpen] = useState(false);
  if (isOpen && !wasOpen) setWasOpen(true);
  useEffect(() => {
    // Not only when it is needed: by then the panel may have been updated, and the code of this page be gone. What
    // somebody has typed could then no longer be saved.
    loadWindow().catch(() => undefined);
  }, []);
  useEffect(
    () =>
      onLeftBehind(() => {
        warn(leftBehind);
      }),
    [onLeftBehind, warn, leftBehind],
  );
  if (!wasOpen) return null;
  return (
    <CatchBoundary getResetKey={() => 0} errorComponent={GiveUp}>
      <Suspense>
        <SignInWindow />
      </Suspense>
    </CatchBoundary>
  );
}

/** The window cannot be shown. The request fails then, and says itself that the session has ended. */
function GiveUp() {
  const { request } = useSession();
  const isOpen = useSyncExternalStore(request.subscribe, request.isOpen);
  useEffect(() => {
    if (isOpen) request.answer(false);
  }, [isOpen, request]);
  return null;
}

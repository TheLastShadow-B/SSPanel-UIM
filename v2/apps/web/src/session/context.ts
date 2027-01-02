import { createContext, use, useSyncExternalStore } from 'react';
import type { Account, AppSession, SessionState } from './session.ts';

export const SessionContext = createContext<AppSession | null>(null);

export function useSession(): AppSession {
  const session = use(SessionContext);
  if (!session) throw new Error('the app has no session');
  return session;
}

export function useSessionState(): SessionState {
  const { subscribe, state } = useSession();
  return useSyncExternalStore(subscribe, state);
}

/** Who is signed in. Only for what is shown when somebody is, which is every page. */
export function useAccount(): Account {
  const state = useSessionState();
  if (state.kind !== 'somebody') throw new Error('nobody is signed in');
  return state.session.account;
}

/**
 * Whether the window is open that asks for the password, because the session has ended. What a page has asked then is not
 * on its way: it waits for somebody to sign in.
 */
export function useIsSigningIn(): boolean {
  const { request } = useSession();
  return useSyncExternalStore(request.subscribe, request.isOpen);
}

/**
 * Connects the API client, which finds out that the session has ended, with the window that asks to sign in. It stands
 * apart from that window, so that an app can start without the code of windows and forms.
 */
export interface SignInRequest {
  /** Asks, and says whether the person signed in. Give this to the API client. */
  readonly ask: () => Promise<boolean>;
  readonly answer: (signedIn: boolean) => void;
  readonly subscribe: (changed: () => void) => () => void;
  readonly isOpen: () => boolean;
}

export function createSignInRequest(): SignInRequest {
  let answerTo: ((signedIn: boolean) => void) | null = null;
  const watchers = new Set<() => void>();
  const tell = (): void => {
    for (const watcher of watchers) watcher();
  };
  return {
    ask: () =>
      new Promise((resolve) => {
        answerTo?.(false);
        answerTo = resolve;
        tell();
      }),
    answer: (signedIn) => {
      answerTo?.(signedIn);
      answerTo = null;
      tell();
    },
    subscribe: (changed) => {
      watchers.add(changed);
      return () => {
        watchers.delete(changed);
      };
    },
    isOpen: () => answerTo !== null,
  };
}

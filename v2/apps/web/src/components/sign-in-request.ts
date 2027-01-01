/**
 * Connects the API client, which finds out that the session has ended, with the window that asks to sign in. It stands
 * apart from that window, so that an app can start without the code of windows and forms.
 */
export interface SignInRequest {
  /** Asks, and says whether the person signed in. While it asks already, it waits for the same answer. */
  readonly ask: () => Promise<boolean>;
  readonly answer: (signedIn: boolean) => void;
  readonly subscribe: (changed: () => void) => () => void;
  readonly isOpen: () => boolean;
}

export function createSignInRequest(): SignInRequest {
  let asked: PromiseWithResolvers<boolean> | null = null;
  const watchers = new Set<() => void>();
  const tell = (): void => {
    for (const watcher of watchers) watcher();
  };
  return {
    ask: () => {
      if (asked) return asked.promise;
      asked = Promise.withResolvers<boolean>();
      const { promise } = asked;
      tell();
      return promise;
    },
    answer: (signedIn) => {
      if (!asked) return;
      asked.resolve(signedIn);
      asked = null;
      tell();
    },
    subscribe: (changed) => {
      watchers.add(changed);
      return () => {
        watchers.delete(changed);
      };
    },
    isOpen: () => asked !== null,
  };
}

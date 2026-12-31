import type { Surroundings } from './session.ts';

/** The real browser. Both apps share one address, so their tabs hear each other too. */
export function browser(): Surroundings {
  const channel = new BroadcastChannel('panel-session');
  return {
    channel: {
      tell: (message) => {
        channel.postMessage(message);
      },
      listen: (hear) => {
        channel.addEventListener('message', ({ data }) => {
          hear(data);
        });
      },
    },
    loadAnew: (where) => {
      // the address can hold what somebody searched for, so signing out does not stay there
      if (where === 'start') window.location.replace(import.meta.env.BASE_URL);
      else window.location.reload();
    },
    isAtWork: () => navigator.userActivation.isActive,
  };
}

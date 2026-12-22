import { openDraftStore, type DraftStore } from './DraftStore';

type SessionResult = 'busy' | 'unsupported' | 'closed';

// The lock covers the same origin and browser profile as the draft database.
// Acquire it before reading anything, including an emergency recovery copy.
export async function runWritingSession(
  start: (store: DraftStore) => void,
): Promise<SessionResult> {
  if (!navigator.locks || !crypto.subtle) return 'unsupported';

  let ended = false;
  const closed = new Promise<void>((resolve) => {
    window.addEventListener(
      'pagehide',
      () => {
        ended = true;
        resolve();
      },
      { once: true },
    );
  });

  return navigator.locks.request(
    'typewriter-app:active',
    { mode: 'exclusive', ifAvailable: true },
    async (lock): Promise<SessionResult> => {
      if (!lock) return 'busy';
      const store = await openDraftStore();
      try {
        if (!ended) start(store);
        // Keep ownership even while clearing or offering a read-only export.
        await closed;
        return 'closed';
      } finally {
        store.close();
      }
    },
  );
}

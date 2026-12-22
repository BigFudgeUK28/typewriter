export type SaveState = 'saving' | 'saved' | 'conflict' | 'failed';

type WriteDraft = (expected: string, next: string) => Promise<boolean>;

export function createAutosave(
  initial: string,
  write: WriteDraft,
  report: (state: SaveState) => void,
) {
  let saved = initial;
  let latest = initial;
  let pending: Promise<void> | undefined;
  let stopped = false;

  async function flush(): Promise<void> {
    report('saving');

    while (saved !== latest) {
      // More input can arrive while the storage transaction is in progress.
      const snapshot = latest;
      let written: boolean;

      try {
        written = await write(saved, snapshot);
      } catch {
        stopped = true;
        report('failed');
        return;
      }

      if (!written) {
        stopped = true;
        report('conflict');
        return;
      }

      saved = snapshot;
    }

    pending = undefined;
    report('saved');
  }

  return (text: string): Promise<void> => {
    // A caller about to clear the draft must also wait for an identical pending save.
    if (stopped || text === latest) return pending ?? Promise.resolve();

    latest = text;
    pending ??= flush();
    return pending;
  };
}

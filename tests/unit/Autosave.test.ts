import { describe, expect, it, vi } from 'vitest';
import { createAutosave } from '../../src/core/Autosave';

describe('createAutosave', () => {
  it('skips unchanged drafts and resumes from the last confirmed save', async () => {
    const write = vi.fn().mockResolvedValue(true);
    const report = vi.fn();
    const save = createAutosave('Æ', write, report);

    await save('Æ');
    expect(write).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();

    await save('Æø');
    await save('Æø');
    await save('Æøå\n');

    expect(write.mock.calls).toEqual([
      ['Æ', 'Æø'],
      ['Æø', 'Æøå\n'],
    ]);
    expect(report.mock.calls).toEqual([['saving'], ['saved'], ['saving'], ['saved']]);
  });

  it('waits for the latest snapshot even when the caller repeats the pending text', async () => {
    let complete!: (success: boolean) => void;
    const write = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          complete = resolve;
        }),
    );
    const report = vi.fn();
    const save = createAutosave('A', write, report);

    const first = save('AB');
    void save('ABC');
    void save('ABCD');
    const flushed = save('ABCD');

    expect(flushed).toBe(first);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('A', 'AB');

    complete(true);
    await Promise.resolve();

    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith('AB', 'ABCD');
    expect(report.mock.calls).toEqual([['saving']]);

    complete(true);
    await flushed;

    expect(report.mock.calls).toEqual([['saving'], ['saved']]);
  });

  it('stops saving queued input when another tab has changed the draft', async () => {
    const write = vi.fn().mockResolvedValue(false);
    const report = vi.fn();
    const save = createAutosave('A', write, report);

    void save('AB');
    await save('ABC');
    await save('ABCD');

    expect(write).toHaveBeenCalledTimes(1);
    expect(report.mock.calls).toEqual([['saving'], ['conflict']]);
  });

  it('reports failure once and never marks unsaved text as saved', async () => {
    const write = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValue(new Error('Full'));
    const report = vi.fn();
    const save = createAutosave('', write, report);

    void save('A');
    await save('AB');
    await save('ABC');

    expect(write).toHaveBeenCalledTimes(2);
    expect(report.mock.calls).toEqual([['saving'], ['failed']]);
  });
});

import { describe, expect, it } from 'vitest';
import { nextDraft } from '../../src/core/InputRules';

describe('nextDraft', () => {
  it('accepts a first character and subsequent Danish text', () => {
    const first = nextDraft('', 'Æ', 'insertText');

    expect(first).toBe('Æ');

    expect(nextDraft(first, 'Æblegrød på Østerbro', 'insertText')).toBe(
      'Æblegrød på Østerbro',
    );
  });

  it('preserves spaces and blank lines', () => {
    expect(nextDraft('A  ', 'A  \n', 'insertLineBreak')).toBe('A  \n');

    expect(nextDraft('A  \n', 'A  \n\n', 'insertParagraph')).toBe('A  \n\n');
  });

  it('accepts a completed composition without rewriting existing characters', () => {
    const draft = 'Æøå e\u0301 ';
    const extended = draft + '日本語 🧑‍💻';

    expect(nextDraft(draft, extended, 'insertFromComposition')).toBe(extended);
    expect(nextDraft(draft, 'Æøå é 日本語', 'insertFromComposition')).toBe(draft);
  });

  it('rejects a shorter, replaced or internally edited draft', () => {
    for (const candidate of ['AB', 'XYZ', 'AXBC', 'abc']) {
      expect(nextDraft('ABC', candidate, 'insertText')).toBe('ABC');
    }
  });

  it('rejects forbidden actions even when they add a suffix', () => {
    for (const type of [
      'insertFromPaste',
      'insertFromDrop',
      'insertReplacementText',
      'insertCompositionText',
      'deleteCompositionText',
      'deleteByCut',
      'deleteByDrag',
      'deleteContentBackward',
      'deleteContentForward',
      'historyUndo',
      'historyRedo',
      'unknown',
    ]) {
      expect(nextDraft('ABC', 'ABCD', type)).toBe('ABC');
    }
  });
});

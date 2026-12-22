import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Draft' })).toBeEditable();
});

test('preserves Danish text and newlines', async ({ page }) => {
  const draft = page.getByRole('textbox', { name: 'Draft' });

  await draft.focus();
  await page.keyboard.insertText('Æblegrød på Østerbro');
  await draft.press('Enter');
  await page.keyboard.insertText('æøå ÆØÅ');

  await expect(draft).toHaveValue('Æblegrød på Østerbro\næøå ÆØÅ');
});

test('typing stays at the end and editing fails', async ({ page }) => {
  const draft = page.getByRole('textbox', { name: 'Draft' });

  await draft.pressSequentially('ABC');

  await draft.press('Home');
  await draft.press('d');

  await draft.press('Control+a');
  await draft.press('e');

  await expect(draft).toHaveValue('ABCde');

  const keys = [
    'Backspace',
    'Control+Backspace',
    'Delete',
    'Control+z',
    'Control+y',
    'Control+Shift+z',
  ];

  for (const key of keys) {
    await draft.press(key);
    await expect(draft).toHaveValue('ABCde');
  }
});

test('commits an IME candidate once and drops a cancelled preview', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Uses native Chromium IME commands');
  const draft = page.getByRole('textbox', { name: 'Draft' });
  await draft.pressSequentially('caf');

  const session = await page.context().newCDPSession(page);
  const compose = (text: string) =>
    session.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });

  await compose('e');
  await expect(draft).toHaveValue('cafe');
  await session.send('Input.insertText', { text: 'é' });
  await expect(draft).toHaveValue('café');

  await compose('x');
  await expect(draft).toHaveValue('caféx');
  await compose('');
  await session.detach();

  await expect(draft).toHaveValue('café');
  await draft.press('Backspace');
  await expect(draft).toHaveValue('café');
});

test('cancels clipboard, drag and replacement events', async ({ page }) => {
  const draft = page.getByRole('textbox', { name: 'Draft' });
  const allowed = await draft.evaluate((area) => {
    const events = ['paste', 'cut', 'drop', 'dragover', 'dragstart'].map(
      (type) => new Event(type, { cancelable: true }),
    );
    events.push(
      new InputEvent('beforeinput', {
        cancelable: true,
        inputType: 'insertReplacementText',
      }),
    );
    return events.filter((event) => area.dispatchEvent(event)).map((event) => event.type);
  });

  expect(allowed).toEqual([]);
});

test('repairs a forbidden change even if beforeinput never fired', async ({ page }) => {
  const draft = page.getByRole('textbox', { name: 'Draft' });

  await draft.pressSequentially('ABC');

  await draft.evaluate((area: HTMLTextAreaElement) => {
    area.value += 'pasted';

    area.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' }));
  });

  await expect(draft).toHaveValue('ABC');
});

test('a composition cannot commit an unrelated forbidden input', async ({ page }) => {
  const draft = page.getByRole('textbox', { name: 'Draft' });
  await draft.pressSequentially('ABC');
  await draft.evaluate((area: HTMLTextAreaElement) => {
    area.dispatchEvent(new CompositionEvent('compositionstart'));
    area.value += 'e';
    area.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText' }));
    area.value += 'pasted';
    area.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' }));
    area.dispatchEvent(new CompositionEvent('compositionend', { data: 'e' }));
  });

  await expect(draft).toHaveValue('ABC');
  await draft.press('d');
  await expect(draft).toHaveValue('ABCd');
});

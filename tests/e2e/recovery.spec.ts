import { expect, test, type Page } from '@playwright/test';
import { clearDraft, expectSaved, exportDraft, openDraft } from './helpers';

test('the textarea is locked even before the application starts', async ({ page }) => {
  await page.route('**/src/main.ts*', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#draft')).toBeDisabled();
});

test('restores paragraphs and ignores later attempts to edit them', async ({ page }) => {
  const draft = await openDraft(page);
  const text = 'Æblegrød  \n\nØsterbro';
  await page.keyboard.insertText(text);
  await draft.press('Backspace');
  await expectSaved(page);
  await page.reload();
  await expect(draft).toBeEditable();
  await expect(draft).toHaveValue(text);
  await draft.press('Control+a');
  await draft.press('Delete');
  await draft.press('Home');
  await draft.press('x');
  await expectSaved(page);
  await page.reload();
  await expect(draft).toHaveValue(text + 'x');
});

test('storage unavailable at launch keeps typing locked until a retry', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('blocked')) return;
    sessionStorage.setItem('blocked', 'once');
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new Error('Storage unavailable');
      },
    });
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Could not open');
  await expect(page.locator('#draft')).toBeDisabled();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#draft')).toBeEditable();
});

test('a browser without session locking cannot start an unprotected draft', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText(/browser/i);
  await expect(page.locator('#draft')).toBeDisabled();
  await expect(page.locator('#export')).toBeDisabled();
  await expect(page.locator('#new-draft')).toBeDisabled();
});

async function abortWrites(page: Page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      this.transaction.abort();
      return request;
    };
  });
}

for (const action of ['save', 'clear']) {
  test(`a failed ${action} preserves the last save and allows emergency export`, async ({
    page,
    context,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (error) => pageErrors.push(error));
    const draft = await openDraft(page);
    await draft.press('a');
    await expectSaved(page);
    await abortWrites(page);

    if (action === 'save') await page.keyboard.insertText('bc');
    else await clearDraft(page);

    const text = action === 'save' ? 'abc' : 'a';
    await expect(page.getByRole('alert')).toContainText('Export or copy');
    await expect(draft).toHaveValue(text);
    await expect(draft).toHaveJSProperty('readOnly', true);
    await draft.press('Control+a');
    await expect(draft).toHaveJSProperty('selectionStart', 0);
    await expect(draft).toHaveJSProperty('selectionEnd', text.length);
    await expect(page.locator('#new-draft')).toBeDisabled();

    expect(await exportDraft(page, '.txt')).toEqual(Buffer.from(text, 'utf8'));
    await expect(draft).toHaveJSProperty('readOnly', true);

    const other = await context.newPage();
    await other.goto('/');
    await expect(other.getByRole('alert')).toContainText(/another window/i);
    await expect(other.locator('#draft')).toBeDisabled();
    await page.close();
    const reopened = await openDraft(other);
    await expect(reopened).toHaveValue('a');
    expect(pageErrors).toEqual([]);
  });
}

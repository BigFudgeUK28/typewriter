import { expect, test, type Page } from '@playwright/test';
import { clearDraft, expectSaved, exportDraft, openDraft } from './helpers';

type Fixture = string | { text?: string; revision?: number } | null;

// Preserve other fields so a one-field change tests that field's integrity.
async function writeFixture(page: Page, value: Fixture, legacy = false, key = 'active') {
  await page.evaluate(
    ({ value, legacy, key }) =>
      new Promise<void>((resolve, reject) => {
        const request = legacy
          ? indexedDB.open('typewriter-app', 1)
          : indexedDB.open('typewriter-app');
        request.onupgradeneeded = () => request.result.createObjectStore('drafts');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('drafts', 'readwrite');
          const store = tx.objectStore('drafts');
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          const read = store.get(key);
          read.onsuccess = () => {
            if (value === null) store.delete(key);
            else if (typeof value === 'string') store.put(value, key);
            else store.put({ ...read.result, ...value }, key);
          };
          db.close();
        };
      }),
    { value, legacy, key },
  );
}

const original = 'Æblegrød\nPå Østerbro';

test('a failed upgrade offers a read-only copy and can safely retry', async ({
  page,
}) => {
  await page.goto('/icons/typewriter.svg');
  await writeFixture(page, original, true);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('failedOnce')) return;
    sessionStorage.setItem('failedOnce', 'yes');
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (args[1] === 'integrity') this.transaction.abort();
      return request;
    };
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText(/could not check/i);
  await expect(page.locator('#draft')).toHaveJSProperty('readOnly', true);
  await expect(page.locator('#new-draft')).toBeDisabled();
  expect((await exportDraft(page, '.txt')).toString()).toBe(original);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#draft')).toBeEditable();
  await expect(page.locator('#draft')).toHaveValue(original);
});

test('a missing integrity record cannot turn a protected draft into a legacy draft', async ({
  page,
}) => {
  const draft = await openDraft(page);
  await page.keyboard.insertText(original);
  await expectSaved(page);
  await writeFixture(page, null, false, 'integrity');
  await page.reload();
  await expect(page.getByRole('alert')).toContainText(/could not verify/i);
  await expect(draft).toHaveJSProperty('readOnly', true);
  await expect(draft).toHaveValue(original);
});

for (const format of ['string', 'record']) {
  test(`upgrades a legacy ${format} draft and protects it immediately`, async ({
    page,
  }) => {
    // Seed the old database before Typewriter runs for the first time.
    await page.goto('/icons/typewriter.svg');
    const value = format === 'string' ? original : { text: original, revision: 7 };
    await writeFixture(page, value, true);
    const draft = await openDraft(page);
    await expect(draft).toHaveValue(original);
    await writeFixture(page, { text: 'Changed' });
    await page.reload();
    await expect(page.getByRole('alert')).toContainText(/could not verify/i);
    await expect(draft).toHaveJSProperty('readOnly', true);
  });
}

for (const [change, fixture, recovered] of [
  ['modified text', { text: 'Æblegrød\nPå Vesterbro' }, 'Æblegrød\nPå Vesterbro'],
  ['modified revision', { revision: 9000 }, original],
  ['a legacy string after migration', original, original],
  ['a missing active record', null, ''],
] as const) {
  test(`warns about ${change} and requires confirmation to start over`, async ({
    page,
  }) => {
    const draft = await openDraft(page);
    await page.keyboard.insertText(original);
    await expectSaved(page);
    await writeFixture(page, fixture);
    await page.reload();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText(/could not verify/i);
    await expect(draft).toHaveJSProperty('readOnly', true);
    await expect(draft).toHaveValue(recovered);
    if (recovered) {
      expect((await exportDraft(page, '.txt')).toString()).toBe(recovered);
      await expect(alert).toContainText(/could not verify/i);
    }

    await page.getByRole('button', { name: 'New draft' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.reload();
    await expect(alert).toContainText(/could not verify/i);
    await expect(draft).toHaveValue(recovered);

    await clearDraft(page);
    await expect(draft).toBeEditable();
    await expect(draft).toHaveValue('');
    await draft.press('a');
    await expectSaved(page);
    await page.reload();
    await expect(draft).toBeEditable();
    await expect(draft).toHaveValue('a');
  });
}

test('an unexpected change during writing pauses saves and preserves both copies', async ({
  page,
}) => {
  const draft = await openDraft(page);
  await page.keyboard.insertText(original);
  await expectSaved(page);
  await writeFixture(page, { text: 'Changed' });
  await draft.press('x');
  await expect(page.getByRole('alert')).toContainText(/changed/i);
  await expect(draft).toHaveJSProperty('readOnly', true);
  expect((await exportDraft(page, '.txt')).toString()).toBe(original + 'x');
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await expect(page.getByRole('alert')).toContainText(/could not verify/i);
  await expect(draft).toHaveValue('Changed');
});

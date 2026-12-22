import { expect, test, type Page } from '@playwright/test';
import { clearDraft, expectSaved, exportDraft, openDraft } from './helpers';

test('export downloads the exact UTF-8 draft without clearing it', async ({ page }) => {
  const draft = await openDraft(page);
  const button = page.getByRole('button', { name: 'Export', exact: true });
  await expect(button).toBeDisabled();
  await expect(page.getByRole('button', { name: 'New draft' })).toBeDisabled();
  const text = '  Æblegrød på Østerbro…  \n\næøå ÆØÅ – café 🌊\n';
  await page.keyboard.insertText(text);

  expect(await exportDraft(page, '.txt')).toEqual(Buffer.from(text, 'utf8'));
  await expect(draft).toHaveValue(text);
  await draft.press('b');
  await expectSaved(page);
  await page.reload();
  await expect(draft).toHaveValue(text + 'b');
});

test('rich text exports Danish and supplementary characters as RTF', async ({ page }) => {
  const draft = await openDraft(page);
  const text = 'Æblegrød 🌊';
  await page.keyboard.insertText(text);
  const rtf = (await exportDraft(page, '.rtf')).toString('utf8');
  expect(rtf).toMatch(/^\{\\rtf1/);
  expect(rtf).toContain('\\u198');
  expect(rtf).toContain('\\u-10180');
  expect(rtf).toContain('\\u-8438');
  await expect(draft).toHaveValue(text);
});

for (const [extension, documentPart] of [
  ['.docx', 'word/document.xml'],
  ['.odt', 'content.xml'],
] as const) {
  test(`exports a document package for ${extension}`, async ({ page }) => {
    const draft = await openDraft(page);
    await page.keyboard.insertText('Æblegrød\n\nPå Østerbro');
    const file = await exportDraft(page, extension);
    expect(file.subarray(0, 4)).toEqual(Buffer.from('PK\x03\x04'));
    expect(file.includes(documentPart)).toBe(true);
    await expect(draft).toHaveValue('Æblegrød\n\nPå Østerbro');
  });
}

test('export menu supports keyboard navigation, Escape and outside dismissal', async ({
  page,
}) => {
  const draft = await openDraft(page);
  await draft.press('a');
  const trigger = page.getByRole('button', { name: 'Export', exact: true });
  const menu = page.getByRole('menu');
  const items = menu.getByRole('menuitem');
  await trigger.press('ArrowDown');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(items).toHaveCount(4);
  await expect(items.first()).toBeFocused();
  await expect(items.nth(0)).toHaveAccessibleName(/\.txt/i);
  await expect(items.nth(1)).toHaveAccessibleName(/\.rtf/i);
  await expect(items.nth(2)).toHaveAccessibleName(/\.docx/i);
  await expect(items.nth(3)).toHaveAccessibleName(/\.odt/i);

  await page.keyboard.press('ArrowUp');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(menu).toBeVisible();
  await draft.click();
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  await trigger.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  const pending = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  expect((await pending).suggestedFilename()).toMatch(/\.rtf$/);
  await expect(menu).toBeHidden();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue('a');
});

test('cancel and Escape keep the draft, explicit clear starts a fresh session', async ({
  page,
}) => {
  const draft = await openDraft(page);
  await page.keyboard.insertText('First draft');
  const start = page.getByRole('button', { name: 'New draft' });
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await start.click();
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(draft).toBeFocused();
  await start.click();
  await cancel.click();
  await expectSaved(page);
  await page.reload();
  await expect(draft).toHaveValue('First draft');

  await clearDraft(page);
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue('');
  await expect(start).toBeDisabled();
  await expect(page.locator('#export')).toBeDisabled();
  await page.reload();
  await expect(draft).toBeEditable();
  await expect(draft).toHaveValue('');
  await page.keyboard.insertText('Second draft');
  await expectSaved(page);
  await page.reload();
  await expect(draft).toHaveValue('Second draft');
});

test('clearing while the last save is pending cannot resurrect a draft', async ({
  page,
}) => {
  const draft = await openDraft(page);
  // Submit the clear in the input event's task, before IndexedDB can complete its write.
  await draft.evaluate((area: HTMLTextAreaElement) => {
    area.value = 'Pending';
    area.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
    document.querySelector<HTMLButtonElement>('#new-draft')!.click();
    document.querySelector<HTMLButtonElement>('#clear')!.click();
  });
  await expect(draft).toHaveValue('');
  await page.keyboard.insertText('Fresh');
  await expectSaved(page);
  await page.reload();
  await expect(draft).toHaveValue('Fresh');
});

async function expectBlocked(page: Page) {
  await expect(page.getByRole('alert')).toContainText(/another window/i);
  await expect(page.locator('#draft')).toBeDisabled();
  await expect(page.locator('#draft')).toHaveValue('');
  await expect(page.locator('#export')).toBeDisabled();
  await expect(page.locator('#new-draft')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
}

test('a second tab can only access the latest draft after the writer closes', async ({
  page,
  context,
}) => {
  const draft = await openDraft(page);
  await page.keyboard.insertText('Draft');
  await expectSaved(page);
  const other = await context.newPage();
  await other.goto('/');
  await expectBlocked(other);

  await draft.press('x');
  await expectSaved(page);
  await page.close();
  await other.getByRole('button', { name: 'Try again' }).click();
  await expect(other.locator('#draft')).toBeEditable();
  await expect(other.locator('#draft')).toHaveValue('Draftx');
  expect((await exportDraft(other, '.txt')).toString()).toBe('Draftx');
});

test('simultaneous launches elect one writer who keeps the lock across clear', async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await Promise.all([page.goto('/'), other.goto('/')]);
  await page.locator('#draft:enabled, #retry:visible').waitFor();
  const [owner, blocked] = (await page.locator('#draft').isEditable())
    ? [page, other]
    : [other, page];
  await expect(owner.locator('#draft')).toBeEditable();
  await expectBlocked(blocked);

  await owner.locator('#draft').press('a');
  await expectSaved(owner);
  await clearDraft(owner);
  await blocked.reload();
  await expectBlocked(blocked);
  await expect(owner.locator('#draft')).toBeEditable();
});

test('returning via browser history cannot restore an outdated session', async ({
  page,
  context,
}) => {
  const draft = await openDraft(page);
  await draft.press('a');
  await expectSaved(page);
  await page.goto('about:blank');

  const other = await context.newPage();
  const current = await openDraft(other);
  await current.press('b');
  await expectSaved(other);
  await page.goBack();
  await expectBlocked(page);
  await expect(current).toHaveValue('ab');
});

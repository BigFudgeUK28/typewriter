import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';

export async function openDraft(page: Page) {
  await page.goto('/');
  const draft = page.getByRole('textbox', { name: 'Draft' });
  await expect(draft).toBeEditable();
  return draft;
}

export async function expectSaved(page: Page) {
  await expect(page.locator('#save-status')).toHaveAttribute('data-state', 'saved');
}

export async function exportDraft(
  page: Page,
  extension: '.txt' | '.rtf' | '.docx' | '.odt',
) {
  const trigger = page.getByRole('button', { name: 'Export', exact: true });
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const menu = page.getByRole('menu');
  const pending = page.waitForEvent('download');
  await menu.getByRole('menuitem', { name: extension }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(/^draft-\d{4}-\d{2}-\d{2}-\d{6}\.[a-z]+$/);
  expect(file.suggestedFilename().endsWith(extension)).toBe(true);
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('textbox', { name: 'Draft' })).toBeFocused();
  return readFile(await file.path());
}

export async function clearDraft(page: Page) {
  await page.getByRole('button', { name: 'New draft' }).click();
  await page.getByRole('button', { name: 'Clear draft' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

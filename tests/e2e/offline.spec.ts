import { expect, test } from '@playwright/test';
import { expectSaved, exportDraft } from './helpers';

test('a cached installation loads the current online page without losing the draft', async ({
  page,
  context,
}) => {
  await page.goto('./');
  const draft = page.locator('#draft');
  await expect(draft).toBeEditable();
  await draft.press('a');
  await expectSaved(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  // Simulate a new deployment after the worker has cached the original HTML.
  const home = page.url();
  const index = new URL('index.html', home).href;
  await context.route(
    (url) => url.href === home || url.href === index,
    async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        '<title>Typewriter</title>',
        '<title>Updated version</title>',
      );
      await route.fulfill({ response, body });
    },
  );

  for (const url of [home, index]) {
    const navigation = await page.goto(url);
    expect(navigation?.fromServiceWorker()).toBe(true);
    await expect(page).toHaveTitle('Updated version');
    await expect(draft).toHaveValue('a');
    await expect(page.locator('#export')).toHaveAttribute('aria-haspopup', 'menu');
  }
});

test('the production app can reopen, write and recover a draft offline', async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto('./');
  const draft = page.getByRole('textbox', { name: 'Draft' });
  await expect(draft).toBeEditable();

  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  );
  expect(scope).toBe(baseURL);

  await draft.focus();
  await page.keyboard.insertText('Æblegrød');
  await expect(page.locator('#save-status')).toHaveAttribute('data-state', 'saved');
  await page.close();

  // A new page needs the entire app shell. The old page cannot supply it from memory.
  await context.setOffline(true);
  const offline = await context.newPage();
  const navigation = await offline.goto('./');
  expect(navigation?.fromServiceWorker()).toBe(true);

  const restored = offline.getByRole('textbox', { name: 'Draft' });
  await expect(restored).toHaveValue('Æblegrød');
  await restored.press('End');
  await restored.press('Enter');
  await offline.keyboard.insertText('På Østerbro');
  await expect(offline.locator('#save-status')).toHaveAttribute('data-state', 'saved');
  await offline.reload();
  await expect(restored).toHaveValue('Æblegrød\nPå Østerbro');

  const other = await context.newPage();
  await other.goto('./');
  await expect(other.getByRole('alert')).toContainText(/another window/i);
  await expect(other.locator('#draft')).toBeDisabled();
  await expect(other.locator('#draft')).toHaveValue('');
  await expect(other.locator('#export')).toBeDisabled();

  expect((await exportDraft(offline, '.txt')).toString()).toBe('Æblegrød\nPå Østerbro');
  expect((await exportDraft(offline, '.rtf')).toString()).toContain('\\rtf1');
  expect((await exportDraft(offline, '.docx')).includes('word/document.xml')).toBe(true);
  expect((await exportDraft(offline, '.odt')).includes('content.xml')).toBe(true);
  await expect(restored).toHaveValue('Æblegrød\nPå Østerbro');
  await offline.close();
  await other.getByRole('button', { name: 'Try again' }).click();
  await expect(other.locator('#draft')).toBeEditable();
  await expect(other.locator('#draft')).toHaveValue('Æblegrød\nPå Østerbro');
});

test('Edge reports no installability errors in a regular profile', async ({
  playwright,
  baseURL,
}) => {
  // Private windows cannot install apps. An empty path requests a temporary profile.
  const context = await playwright.chromium.launchPersistentContext('', {
    channel: 'msedge',
    baseURL,
  });
  try {
    const page = await context.newPage();
    await page.goto('./');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    const session = await context.newCDPSession(page);
    const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('the manifest launches within the app folder and all install icons load offline', async ({
  page,
  context,
}) => {
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();

  const manifest = await page
    .locator('link[rel="manifest"]')
    .evaluate(async (link: HTMLLinkElement) => {
      const response = await fetch(link.href);
      return response.json();
    });

  expect(manifest).toMatchObject({
    name: 'Typewriter',
    start_url: './',
    scope: './',
    display: 'standalone',
  });
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: '192x192' }),
      expect.objectContaining({ sizes: '512x512' }),
      expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
    ]),
  );

  for (const icon of manifest.icons) {
    const size = await page.evaluate(async (src: string) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return `${image.naturalWidth}x${image.naturalHeight}`;
    }, icon.src);
    expect(size).toBe(icon.sizes);
  }
});

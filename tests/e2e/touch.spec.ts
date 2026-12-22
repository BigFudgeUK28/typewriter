import { expect, test } from '@playwright/test';
import { expectSaved, openDraft } from './helpers';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 768, height: 1024 } });

test('a tap in earlier text keeps writing at the end after rotation', async ({
  page,
}) => {
  const draft = await openDraft(page);
  const text = 'Også i dag.\n'.repeat(60);
  await draft.tap();
  await page.keyboard.insertText(text);

  await page.setViewportSize({ width: 1024, height: 600 });
  await draft.tap({ position: { x: 80, y: 50 } });
  await page.keyboard.insertText('ÆØÅ');
  await expect(draft).toHaveValue(text + 'ÆØÅ');
  await expectSaved(page);
  const remaining = await draft.evaluate(
    (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
  );
  expect(Math.abs(remaining)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 320, height: 568 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.locator('#export').tap();
  const last = page.getByRole('menuitem', { name: /\.odt/ });
  await expect(last).toBeInViewport({ ratio: 1 });
  const pending = page.waitForEvent('download');
  await last.tap();
  expect((await pending).suggestedFilename()).toMatch(/\.odt$/);
  await expect(page.getByRole('menu')).toBeHidden();
  await page.locator('#new-draft').tap();
  await page.locator('#cancel').tap();
  await expect(draft).toHaveValue(text + 'ÆØÅ');
});

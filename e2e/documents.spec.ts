import type { Page } from '@playwright/test';

import { createDocument, expect, test } from './helpers';
import { OWNER } from './test-users';

test.use({ user: OWNER });

async function renameDocument(page: Page, title: string) {
  await page.getByAltText('edit').click();
  await page.getByPlaceholder('Enter title').fill(title);
  await page.keyboard.press('Enter');

  // The title shows while "saving..." is still in flight; the edit icon only returns once the save is done
  await expect(page.getByAltText('edit')).toBeVisible();
  await expect(page.locator('.document-title')).toHaveText(title);
}

test('renamed documents can be found with search', async ({ page }) => {
  await createDocument(page);
  const title = `Quarterly report ${Date.now()}`;
  await renameDocument(page, title);

  await page.goto(`/?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search your work' })).toContainText(title);

  await page.goto('/?q=no-document-has-this-title');
  await expect(page.getByText(/Nothing matches/)).toBeVisible();
});

test('Ctrl+K finds a document and opens it', async ({ page }) => {
  const roomId = await createDocument(page);
  const title = `Command menu ${Date.now()}`;
  await renameDocument(page, title);

  await page.goto('/');
  const input = page.getByPlaceholder('Search your work');
  // The shortcut works once the page's scripts have loaded, so keep pressing until it opens.
  await expect(async () => {
    await page.keyboard.press('Control+k');
    await expect(input).toBeVisible({ timeout: 1000 });
  }).toPass();
  await input.fill(title);
  await page.getByRole('option', { name: new RegExp(title) }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${roomId}`));
});

test('the card on the home page shows how the document starts', async ({ page }) => {
  const roomId = await createDocument(page);
  await page.locator('.editor-input').click();
  await page.keyboard.type('# Launch plan\nWe open on March 3.');
  await page.waitForTimeout(8000); // it saves what the card shows a few seconds after typing

  await page.goto('/');
  const card = page.getByRole('listitem').filter({ has: page.locator(`a[href="/documents/${roomId}"]`) });
  await expect(card.getByText('Launch plan')).toBeVisible();
  await expect(card.getByText('We open on March 3.')).toBeVisible();
});

test('older documents are still found when there are many newer ones', async ({ page }) => {
  await createDocument(page);
  const title = `Oldest ${Date.now()}`;
  await renameDocument(page, title);
  // Liveblocks lists 20 documents at a time, so now the oldest one is on the second page.
  // One after the other: each takes about 10 requests to Clerk, whose test keys allow 100 in 10 seconds.
  for (let i = 0; i < 20; i++) await createDocument(page);

  await page.goto(`/?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
});

test('owners can delete a document from the home page', async ({ page }) => {
  await createDocument(page);
  const title = `Delete me ${Date.now()}`;
  await renameDocument(page, title);

  await page.goto(`/?q=${encodeURIComponent(title)}`);
  // Not by role: an open dialog hides the list from those, so the row would seem gone
  const row = page.locator('li').filter({ hasText: title });
  await row.getByRole('button', { name: /^More for/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Delete document' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(row).toHaveCount(0);
});

test('deleting an open document returns to the home page', async ({ page }) => {
  const roomId = await createDocument(page);

  await page.locator('.toolbar-wrapper').getByRole('button').filter({ has: page.getByAltText('delete') }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(`a[href="/documents/${roomId}"]`)).toHaveCount(0);
});

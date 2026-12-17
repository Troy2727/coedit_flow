import type { Page } from '@playwright/test';

import { createDocument, editorOf, expect, openAs, test, waitForEditor } from './helpers';
import { GUEST, OWNER } from './test-users';

test.use({ user: OWNER });

async function invite(page: Page, email: string, role: 'can view' | 'can comment' | 'can edit') {
  await page.getByRole('button', { name: /share/i }).first().click();
  const dialog = page.getByRole('dialog');

  await dialog.getByLabel('Email address').fill(email);
  if (role !== 'can view') {
    await dialog.getByRole('combobox').first().click();
    await page.getByRole('option', { name: role }).click();
  }
  await dialog.getByRole('button', { name: 'Invite' }).click();
  await expect(dialog.getByText(email)).toBeVisible();

  await page.keyboard.press('Escape');
}

test('invited commenters can comment but not edit the text', async ({ page, browser }) => {
  const roomId = await createDocument(page);
  await editorOf(page).click();
  await page.keyboard.type('Please review this.', { delay: 20 });
  await invite(page, GUEST.email, 'can comment');

  const guest = await openAs(browser, GUEST);
  await guest.page.goto(`/documents/${roomId}`);
  await waitForEditor(guest.page);
  await expect(editorOf(guest.page)).toContainText('Please review this.');

  // Read-only text, like a viewer
  await expect(guest.page.getByText('Can comment', { exact: true })).toBeVisible();
  await expect(editorOf(guest.page)).toHaveAttribute('contenteditable', 'false');
  await expect(guest.page.getByRole('button', { name: 'Insert image' })).toHaveCount(0);
  await expect(guest.page.getByRole('button', { name: 'Version history' })).toHaveCount(0);
  await expect(guest.page.getByAltText('delete')).toHaveCount(0);
  await expect(guest.page.getByRole('button', { name: /share/i })).toBeDisabled();

  await editorOf(guest.page).click();
  await guest.page.keyboard.type('Not allowed', { delay: 20 });
  await expect(editorOf(guest.page)).not.toContainText('Not allowed');

  // But they can comment, and the owner sees it
  const composer = guest.page.locator('.comment-composer');
  await expect(composer).toBeVisible({ timeout: 120_000 });
  await composer.locator('[contenteditable="true"]').click();
  await guest.page.keyboard.type('Looks good to me', { delay: 20 });
  await composer.getByRole('button', { name: /send/i }).click();
  await expect(page.locator('.comment-thread').getByText('Looks good to me')).toBeVisible();
  await expect(editorOf(page)).not.toContainText('Not allowed');

  await guest.context.close();
});

test('the owner can make someone else the owner and stays on as an editor', async ({ page, browser }) => {
  const roomId = await createDocument(page);
  await invite(page, GUEST.email, 'can edit');

  await page.getByRole('button', { name: /share/i }).first().click();
  const guestRow = page.getByRole('dialog').getByRole('listitem').filter({ hasText: GUEST.email });
  await guestRow.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Make owner' }).click();

  const question = page.getByRole('dialog', { name: `Make ${GUEST.firstName} ${GUEST.lastName} the owner?` });
  await question.getByRole('button', { name: 'Make owner' }).click();
  await expect(question).toBeHidden();
  await expect(guestRow.getByText('Owner', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // The previous owner is an editor now: they can still share, but not delete or hand it over
  await page.reload();
  await waitForEditor(page);
  await expect(page.getByAltText('delete')).toHaveCount(0);
  await page.getByRole('button', { name: /share/i }).first().click();
  const ownerRow = page.getByRole('dialog').getByRole('listitem').filter({ hasText: OWNER.email });
  await expect(ownerRow.getByRole('combobox')).toHaveText('can edit');
  const newOwnerRow = page.getByRole('dialog').getByRole('listitem').filter({ hasText: GUEST.email });
  await expect(newOwnerRow.getByText('Owner', { exact: true })).toBeVisible();
  await expect(newOwnerRow.getByRole('combobox')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // The new owner can share, hand it back, and delete it
  const guest = await openAs(browser, GUEST);
  await guest.page.goto(`/documents/${roomId}`);
  await waitForEditor(guest.page);
  await guest.page.getByRole('button', { name: /share/i }).first().click();
  const previousOwnerRow = guest.page.getByRole('dialog').getByRole('listitem').filter({ hasText: OWNER.email });
  await previousOwnerRow.getByRole('combobox').click();
  await expect(guest.page.getByRole('option', { name: 'Make owner' })).toBeVisible();
  // One Escape per layer, each after the last one has closed: a second Escape while the
  // menu is still closing goes to the menu, and the open share window hides the page.
  await guest.page.keyboard.press('Escape');
  await expect(guest.page.getByRole('option', { name: 'Make owner' })).toBeHidden();
  await guest.page.keyboard.press('Escape');
  await expect(guest.page.getByRole('dialog')).toBeHidden();

  await guest.page.locator('.toolbar-wrapper').getByRole('button').filter({ has: guest.page.getByAltText('delete') }).click();
  await guest.page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(guest.page).toHaveURL(/\/$/);

  await guest.context.close();
});

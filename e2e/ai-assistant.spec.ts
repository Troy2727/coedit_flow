import type { Page } from '@playwright/test';

import { createDocument, editorOf, expect, openAs, test, waitForEditor, waitForSelection } from './helpers';
import { GUEST, OWNER } from './test-users';

// The test server answers with made-up text instead of calling Claude (AI_ASSISTANT_FAKE in
// playwright.config.ts): "Improve" adds " (improved)", "Translate" adds the language in brackets.

test.use({ user: OWNER });

/** Types a line into a new document and selects all of it. */
async function typeAndSelect(page: Page, text: string) {
  await editorOf(page).click();
  await page.keyboard.type(text, { delay: 20 });
  await page.keyboard.press('Shift+Home');
  await waitForSelection(page, text);
}

/** Opens the assistant on the current selection and returns its panel. */
async function openAssistant(page: Page) {
  await page.getByRole('button', { name: 'AI writing assistant' }).click();
  const panel = page.getByRole('dialog', { name: 'AI writing assistant' });
  await expect(panel).toBeVisible();
  return panel;
}

test('improve writing shows a preview, and Replace puts it in the document', async ({ page }) => {
  await createDocument(page);
  const editor = editorOf(page);
  await typeAndSelect(page, 'teh plan is good');

  const panel = await openAssistant(page);
  await panel.getByRole('button', { name: 'Improve writing' }).click();
  await expect(panel.getByRole('region', { name: 'AI result' })).toHaveText('teh plan is good (improved)');
  // Nothing changes until the result is accepted
  await expect(editor).toHaveText('teh plan is good');

  await panel.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(editor).toHaveText('teh plan is good (improved)');
});

test('translate into a chosen language and insert the result below', async ({ page }) => {
  await createDocument(page);
  const editor = editorOf(page);
  await typeAndSelect(page, 'Good morning');

  const panel = await openAssistant(page);
  await panel.getByLabel('Language').selectOption('French');
  await panel.getByRole('button', { name: 'Translate', exact: true }).click();
  await expect(panel.getByRole('region', { name: 'AI result' })).toHaveText('Good morning (French)');

  await panel.getByRole('button', { name: 'Insert below', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(editor.locator('p')).toHaveText(['Good morning', 'Good morning (French)']);
});

test('Discard leaves the text alone', async ({ page }) => {
  await createDocument(page);
  const editor = editorOf(page);
  await typeAndSelect(page, 'Keep this as it is');

  const panel = await openAssistant(page);
  await panel.getByRole('button', { name: 'Improve writing' }).click();
  await expect(panel.getByRole('region', { name: 'AI result' })).toHaveText('Keep this as it is (improved)');

  await panel.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(editor).toHaveText('Keep this as it is');
});

test('viewers get no AI button, and the server turns them away', async ({ page, browser }) => {
  const roomId = await createDocument(page);
  await expect(page.getByRole('button', { name: 'AI writing assistant' })).toBeVisible();

  // Invite the guest as a viewer
  await page.getByRole('button', { name: /share/i }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email address').fill(GUEST.email);
  await dialog.getByRole('button', { name: 'Invite' }).click();
  await expect(dialog.getByText(GUEST.email)).toBeVisible();
  await page.keyboard.press('Escape');

  const guest = await openAs(browser, GUEST);
  await guest.page.goto(`/documents/${roomId}`);
  await waitForEditor(guest.page);
  await expect(guest.page.getByText('View only')).toBeVisible();
  await expect(guest.page.getByRole('button', { name: 'AI writing assistant' })).toHaveCount(0);

  // Asking the server directly doesn't work either
  const status = await guest.page.evaluate(async (id) => {
    const response = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: id, action: 'improve', text: 'Let me in', language: 'English' }),
    });
    return response.status;
  }, roomId);
  expect(status).toBe(403);

  await guest.context.close();
});

test('in Suggesting mode, Replace is a suggestion that can be rejected', async ({ page }) => {
  await createDocument(page);
  const editor = editorOf(page);
  await page.getByRole('button', { name: 'Suggesting mode' }).click();
  await typeAndSelect(page, 'teh plan is good');

  const panel = await openAssistant(page);
  await panel.getByRole('button', { name: 'Improve writing' }).click();
  await panel.getByRole('button', { name: 'Replace', exact: true }).click();

  // The words typed while suggesting were this person's own suggestion, so they are swapped inside it
  await expect(editor.locator('ins')).toHaveText('teh plan is good (improved)');
  await page.getByRole('region', { name: 'Suggestions' }).getByRole('button', { name: 'Reject suggestion' }).click();
  await expect(editor).toHaveText('');
});

test('in Suggesting mode, Insert below is a suggestion, and rejecting removes its paragraph', async ({ page }) => {
  await createDocument(page);
  const editor = editorOf(page);
  await typeAndSelect(page, 'Good morning');
  await page.getByRole('button', { name: 'Suggesting mode' }).click();
  await editorOf(page).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await waitForSelection(page, 'Good morning');

  const panel = await openAssistant(page);
  await panel.getByRole('button', { name: 'Improve writing' }).click();
  await panel.getByRole('button', { name: 'Insert below', exact: true }).click();
  await expect(editor.locator('ins')).toHaveText('Good morning (improved)');

  await page.getByRole('region', { name: 'Suggestions' }).getByRole('button', { name: 'Reject suggestion' }).click();
  await expect(editor.locator('p')).toHaveText(['Good morning']);
});

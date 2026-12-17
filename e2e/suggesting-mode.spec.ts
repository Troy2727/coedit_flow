import type { Page } from '@playwright/test';

import { createDocument, editorOf, expect, test, waitForEditor, waitForSelection } from './helpers';
import { OWNER } from './test-users';

test.use({ user: OWNER });

const panelOf = (page: Page) => page.getByRole('region', { name: 'Suggestions' });
const modeButton = (page: Page) => page.getByRole('button', { name: 'Suggesting mode' });

/** Switches between Editing and Suggesting, then puts the caret back at the end of the line. */
async function switchMode(page: Page, suggesting: boolean) {
  await modeButton(page).click();
  await expect(modeButton(page)).toHaveAttribute('aria-pressed', String(suggesting));
  await editorOf(page).click();
  await page.keyboard.press('End');
}

/** Selects `word`, which must sit `charsFromEnd` characters before the end of the current line. */
async function selectBeforeEnd(page: Page, word: string, charsFromEnd: number) {
  await page.keyboard.press('End');
  for (let i = 0; i < charsFromEnd; i++) await page.keyboard.press('ArrowLeft');
  for (let i = 0; i < word.length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await waitForSelection(page, word);
}

test('typing while suggesting makes one insertion suggestion, which can be accepted', async ({ page }) => {
  await createDocument(page);
  const editor = editorOf(page);
  await editor.click();
  await page.keyboard.type('Hello world', { delay: 20 });

  await switchMode(page, true);
  await page.keyboard.type(' there', { delay: 20 });
  // Consecutive typing grows one suggestion rather than making one per letter
  await expect(editor.locator('ins')).toHaveCount(1);
  await expect(editor.locator('ins')).toHaveText(' there');
  await expect(editor.locator('ins')).toHaveAttribute('title', 'Suggested by Olivia Owner');
  await expect(panelOf(page)).toContainText('Olivia Owner');
  await expect(panelOf(page)).toContainText('Add there');

  // Backspace inside your own suggestion just takes the letter back
  await page.keyboard.press('Backspace');
  await expect(editor.locator('ins')).toHaveText(' ther');
  await page.keyboard.type('e', { delay: 20 });
  await expect(editor.locator('ins')).toHaveText(' there');

  await panelOf(page).getByRole('button', { name: 'Accept suggestion' }).click();
  await expect(editor).toHaveText('Hello world there');
  await expect(editor.locator('del, ins')).toHaveCount(0);
  await expect(panelOf(page)).toHaveCount(0);
});

test('deleting while suggesting marks text instead of removing it; typing over a selection suggests a replacement', async ({
  page,
}) => {
  await createDocument(page);
  const editor = editorOf(page);
  await editor.click();
  await page.keyboard.type('Keep this word', { delay: 20 });

  await switchMode(page, true);
  for (let i = 0; i < 'word'.length; i++) await page.keyboard.press('Backspace');
  await expect(editor.locator('del')).toHaveCount(1);
  await expect(editor.locator('del')).toHaveText('word');
  await expect(editor).toHaveText('Keep this word');
  await expect(panelOf(page)).toContainText('Delete word');

  // Rejecting keeps the text
  await panelOf(page).getByRole('button', { name: 'Reject suggestion' }).click();
  await expect(editor.locator('del')).toHaveCount(0);
  await expect(editor).toHaveText('Keep this word');
  await expect(panelOf(page)).toHaveCount(0);

  // Typing over "this" suggests replacing it
  await editor.click();
  await selectBeforeEnd(page, 'this', ' word'.length);
  await page.keyboard.type('that', { delay: 20 });
  await expect(editor.locator('del')).toHaveText('this');
  await expect(editor.locator('ins')).toHaveText('that');
  await expect(panelOf(page)).toContainText('Replace this with that');
  await panelOf(page).getByRole('button', { name: 'Accept suggestion' }).click();
  await expect(editor).toHaveText('Keep that word');
  await expect(editor.locator('del, ins')).toHaveCount(0);
});

test('switching back to editing types directly, and the choice is remembered', async ({ page }) => {
  await createDocument(page);
  const editor = editorOf(page);
  await expect(modeButton(page)).toHaveAttribute('aria-pressed', 'false');

  // Remembered per document on this device
  await modeButton(page).click();
  await expect(modeButton(page)).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await waitForEditor(page);
  await expect(modeButton(page)).toHaveAttribute('aria-pressed', 'true');

  await editor.click();
  await page.keyboard.type('Suggested', { delay: 20 });
  await expect(editor.locator('ins')).toHaveText('Suggested');

  await switchMode(page, false);
  await page.keyboard.type(' directly', { delay: 20 });
  await expect(editor).toHaveText('Suggested directly');
  await expect(editor.locator('ins')).toHaveText('Suggested');
  await expect(panelOf(page)).toContainText('Add Suggested');
});

import { setupClerkTestingToken } from '@clerk/testing/playwright';
import type { Browser, BrowserContext, Page } from '@playwright/test';

import { expect, test } from './helpers';
import { OWNER } from './test-users';

// The AI coding assistant in code sessions. The test server answers with made-up text instead of
// calling Claude (AI_ASSISTANT_FAKE in playwright.config.ts, see lib/codeAi.ts): "Fix bugs" puts
// "// Fixed by AI" above the code, "Explain" counts its lines, and "Ask" repeats the question.

test.use({ user: OWNER });

const editor = (page: Page) => page.getByRole('textbox', { name: /^Code( at this moment)?$/ });

/** The code on screen, without the names on other people's cursors and without suggested code. */
const codeOn = (page: Page) =>
  page.locator('.cm-line').evaluateAll((lines) =>
    lines
      .map((line) => {
        const copy = line.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.cm-person, .cm-placeholder, .cm-suggested-new').forEach((extra) => extra.remove());
        return copy.textContent;
      })
      .join('\n'),
  );

async function startSession(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New code session' }).click();
  await page.waitForURL(/\/code\/[^/]+$/);
  await expect(editor(page)).toBeVisible();
}

async function getJoinLink(page: Page) {
  await page.getByRole('button', { name: 'Invite' }).click();
  const link = await page.getByLabel('Join link').inputValue();
  await page.keyboard.press('Escape');
  return link;
}

const guests: BrowserContext[] = [];
test.afterEach(() => Promise.all(guests.splice(0).map((guest) => guest.close())));

/** A browser without an account. */
async function openAsGuest(browser: Browser, link: string) {
  const context = await browser.newContext();
  guests.push(context);
  const page = await context.newPage();
  await setupClerkTestingToken({ page });
  await page.goto(link);
  return page;
}

async function join(page: Page, name: string) {
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Join session' }).click();
  await expect(editor(page)).toBeVisible();
}

async function endSession(page: Page) {
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'End session' }).click();
}

/** Puts code into the editor the way a paste does. */
async function pasteCode(page: Page, code: string) {
  await editor(page).click();
  await editor(page).evaluate((box, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, code);
}

/** Selects the first line of the code. */
async function selectFirstLine(page: Page) {
  await editor(page).press('ControlOrMeta+Home');
  await editor(page).press('Shift+End');
}

/** Puts the cursor at the end, with nothing selected, so the assistant takes the whole file. */
async function selectNothing(page: Page) {
  await editor(page).press('ControlOrMeta+End');
}

async function openAssistant(page: Page) {
  await page.getByRole('button', { name: 'AI assistant' }).click();
  const panel = page.getByRole('dialog', { name: 'AI assistant' });
  await expect(panel).toBeVisible();
  return panel;
}

const CODE = 'const total = 1 - 2;\nconsole.log(total);';

test('the host fixes selected code, and Replace changes it for everyone', async ({ page, browser }) => {
  await startSession(page);
  await pasteCode(page, CODE);
  await expect.poll(() => codeOn(page)).toBe(CODE);
  const guest = await openAsGuest(browser, await getJoinLink(page));
  await join(guest, 'Gabriela');
  await expect.poll(() => codeOn(guest)).toBe(CODE);

  await selectFirstLine(page);
  const panel = await openAssistant(page);
  await expect(panel).toContainText('Works on the selected code (1 line)');
  await panel.getByRole('button', { name: 'Fix bugs', exact: true }).click();

  // A preview first: nothing changes until it is accepted
  const result = panel.getByRole('region', { name: 'AI result' });
  await expect(result.locator('del')).toHaveText('const total = 1 - 2;');
  await expect(result.locator('ins')).toHaveText('// Fixed by AI\nconst total = 1 - 2;');
  expect(await codeOn(page)).toBe(CODE);

  await panel.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(panel).toBeHidden();
  const fixed = '// Fixed by AI\nconst total = 1 - 2;\nconsole.log(total);';
  await expect.poll(() => codeOn(page)).toBe(fixed);
  await expect.poll(() => codeOn(guest)).toBe(fixed);
  // Everyone is told
  await expect(guest.getByText('Olivia used AI: Fix bugs')).toBeVisible();

  // Insert below keeps the code and adds the new version under it
  await selectFirstLine(page);
  const again = await openAssistant(page);
  await again.getByRole('button', { name: 'Improve', exact: true }).click();
  await expect(again.getByRole('region', { name: 'AI result' }).locator('ins')).toHaveText('// Improved by AI\n// Fixed by AI');
  await again.getByRole('button', { name: 'Insert below', exact: true }).click();
  await expect.poll(() => codeOn(guest)).toBe('// Fixed by AI\n// Improved by AI\n// Fixed by AI\nconst total = 1 - 2;\nconsole.log(total);');

  // One undo takes it back
  await editor(page).press('ControlOrMeta+z');
  await expect.poll(() => codeOn(guest)).toBe(fixed);

  // Discard changes nothing
  await selectFirstLine(page);
  const third = await openAssistant(page);
  await third.getByRole('button', { name: 'Add comments', exact: true }).click();
  await expect(third.getByRole('region', { name: 'AI result' })).toBeVisible();
  await third.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(third).toBeHidden();
  expect(await codeOn(page)).toBe(fixed);
});

test('Explain shows an answer and changes nothing, and Write tests adds tests to Run', async ({ page }) => {
  await startSession(page);
  await pasteCode(page, CODE);
  await expect.poll(() => codeOn(page)).toBe(CODE);

  await selectNothing(page);
  const panel = await openAssistant(page);
  await expect(panel).toContainText('the whole file');
  await panel.getByRole('button', { name: 'Explain', exact: true }).click();
  await expect(panel.getByRole('region', { name: 'AI answer' })).toHaveText('This TypeScript code has 2 lines.');
  await expect(panel.getByRole('button', { name: 'Replace', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toBeHidden();
  expect(await codeOn(page)).toBe(CODE);

  // The last run goes along as context
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Output' }).getByText('-1', { exact: true })).toBeVisible();
  const second = await openAssistant(page);
  await second.getByRole('button', { name: 'Explain', exact: true }).click();
  await expect(second.getByRole('region', { name: 'AI answer' })).toHaveText('This TypeScript code has 2 lines. It saw the last run.');
  await second.getByRole('button', { name: 'Close', exact: true }).click();

  const third = await openAssistant(page);
  await third.getByRole('button', { name: 'Write tests', exact: true }).click();
  const tests = third.getByRole('region', { name: 'AI result' });
  await expect(tests.getByRole('listitem')).toHaveText(['add(2, 3) should give 5', 'add(-1, 1) should give 0']);
  await third.getByRole('button', { name: 'Add as tests', exact: true }).click();
  await expect(third).toBeHidden();
  await expect(page.getByRole('region', { name: 'Output' }).getByText('add(2, 3)')).toBeVisible();
  expect(await codeOn(page)).toBe(CODE);
});

test('a guest has no AI until the host turns it on, and each use is recorded', async ({ page, browser }) => {
  await startSession(page);
  const roomId = page.url().split('/').pop()!;
  await pasteCode(page, CODE);
  const link = await getJoinLink(page);
  const guest = await openAsGuest(browser, link);
  await join(guest, 'Gabriela');
  await expect.poll(() => codeOn(guest)).toBe(CODE);

  // Off by default: no button, no notice, and the server says no as well
  await expect(page.getByRole('button', { name: 'AI assistant' })).toBeVisible();
  await expect(guest.getByRole('button', { name: 'AI assistant' })).toHaveCount(0);
  await expect(guest.getByRole('note').filter({ hasText: 'AI on' })).toHaveCount(0);
  const askDirectly = () =>
    guest.evaluate(
      async ({ id, joinKey }) => {
        const passResponse = await fetch(`/api/code-sessions/${id}/pass`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ joinKey, guestKey: localStorage.getItem('livedocs-guest-key'), name: 'Gabriela' }),
        });
        const { pass } = await passResponse.json();
        const response = await fetch(`/api/code-sessions/${id}/ai`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pass}` },
          body: JSON.stringify({ action: 'explain', language: 'typescript', code: 'let a = 1;' }),
        });
        return response.status;
      },
      { id: roomId, joinKey: link.split('/').pop()! },
    );
  expect(await askDirectly()).toBe(403);

  // Without a genuine pass, nobody gets in
  const forged = await guest.evaluate(async (id) => {
    const response = await fetch(`/api/code-sessions/${id}/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer made.up' },
      body: JSON.stringify({ action: 'explain', language: 'typescript', code: 'let a = 1;' }),
    });
    return response.status;
  }, roomId);
  expect(forged).toBe(401);

  // The host turns it on for everyone
  const panel = await openAssistant(page);
  const aiSwitch = panel.getByRole('switch', { name: /AI for everyone in this session/ });
  await expect(aiSwitch).not.toBeChecked();
  await aiSwitch.click();
  await expect(aiSwitch).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(guest.getByRole('note').filter({ hasText: 'AI on' })).toBeVisible();
  await expect(page.getByRole('note').filter({ hasText: 'AI on' })).toBeVisible();
  expect(await askDirectly()).toBe(200);

  // Now the guest can ask about the code, and the host is told what they asked
  await selectNothing(guest);
  const theirs = await openAssistant(guest);
  await expect(theirs.getByRole('switch')).toHaveCount(0);
  await theirs.getByLabel('Ask about this code').fill('What does it print?');
  await theirs.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(theirs.getByRole('region', { name: 'AI answer' })).toHaveText('You asked: What does it print?');
  await expect(page.getByText('Gabriela asked AI: "What does it print?"')).toBeVisible();
  await theirs.getByRole('button', { name: 'Close', exact: true }).click();

  // A guest's fix goes in for everyone too
  await selectFirstLine(guest);
  const fix = await openAssistant(guest);
  await fix.getByRole('button', { name: 'Fix bugs', exact: true }).click();
  await fix.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect.poll(() => codeOn(page)).toBe('// Fixed by AI\nconst total = 1 - 2;\nconsole.log(total);');
  await expect(page.getByText('Gabriela used AI: Fix bugs')).toBeVisible();

  // Turned off again, the guest loses it
  const again = await openAssistant(page);
  await again.getByRole('switch', { name: /AI for everyone in this session/ }).click();
  await page.keyboard.press('Escape');
  await expect(guest.getByRole('button', { name: 'AI assistant' })).toHaveCount(0);
  expect(await askDirectly()).toBe(403);

  // The replay keeps every use, so the host can review them
  await endSession(page);
  await expect(page.getByRole('button', { name: /Gabriela asks AI: "What does it print\?"/ }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /Gabriela uses AI: Fix bugs/ }).first()).toBeVisible();
});

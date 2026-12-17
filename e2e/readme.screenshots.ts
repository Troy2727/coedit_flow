// Generates the README screenshots in docs/images from the real app.
// Run with: npm run screenshots
import { setupClerkTestingToken } from '@clerk/testing/playwright';
import type { Page } from '@playwright/test';

import { createDocument, editorOf, expect, openAs, test, waitForEditor, waitForSelection } from './helpers';
import { GUEST, OWNER, type TestUser } from './test-users';

const OUT = 'docs/images';
const FRAMES = 'test-results/replay-frames';

// 1600 × 1000 pixels with large, readable text
test.use({ user: OWNER, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25 });

type Look = { firstName: string; lastName: string; face?: number };

const setLook = (page: Page, look: Look) =>
  page.evaluate(async ({ firstName, lastName, face }) => {
    const { user } = (window as any).Clerk;
    await user.update({ firstName, lastName });
    await user.setProfileImage({ file: face ? await (await fetch(`/assets/faces/${face}.webp`)).blob() : null });
  }, look);

const dressed: { page: Page; user: TestUser }[] = [];

/** Gives a test user a natural name and one of the app's faces while the pictures are taken. */
async function dress(page: Page, user: TestUser, look: Look) {
  dressed.push({ page, user });
  await setLook(page, look);
}

// The other tests know these people by their own names
test.afterEach(async () => {
  for (const { page, user } of dressed.splice(0)) await setLook(page, user);
});

async function renameDocument(page: Page, title: string) {
  await page.getByAltText('edit').click();
  await page.getByPlaceholder('Enter title').fill(title);
  await page.keyboard.press('Enter');
  await expect(page.getByAltText('edit')).toBeVisible();
}

/** Selects an exact phrase in the editor, independent of line wrapping. */
async function selectPhrase(page: Page, phrase: string) {
  await page.evaluate((text) => {
    const root = document.querySelector('.editor-input') as HTMLElement;
    root.focus();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent!.indexOf(text);
      if (start === -1) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + text.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    throw new Error(`Phrase not found: ${text}`);
  }, phrase);
  await waitForSelection(page, phrase);
}

async function writeSampleDocument(page: Page) {
  await editorOf(page).click();
  // Zero-delay synthetic typing can drop characters in the Lexical/Yjs sync
  // (reproducible on the pre-upgrade code too); 10ms per key syncs cleanly.
  const type = (text: string) => page.keyboard.type(text, { delay: 10 });
  const enter = () => page.keyboard.press('Enter');

  await type('# Q4 Product Launch');
  await enter();
  await type('Goals for the launch, owners, and the checklist we review every Monday. ');
  await type('Budget is approved and the brief lives in the design doc.');
  await enter();
  await type('## Milestones');
  await enter();
  await type('1. Private beta with 50 teams');
  await enter();
  await type('Public launch and press release');
  await enter();
  await type('Post-launch retrospective');
  await enter();
  await enter();
  await type('## Launch checklist');
  await enter();
  await type('[] Finalize pricing page');
  await enter();
  await type('Record the demo video');
  await enter();
  await type('Brief the support team');
  await enter();
  await enter();
  await type('## Risks');
  await enter();
  await type('- Onboarding flow still needs usability testing');
  await enter();
  await type('Load testing for real-time editing at 500+ users');
  await enter();
  await enter();
  await type('## Owners');
  await enter();

  const editor = editorOf(page);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('button', { name: 'Insert 3 × 3 table' }).click();
  const cells = ['Area', 'Owner', 'Status', 'Website', 'Olivia', 'On track', 'Press kit', 'Gabe', 'In review'];
  for (let i = 0; i < cells.length; i++) {
    await editor.locator('table').locator('th, td').nth(i).click();
    await type(cells[i]);
  }

  await editor.locator('li.editor-listitem-unchecked', { hasText: 'Finalize pricing page' }).click({ position: { x: 6, y: 10 } });

  await selectPhrase(page, 'approved');
  await page.keyboard.press('Control+b');
  await page.getByRole('button', { name: 'Highlight color' }).click();
  await page.getByRole('button', { name: '#6aa84f' }).click();

  await selectPhrase(page, 'design doc');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Paste or type a link').fill('example.com/design-doc');
  await page.getByRole('button', { name: 'Apply' }).click();
  await editor.getByText('Q4 Product Launch').click();
}

/** Types like a person, in small bursts. The editor indents by itself when a bracket is typed alone. */
async function writeCode(page: Page, lines: string[]) {
  for (let i = 0; i < lines.length; i++) {
    if (i) await page.keyboard.press('Enter');
    // An opening bracket never comes alone, or the editor would add the closing one
    for (const part of lines[i].match(/^}|.{2,3}(?=.{2}|$)|.+/g) ?? []) {
      await page.keyboard.insertText(part);
      await page.waitForTimeout(30 + Math.random() * 90);
    }
  }
  await page.waitForTimeout(1500);
}

test('capture a code session and its replay', async ({ page, browser }) => {
  test.setTimeout(300_000);
  await dress(page, OWNER, { firstName: 'Olivia', lastName: 'Martin', face: 6 });

  await page.goto('/');
  await page.getByRole('button', { name: 'New code session' }).click();
  await page.waitForURL(/\/code\/[^/]+$/);
  await page.getByRole('button', { name: 'Rename' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Merge overlapping meetings');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Invite' }).click();
  const link = await page.getByLabel('Join link').inputValue();
  await page.keyboard.press('Escape');

  // Two people without an account
  const codeOf = (person: Page) => person.getByRole('textbox', { name: 'Code', exact: true });
  const joinAs = async (name: string) => {
    const guest = await (await browser.newContext()).newPage();
    await setupClerkTestingToken({ page: guest });
    await guest.goto(link);
    await guest.getByLabel('Your name').fill(name);
    await guest.getByRole('button', { name: 'Join session' }).click();
    await codeOf(guest).click();
    return guest;
  };

  await codeOf(page).click();
  await writeCode(page, ['// Merge meetings that overlap, so free time is easy to see', 'type Meeting = { start: number; end: number };', '', '']);

  const theo = await joinAs('Theo');
  await theo.keyboard.press('ControlOrMeta+End');
  await writeCode(theo, ['function merge(meetings: Meeting[]) {', 'const sorted = [...meetings].sort((a, b) => a.start - b.start);', 'const day: Meeting[] = [];', '']);

  // Noor writes the loop while Olivia explains the task at the top
  const noor = await joinAs('Noor');
  await noor.keyboard.press('ControlOrMeta+End');
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.press('End');
  await Promise.all([
    writeCode(noor, [
      'for (const next of sorted) {',
      'const last = day.at(-1);',
      'if (last && next.start <= last.end) {',
      'last.end = Math.max(last.end, next.end);',
      '} else {',
      'day.push({ ...next });',
      '}',
      '}',
    ]),
    writeCode(page, ['', '// Example: 9:00-10:30 and 10:00-11:00 become 9:00-11:00']),
  ]);
  // Names show for a moment when people move
  await codeOf(theo).locator('.cm-line', { hasText: 'const day' }).click();
  await theo.keyboard.press('Home');
  await theo.keyboard.press('Shift+End');
  await noor.keyboard.press('ArrowLeft');
  await noor.keyboard.press('End');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/code-session.png` });

  await theo.keyboard.press('ControlOrMeta+End');
  await writeCode(theo, ['', 'return day;', '}']);
  await page.keyboard.press('ControlOrMeta+End');
  await writeCode(page, ['', '', 'console.log(merge([{ start: 9, end: 10.5 }, { start: 10, end: 11 }]));']);

  // Olivia adds tests and runs them. Back-to-back meetings should stay apart, and the code joins them.
  await page.getByRole('button', { name: 'Tests' }).click();
  const tests = page.getByRole('dialog');
  const cases = [
    ['merge([{ start: 9, end: 10.5 }, { start: 10, end: 11 }])', '[{ start: 9, end: 11 }]'],
    ['merge([{ start: 13, end: 14 }, { start: 8, end: 9 }])', '[{ start: 8, end: 9 }, { start: 13, end: 14 }]'],
    ['merge([{ start: 9, end: 10 }, { start: 10, end: 11 }])', '[{ start: 9, end: 10 }, { start: 10, end: 11 }]'],
  ];
  for (let n = 0; n < cases.length; n++) {
    if (n) await tests.getByRole('button', { name: 'Add test' }).click();
    await tests.getByLabel(`Test ${n + 1} call`).fill(cases[n][0]);
    await tests.getByLabel(`Test ${n + 1} expected`).fill(cases[n][1]);
  }
  await tests.getByRole('button', { name: 'Save tests' }).click();
  await expect(tests).toBeHidden();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('region', { name: 'Output' }).getByText('Failed', { exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/run-tests.png` });

  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'End session' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(3500); // until "The session has ended" is gone

  // The replay playing at 15 pictures per second, for docs/diagrams/screens/replay.html
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  await page.keyboard.press('Home');
  await page.clock.runFor(100);
  await page.waitForTimeout(1500); // until the numbers are back at the start
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.mouse.move(0, 0);
  const pause = page.getByRole('button', { name: 'Pause' });
  const frame = (i: number) => page.screenshot({ path: `${FRAMES}/${String(i).padStart(3, '0')}.png` });
  let i = 0;
  for (; await pause.isVisible(); i++) {
    await page.clock.runFor(66);
    await frame(i);
  }
  await page.waitForTimeout(1000); // until the numbers stand still
  await frame(i);

  await Promise.all([theo, noor].map((guest) => guest.context().close()));
});

test('capture documents', async ({ page, browser }) => {
  test.setTimeout(300_000);
  await dress(page, OWNER, { firstName: 'Olivia', lastName: 'Martin', face: 6 });
  const guest = await openAs(browser, GUEST);
  await dress(guest.page, GUEST, { firstName: 'Gabe', lastName: 'Torres', face: 12 });

  const roomId = await createDocument(page);
  await renameDocument(page, 'Q4 Product Launch Plan');
  await writeSampleDocument(page);

  const history = page.getByRole('dialog', { name: 'Version history' });
  const saveVersion = async () => {
    await page.getByRole('button', { name: 'Version history' }).click();
    const save = history.getByRole('button', { name: 'Save current version' });
    await expect(async () => {
      await save.click();
      await expect(save).toBeVisible({ timeout: 40_000 }); // "Saving..." until it is in the list
      await expect(history.getByText(/save a version yet/)).toHaveCount(0);
    }).toPass({ timeout: 90_000, intervals: [2_000, 3_000, 5_000] });
  };
  await saveVersion();
  await page.keyboard.press('Escape');

  // Share: invite the guest as an editor and turn on link sharing
  await page.getByRole('button', { name: /share/i }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email address').fill(GUEST.email);
  await dialog.getByRole('combobox').first().click();
  await page.getByRole('option', { name: 'can edit' }).click();
  await dialog.getByRole('button', { name: 'Invite' }).click();
  await expect(dialog.getByText(GUEST.email)).toBeVisible();
  await dialog.getByRole('combobox').last().click();
  await page.getByRole('option', { name: 'Anyone with the link can view' }).click();
  await expect(dialog.getByText('Anyone signed in with the link can view')).toBeVisible();
  await page.screenshot({ path: `${OUT}/sharing.png` });
  await page.keyboard.press('Escape');

  // The guest joins, suggests a change, and leaves their cursor in the checklist
  await guest.page.goto(`/documents/${roomId}`);
  await waitForEditor(guest.page);
  await selectPhrase(guest.page, '50 teams');
  await guest.page.getByRole('button', { name: 'Suggest edit' }).click();
  await guest.page.getByLabel('Suggested text').fill('80 teams');
  await guest.page.getByRole('button', { name: 'Suggest', exact: true }).click();
  await expect(editorOf(page).locator('ins')).toHaveText('80 teams');

  // A question about the load test, and an answer
  await selectPhrase(page, 'Load testing for real-time editing');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await page.waitForTimeout(300); // until the comment box takes the first letter
  await page.keyboard.type('Can we run this against staging before the beta?', { delay: 10 });
  await page.keyboard.press('Enter');
  const reply = guest.page.locator('.comment-thread').locator('[contenteditable="true"]');
  await reply.click();
  await guest.page.keyboard.type('Yes, I booked it for Thursday.', { delay: 10 });
  await guest.page.keyboard.press('Enter');
  await expect(page.locator('.comment-thread')).toContainText('booked it for Thursday');

  // The outline shows on a wide screen
  await page.setViewportSize({ width: 1600, height: 1000 });
  await editorOf(guest.page).getByText('Brief the support team').click();
  await guest.page.keyboard.press('End');
  await expect(page.getByAltText('Gabe Torres').first()).toBeVisible();
  await editorOf(page).getByText('Goals for the launch', { exact: false }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/editor.png` });
  await page.setViewportSize({ width: 1280, height: 800 });

  // Version history, with the guest's work in the newest version
  await saveVersion();
  await expect(history.getByText('Q4 Product Launch').first()).toBeVisible();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/version-history.png` });

  // Home page with a few more documents
  for (const title of ['Engineering Onboarding Guide', 'Design Review Notes']) {
    await createDocument(page);
    await renameDocument(page, title);
  }
  await page.goto('/');
  await expect(page.getByText('Q4 Product Launch Plan')).toBeVisible();
  // Wait for the header logo and avatar images so they're in the shot
  await expect(page.getByRole('link', { name: 'LiveDocs home' }).locator('img').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: `${OUT}/home.png` });
});

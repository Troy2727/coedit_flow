import { setupClerkTestingToken } from '@clerk/testing/playwright';
import type { Browser, BrowserContext, Page, WebSocketRoute } from '@playwright/test';

import { expect, test } from './helpers';
import { OWNER } from './test-users';

test.use({ user: OWNER });

const editor = (page: Page) => page.getByRole('textbox', { name: 'Code' });

/** The code on screen, without the names on other people's cursors. */
const codeOn = (page: Page) =>
  page.locator('.cm-line').evaluateAll((lines) =>
    lines
      .map((line) => {
        const copy = line.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.cm-person, .cm-placeholder').forEach((extra) => extra.remove());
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

test('a guest joins with a link and a name, and both see each other type', async ({ page, browser }) => {
  await startSession(page);
  await editor(page).fill('const answer = 42;');

  const guest = await openAsGuest(browser, await getJoinLink(page));
  await expect(guest.getByRole('heading', { name: 'Olivia invited you to code together' })).toBeVisible();

  // A name is needed
  await guest.getByRole('button', { name: 'Join session' }).click();
  await expect(guest.getByText("Enter a name so others can see who's typing.")).toBeVisible();
  await join(guest, 'Theo');

  // They see what was there, and each other
  await expect.poll(() => codeOn(guest)).toBe('const answer = 42;');
  const people = page.getByRole('list', { name: 'People here' });
  await expect(people.getByRole('button')).toHaveText(['Olivia (you)', 'Theo']);

  // Typing at the same moment keeps both texts
  await editor(page).press('ControlOrMeta+Home');
  await editor(guest).press('ControlOrMeta+End');
  await Promise.all([
    editor(page).pressSequentially('// The question is unknown'),
    editor(guest).pressSequentially(' // Life, the universe'),
  ]);
  const both = '// The question is unknownconst answer = 42; // Life, the universe';
  await expect.poll(() => codeOn(page)).toBe(both);
  await expect.poll(() => codeOn(guest)).toBe(both);
  await expect(page.locator('.cm-person')).toHaveText('Theo');

  // The language is shared as well
  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'Python' }).click();
  await expect(guest.getByText('solution.py')).toBeVisible();

  // Nothing is lost on a reload
  await page.reload();
  await expect.poll(() => codeOn(page)).toBe(both);

  await guest.getByRole('button', { name: 'Leave' }).click();
  await expect(people.getByRole('button')).toHaveText(['Olivia (you)']);
});

test('edits made while the connection is down arrive later', async ({ page, browser }) => {
  await startSession(page);
  const guest = await openAsGuest(browser, await getJoinLink(page));

  let down = false;
  let current: WebSocketRoute | undefined;
  await guest.routeWebSocket(/\/rooms\//, (socket) => {
    if (down) return void socket.close();
    current = socket;
    socket.connectToServer();
  });
  await guest.reload(); // the route only works from the next page load
  await join(guest, 'Theo');
  await editor(guest).pressSequentially('one ');
  await expect.poll(() => codeOn(page)).toBe('one ');

  down = true;
  await current!.close();
  await expect(guest.getByText(/Reconnecting/)).toBeVisible();
  await editor(guest).pressSequentially('two ');
  await editor(page).press('ControlOrMeta+Home');
  await editor(page).pressSequentially('zero ');
  await expect(guest.getByText(/edits waiting/)).toBeVisible();

  down = false;
  await expect(guest.getByText('Saved')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => codeOn(guest)).toBe('zero one two ');
  await expect.poll(() => codeOn(page)).toBe('zero one two ');
});

test('the owner turns the join link off, and old links stay dead', async ({ page, browser }) => {
  await startSession(page);
  const oldLink = await getJoinLink(page);

  await page.getByRole('button', { name: 'Invite' }).click();
  const linkSwitch = page.getByRole('switch', { name: 'Anyone with the link can join' });
  await linkSwitch.click();
  await expect(page.getByLabel('Join link')).toHaveValue('The link is off');

  const guest = await openAsGuest(browser, oldLink);
  const dead = guest.getByRole('heading', { name: "This link doesn't work any more" });
  await expect(dead).toBeVisible();

  await linkSwitch.click();
  await expect(page.getByLabel('Join link')).toHaveValue(/\/join\//);
  const newLink = await page.getByLabel('Join link').inputValue();
  await guest.reload();
  await expect(dead).toBeVisible();
  await guest.goto(newLink);
  await join(guest, 'Theo');
});

test('ending a session opens the replay for everyone', async ({ page, browser }) => {
  await startSession(page);
  const link = await getJoinLink(page);
  const guest = await openAsGuest(browser, link);
  await join(guest, 'Theo');
  await editor(page).pressSequentially('one ');
  await expect.poll(() => codeOn(guest)).toBe('one ');
  await editor(guest).press('ControlOrMeta+End');
  await editor(guest).pressSequentially('two');
  await expect.poll(() => codeOn(page)).toBe('one two');

  // Only the owner can end it
  await expect(guest.getByRole('button', { name: 'End session' })).toHaveCount(0);
  await endSession(page);

  // For the owner it plays by itself, up to the last change
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 30_000 });
  expect(await codeOn(page)).toBe('one two');

  // The guest can go back to the empty page and forward again, but not change anything
  await expect.poll(() => codeOn(guest)).toBe('one two');
  await expect(guest.getByRole('list', { name: 'People' }).getByRole('button')).toHaveText([/^Olivia/, /^Theo/]);
  await guest.getByRole('button', { name: 'Back 5 edits' }).click();
  await expect.poll(() => codeOn(guest)).toBe('');
  await guest.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => codeOn(guest)).toBe('one two');
  await expect(editor(guest)).toHaveAttribute('contenteditable', 'false');

  const late = await openAsGuest(browser, link);
  await expect(late.getByRole('heading', { name: "This link doesn't work any more" })).toBeVisible();
});

test('anyone with the replay link can watch, until the owner turns it off', async ({ page, browser }) => {
  await startSession(page);
  await editor(page).fill('const answer = 42;');
  await endSession(page);

  await page.getByRole('button', { name: 'Share replay' }).click();
  const link = page.getByLabel('Replay link');
  await expect(link).toHaveValue('The link is off');
  const linkSwitch = page.getByRole('switch', { name: 'Anyone with the link can watch' });
  await linkSwitch.click();
  await expect(link).toHaveValue(/\/replay\//);

  // No account and no name needed
  const visitor = await openAsGuest(browser, await link.inputValue());
  await expect(visitor.getByRole('slider', { name: 'Replay position' })).toBeVisible();
  expect(await codeOn(visitor)).toBe('const answer = 42;');
  await expect(visitor.getByRole('button', { name: /Rename|Share/ })).toHaveCount(0);

  await linkSwitch.click();
  await expect(link).toHaveValue('The link is off');
  await visitor.reload();
  await expect(visitor.getByRole('heading', { name: "This link doesn't work any more" })).toBeVisible();
});

test('on a phone, a replay follows a long line and ends at the start of the code', async ({ page }) => {
  await startSession(page);
  await editor(page).pressSequentially('// one line of code that is a lot longer than the screen of a phone, so the end of it is out of view');
  await endSession(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();

  const slider = page.getByRole('slider', { name: 'Replay position' });
  const scrolledBy = () => page.locator('.cm-scroller').evaluate((box) => box.scrollLeft);
  await slider.press('End');
  await page.getByRole('button', { name: 'Back 5 edits' }).click();
  await expect.poll(scrolledBy).toBeGreaterThan(0);
  await slider.press('End');
  await expect.poll(scrolledBy).toBe(0);
});

test('deleting a session erases its code and sends everyone away', async ({ page, browser }) => {
  await startSession(page);
  const guest = await openAsGuest(browser, await getJoinLink(page));
  const passing = guest.waitForResponse(/\/pass$/);
  const connecting = guest.waitForEvent('websocket');
  await join(guest, 'Theo');
  await editor(page).pressSequentially('secret');
  await expect.poll(() => codeOn(guest)).toBe('secret');

  // What the sync server has saved, asked with the guest's own pass
  const { pass } = await (await passing).json();
  const history = (await connecting).url().replace(/^ws(.*)\/ws$/, 'http$1/history');
  const saved = async () => (await (await guest.request.get(history, { headers: { Authorization: `Bearer ${pass}` } })).json()).updates.length;
  expect(await saved()).toBeGreaterThan(0);

  const path = new URL(page.url()).pathname;
  await page.goto('/');
  const row = page.locator('.document-list-item').filter({ has: page.locator(`a[href="${path}"]`) });
  await row.getByAltText('delete').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(row).toHaveCount(0);
  await expect(guest.getByRole('heading', { name: "You can't open this session" })).toBeVisible();
  expect(await saved()).toBe(0);
});

test('a full session locks the code and says why', async ({ page }) => {
  // Filling a real session takes 100,000 edits, so this answers for the sync server
  let full = false;
  await page.routeWebSocket(/\/rooms\//, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const { type, id } = JSON.parse(String(raw));
      if (full && type === 'update') socket.send(JSON.stringify({ type: 'error', code: 'full', message: '', id }));
      else server.send(raw);
    });
  });
  await startSession(page);
  await editor(page).pressSequentially('kept');
  await expect(page.getByText('Saved')).toBeVisible();

  full = true;
  await editor(page).pressSequentially('!');
  await expect(page.getByText('This session is full, so the code is locked.')).toBeVisible();
  await expect(editor(page)).toHaveAttribute('contenteditable', 'false');
  expect(await codeOn(page)).toBe('kept');
});

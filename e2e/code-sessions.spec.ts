import { setupClerkTestingToken } from '@clerk/testing/playwright';
import type { Browser, BrowserContext, Page, WebSocketRoute } from '@playwright/test';

import { expect, test } from './helpers';
import { OWNER } from './test-users';

test.use({ user: OWNER });

const editor = (page: Page) => page.getByRole('textbox', { name: 'Code' });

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

/** Suggests other code for the first line. */
async function suggestForLine(page: Page, code: string) {
  await editor(page).press('ControlOrMeta+Home');
  await editor(page).press('Shift+End');
  await page.getByRole('button', { name: 'Suggest edit' }).click();
  await page.getByLabel('Your suggestion').fill(code);
  await page.getByRole('button', { name: 'Suggest', exact: true }).click();
}

test('a guest suggests a change, and only the host can accept or reject it', async ({ page, browser }) => {
  await startSession(page);
  const guest = await openAsGuest(browser, await getJoinLink(page));
  await join(guest, 'Theo');
  await editor(page).pressSequentially('let a = 1');
  await expect.poll(() => codeOn(guest)).toBe('let a = 1');
  const list = (person: Page) => person.getByRole('region', { name: 'Suggestions' });
  const accept = page.getByRole('button', { name: 'Accept suggestion' });

  // It waits next to the code, and the guest can take it back but not accept it
  await suggestForLine(guest, 'let a = 2');
  await expect(list(page)).toContainText('Theo');
  await expect(page.locator('.cm-suggested-old')).toHaveText('let a = 1');
  await expect(page.locator('.cm-suggested-new')).toHaveText('let a = 2');
  expect(await codeOn(page)).toBe('let a = 1');
  await expect(list(guest)).toContainText('Waiting for the host');
  await expect(guest.getByRole('button', { name: /Accept|Reject/ })).toHaveCount(0);
  await guest.getByRole('button', { name: 'Take back' }).click();
  await expect(list(page)).toHaveCount(0);

  // Rejecting leaves the code alone
  await suggestForLine(guest, 'let a = 3');
  await page.getByRole('button', { name: 'Reject suggestion' }).click();
  await expect(list(guest)).toHaveCount(0);
  expect(await codeOn(guest)).toBe('let a = 1');

  // Accepting changes it, and one undo brings back the code and the suggestion for both
  await suggestForLine(guest, 'let a = 4');
  await accept.click();
  await expect.poll(() => codeOn(guest)).toBe('let a = 4');
  await expect(list(guest)).toHaveCount(0);
  await editor(page).press('ControlOrMeta+z');
  await expect.poll(() => codeOn(guest)).toBe('let a = 1');
  await expect(list(guest)).toContainText('let a = 4');
  await expect(list(guest)).not.toContainText('no longer fits');

  // While the same code is different, it no longer fits
  await editor(page).press('ControlOrMeta+Home');
  await editor(page).press('ArrowRight');
  await editor(page).press('x');
  await expect(list(page)).toContainText('no longer fits');
  await expect(accept).toBeDisabled();
  await editor(page).press('Backspace');
  await accept.click();
  await expect.poll(() => codeOn(guest)).toBe('let a = 4');

  // The replay tells the story, and the accepted code is the guest's work
  await endSession(page);
  await expect(page.getByRole('button', { name: /Theo suggests a change/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Olivia rejects Theo's change/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Olivia accepts Theo's change/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /Session ends/ }).click();
  await expect(page.getByRole('list', { name: 'People' }).getByRole('button', { name: /Theo/ })).toContainText('100%');
});

test('on a phone, suggestions open from a button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await startSession(page);
  await editor(page).pressSequentially('one');
  await suggestForLine(page, 'two');
  await page.getByRole('button', { name: 'Suggestions (1)' }).click();
  await page.getByRole('button', { name: 'Accept suggestion' }).click();
  await expect.poll(() => codeOn(page)).toBe('two');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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

test('the host is told when a guest pastes code or leaves the page, and the replay shows it', async ({ page, browser }) => {
  await startSession(page);
  const guest = await openAsGuest(browser, await getJoinLink(page));
  await join(guest, 'Gabriela');

  // A paste, as the browser sends it
  await editor(guest).click();
  await editor(guest).evaluate((box) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'function add(a, b) {\n  return a + b;\n}');
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => codeOn(page)).toContain('return a + b;');
  await expect(page.getByText('Gabriela pasted 3 lines')).toBeVisible();

  // Away for a few seconds, then back
  await guest.evaluate(() => window.dispatchEvent(new Event('blur')));
  await guest.waitForTimeout(3500);
  await guest.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText(/^Gabriela left the page for \d+ seconds$/)).toBeVisible();

  // A small paste, like a name, isn't worth telling
  await editor(guest).evaluate((box) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'total');
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => codeOn(page)).toContain('total');

  await endSession(page);
  await expect(page.getByRole('button', { name: /^Gabriela pastes 3 lines/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^Gabriela leaves the page for \d+ seconds/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /pastes 1 line/ })).toHaveCount(0);
});

test('only the host has notes, and they are kept for the replay', async ({ page, browser }) => {
  await startSession(page);
  const guest = await openAsGuest(browser, await getJoinLink(page));
  await join(guest, 'Gabriela');
  await expect(guest.getByRole('button', { name: 'Notes' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Notes' }).click();
  const notes = page.getByRole('dialog').getByRole('textbox', { name: 'Notes' });
  await expect(notes).toBeEnabled();
  await notes.fill('Clear thinking, asked good questions.');
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
  await page.keyboard.press('Escape');

  await endSession(page);
  await expect(guest.getByRole('button', { name: 'Notes' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Notes' }).click();
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Notes' })).toHaveValue('Clear thinking, asked good questions.');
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

test('a session that ends with nothing typed says so, without a length', async ({ page }) => {
  await startSession(page);
  await endSession(page);
  await expect(page.getByText('Nothing was typed in this session.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Replay', { exact: true })).toBeVisible();
  await expect(page.getByText(/\d+ (second|minute|hour) replay/)).toHaveCount(0);
});

test('on a phone, a replay follows a long line and ends at the start of the code', async ({ page }) => {
  await startSession(page);
  await editor(page).pressSequentially('// one line of code that is a lot longer than the screen of a phone, so the end of it is out of view');
  await endSession(page);
  // Reloading before the session has ended would load it live again, with no replay
  const slider = page.getByRole('slider', { name: 'Replay position' });
  await expect(slider).toBeVisible({ timeout: 30_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();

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
  // Not by role: an open dialog hides the list from those, so the row would seem gone
  const row = page.locator('li').filter({ has: page.locator(`a[href="${path}"]`) });
  await row.getByRole('button', { name: /^More for/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Delete code session' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(row).toHaveCount(0);
  await expect(guest.getByRole('heading', { name: "You can't open this session" })).toBeVisible();
  expect(await saved()).toBe(0);
});

test('the card on the home page shows the code', async ({ page }) => {
  await startSession(page);
  await editor(page).pressSequentially('const answer = 42');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const path = new URL(page.url()).pathname;

  await page.goto('/');
  const card = page.getByRole('listitem').filter({ has: page.locator(`a[href="${path}"]`) });
  await expect(card.getByText('const answer = 42')).toBeVisible();
});

test('the card on the home page shows who typed', async ({ page, browser }) => {
  await startSession(page);
  await editor(page).pressSequentially('let a = 1');
  const guest = await openAsGuest(browser, await getJoinLink(page));
  await join(guest, 'Gabriela');
  await editor(guest).press('End');
  await editor(guest).pressSequentially('\nlet b = 2');
  await expect.poll(() => codeOn(page)).toContain('let b = 2');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const path = new URL(page.url()).pathname;
  await guest.close();

  // The first visit makes and saves the picture; the next one shows the faces from what was saved.
  const card = page.getByRole('listitem').filter({ has: page.locator(`a[href="${path}"]`) });
  await page.goto('/');
  await expect(card.getByText('let b = 2')).toBeVisible();
  await expect(async () => {
    await page.reload();
    await expect(card.getByText(/Typed by .*Gabriela/)).toBeAttached({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await expect(card.locator('[tabindex="0"]')).toHaveCount(2);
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

/** Puts code into the editor the way a paste does. */
async function pasteCode(page: Page, code: string, { replacing = false } = {}) {
  await editor(page).click();
  if (replacing) await editor(page).press('Control+A');
  await editor(page).evaluate((box, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, code);
}

test('Run shows the output and the tests to everyone, and hidden tests only to the host', async ({ page, browser }) => {
  await startSession(page);
  await pasteCode(page, 'function add(a: number, b: number): number {\n  return a + b;\n}\nconsole.log("sum is", add(1, 2));');

  await page.getByRole('button', { name: 'Tests' }).click();
  const tests = page.getByRole('dialog');
  await tests.getByLabel('Test 1 call').fill('add(2, 3)');
  await tests.getByLabel('Test 1 expected').fill('5');
  await tests.getByRole('button', { name: 'Add test' }).click();
  await tests.getByLabel('Test 2 call').fill('add(2, 2)');
  await tests.getByLabel('Test 2 expected').fill('5');
  await tests.getByRole('button', { name: 'Add test' }).click();
  await tests.getByLabel('Test 3 call').fill('add(-1, 1)');
  await tests.getByLabel('Test 3 expected').fill('0');
  await tests.getByRole('checkbox', { name: 'Hidden' }).nth(2).check();
  await tests.getByRole('button', { name: 'Save tests' }).click();
  await expect(tests).toBeHidden();

  const guest = await openAsGuest(browser, await getJoinLink(page));
  await join(guest, 'Gabriela');
  await expect(guest.getByRole('region', { name: 'Output' }).getByText('add(2, 3)')).toBeVisible();

  await page.getByRole('button', { name: 'Run' }).click();
  const output = page.getByRole('region', { name: 'Output' });
  await expect(output.getByText('sum is 3')).toBeVisible();
  await expect(output.getByRole('status')).toContainText('1 of 2 tests passed');
  await expect(output.getByText('Got 4')).toBeVisible();
  await expect(output.getByText('Hidden tests (only you see these)')).toBeVisible();
  await expect(output.getByText('Passed', { exact: true })).toHaveCount(2); // add(2, 3) and the hidden one

  // The guest sees the same run, without the hidden test
  const theirs = guest.getByRole('region', { name: 'Output' });
  await expect(theirs.getByText('sum is 3')).toBeVisible();
  await expect(theirs.getByRole('status')).toContainText('1 of 2 tests passed');
  await expect(theirs.getByText(/Hidden tests/)).toHaveCount(0);
  await expect(theirs.getByText('add(-1, 1)')).toHaveCount(0);

  await endSession(page);
  await expect(page.getByRole('button', { name: /runs the code: 1 of 2 tests passed/ }).first()).toBeVisible({ timeout: 30_000 });
});

test('code runs walled off, and an endless loop is stopped', async ({ page }) => {
  await startSession(page);
  await pasteCode(page, 'console.log(typeof document, typeof localStorage);\ntry {\n  await fetch("/");\n  console.log("reached the network");\n} catch {\n  console.log("no network");\n}');
  await page.getByRole('button', { name: 'Run' }).click();
  const output = page.getByRole('region', { name: 'Output' });
  await expect(output.getByText('undefined undefined')).toBeVisible();
  await expect(output.getByText('no network')).toBeVisible();

  await pasteCode(page, 'while (true) {}', { replacing: true });
  await expect.poll(() => codeOn(page)).toBe('while (true) {}');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(output.getByRole('alert')).toHaveText(/Stopped after 5 seconds/, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Run' })).toBeEnabled();
});

test('Python runs too, with tests, errors and the 5-second stop', async ({ page }) => {
  await startSession(page);
  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'Python' }).click();
  await pasteCode(page, 'def add(a, b):\n    return a + b\n\nprint("sum is", add(1, 2))');

  await page.getByRole('button', { name: 'Tests' }).click();
  const tests = page.getByRole('dialog');
  await tests.getByLabel('Test 1 call').fill('add(2, 3)');
  await tests.getByLabel('Test 1 expected').fill('5');
  await tests.getByRole('button', { name: 'Add test' }).click();
  await tests.getByLabel('Test 2 call').fill('add("a", "b")');
  await tests.getByLabel('Test 2 expected').fill('"ba"');
  await tests.getByRole('button', { name: 'Save tests' }).click();
  await expect(tests).toBeHidden();

  await page.getByRole('button', { name: 'Run' }).click();
  const output = page.getByRole('region', { name: 'Output' });
  await expect(output.getByText('sum is 3')).toBeVisible({ timeout: 60_000 }); // the first Run fetches Python
  await expect(output.getByRole('status')).toContainText('1 of 2 tests passed');
  await expect(output.getByText("Got 'ab'")).toBeVisible();

  await pasteCode(page, 'print(1 / 0)', { replacing: true });
  await expect.poll(() => codeOn(page)).toBe('print(1 / 0)');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(output.getByRole('alert')).toHaveText(/ZeroDivisionError: division by zero \(line 1\)/);

  await pasteCode(page, 'while True:\n    pass', { replacing: true });
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(output.getByRole('alert')).toHaveText(/Stopped after 5 seconds/, { timeout: 15_000 });

  // Python starts again after being stopped
  await pasteCode(page, 'print("back")', { replacing: true });
  await expect.poll(() => codeOn(page)).toBe('print("back")');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(output.getByText('back', { exact: true })).toBeVisible({ timeout: 60_000 });
});

test('Go runs too, with tests, errors and the 5-second stop', async ({ page }) => {
  await startSession(page);
  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'Go' }).click();
  await pasteCode(page, 'package main\n\nimport "fmt"\n\nfunc add(a, b int) int {\n\treturn a + b\n}\n\nfunc main() {\n\tfmt.Println("sum is", add(1, 2))\n}');

  await page.getByRole('button', { name: 'Tests' }).click();
  const tests = page.getByRole('dialog');
  await tests.getByLabel('Test 1 call').fill('add(2, 3)');
  await tests.getByLabel('Test 1 expected').fill('5');
  await tests.getByRole('button', { name: 'Add test' }).click();
  await tests.getByLabel('Test 2 call').fill('add(2, 2)');
  await tests.getByLabel('Test 2 expected').fill('5');
  await tests.getByRole('button', { name: 'Save tests' }).click();
  await expect(tests).toBeHidden();

  await page.getByRole('button', { name: 'Run' }).click();
  const output = page.getByRole('region', { name: 'Output' });
  await expect(output.getByText('sum is 3')).toBeVisible({ timeout: 60_000 }); // the first Run fetches Go
  await expect(output.getByText('sum is 3')).toHaveCount(1); // main runs once, not again for each test
  await expect(output.getByRole('status')).toContainText('1 of 2 tests passed');
  await expect(output.getByText('Got 4')).toBeVisible();

  await pasteCode(page, 'package main\n\nfunc main() {\n\tvar list []int\n\t_ = list[3]\n}', { replacing: true });
  await expect.poll(() => codeOn(page)).toContain('list[3]');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(output.getByRole('alert')).toHaveText(/^panic: /);

  await pasteCode(page, 'package main\n\nfunc main() {\n\tfor {\n\t}\n}', { replacing: true });
  await expect.poll(() => codeOn(page)).toContain('for {');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(output.getByRole('alert')).toHaveText(/Stopped after 5 seconds/, { timeout: 15_000 });

  // Go starts again after being stopped
  await pasteCode(page, 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("back")\n}', { replacing: true });
  await expect.poll(() => codeOn(page)).toContain('"back"');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(output.getByText('back', { exact: true })).toBeVisible({ timeout: 60_000 });
});

test('only the host can put a ready-made question in the session', async ({ page, browser }) => {
  await startSession(page);
  const guest = await openAsGuest(browser, await getJoinLink(page));
  await join(guest, 'Theo');
  await expect(guest.getByRole('button', { name: 'Questions' })).toHaveCount(0);
  await editor(page).pressSequentially('draft');

  // There is code already, so it asks before replacing it
  await page.getByRole('button', { name: 'Questions' }).click();
  await page.getByRole('button', { name: 'Use Two Sum' }).click();
  expect(await codeOn(page)).toBe('draft');
  await page.getByRole('button', { name: 'Replace with Two Sum' }).click();

  await expect.poll(() => codeOn(guest)).toContain('function twoSum(');
  await expect(guest.getByRole('region', { name: 'Output' })).toContainText('twoSum([3, 3], 6)');
});

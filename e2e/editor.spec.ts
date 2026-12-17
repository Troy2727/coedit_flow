import { readFile } from 'node:fs/promises';

import { strFromU8, unzipSync } from 'fflate';

import { createDocument, editorOf, expect, test, waitForEditor, waitForSelection } from './helpers';
import { OWNER } from './test-users';

test.use({ user: OWNER });

test.describe('editor formatting', () => {
  test('markdown shortcuts create headings, lists, and checklists', async ({ page }) => {
    await createDocument(page);
    const editor = editorOf(page);

    await editor.click();
    await page.keyboard.type('# Project plan', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('- first bullet', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter'); // exit the list
    await page.keyboard.type('1. first step', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('[] buy milk', { delay: 20 });

    await expect(editor.locator('h1')).toHaveText('Project plan');
    await expect(editor.locator('ul.editor-list-ul li').first()).toHaveText('first bullet');
    await expect(editor.locator('ol.editor-list-ol li')).toHaveText('first step');

    const todo = editor.locator('li.editor-listitem-unchecked', { hasText: 'buy milk' });
    await expect(todo).toBeVisible();

    // Clicking the checkbox area (the ::before box) toggles it
    await todo.click({ position: { x: 6, y: 10 } });
    await expect(editor.locator('li.editor-listitem-checked', { hasText: 'buy milk' })).toBeVisible();
  });

  test('toolbar buttons toggle lists', async ({ page }) => {
    await createDocument(page);
    const editor = editorOf(page);

    await editor.click();
    await page.keyboard.type('shopping', { delay: 20 });
    await page.getByRole('button', { name: 'Bulleted list' }).click();
    await expect(editor.locator('ul li')).toHaveText('shopping');

    await page.getByRole('button', { name: 'Numbered list' }).click();
    await expect(editor.locator('ol li')).toHaveText('shopping');

    await page.getByRole('button', { name: 'Numbered list' }).click();
    await expect(editor.locator('ol, ul')).toHaveCount(0);
  });

  test('bold, links, font size, and colors apply to selected text', async ({ page }) => {
    await createDocument(page);
    const editor = editorOf(page);

    await editor.click();
    await page.keyboard.type('Liveblocks', { delay: 20 });
    await page.keyboard.press('Shift+Home');
    await waitForSelection(page, 'Liveblocks');

    await page.keyboard.press('Control+b');
    await expect(editor.locator('.editor-text-bold')).toHaveText('Liveblocks');

    // Ctrl+K opens the link popover; a bare domain gets https:// added
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('Paste or type a link').fill('liveblocks.io');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(editor.locator('a[href="https://liveblocks.io"]')).toHaveText('Liveblocks');

    // Select the line the way a user would: click into it, then Shift+Home
    await editor.getByText('Liveblocks').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await waitForSelection(page, 'Liveblocks');
    await page.getByRole('button', { name: 'Increase font size' }).click();
    await expect(page.getByRole('textbox', { name: 'Font size' })).toHaveValue('16');
    // The text is bold by now, so it renders as <strong>, not <span>
    await expect(editor.locator('[style*="font-size: 16px"]')).toHaveText('Liveblocks');

    await page.getByRole('button', { name: 'Text color' }).click();
    await page.getByRole('button', { name: '#e06666' }).click();
    await expect(editor.locator('[style*="color: rgb(224, 102, 102)"]')).toHaveText('Liveblocks');

    await page.getByRole('button', { name: 'Font', exact: true }).click();
    await page.getByRole('button', { name: 'Georgia' }).click();
    await expect(editor.locator('[style*="font-family: Georgia"]')).toHaveText('Liveblocks');
    await expect(page.getByRole('button', { name: 'Font', exact: true })).toHaveText('Georgia');
  });

  test('clear formatting and horizontal lines', async ({ page }) => {
    await createDocument(page);
    const editor = editorOf(page);

    await editor.click();
    await page.keyboard.type('Plain again', { delay: 20 });
    await page.keyboard.press('Shift+Home');
    await waitForSelection(page, 'Plain again');
    await page.keyboard.press('Control+b');
    await page.getByRole('button', { name: 'Text color' }).click();
    await page.getByRole('button', { name: '#e06666' }).click();
    await expect(editor.locator('.editor-text-bold[style*="color"]')).toHaveText('Plain again');

    // Ctrl+\ removes bold and the color
    await editor.getByText('Plain again').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await waitForSelection(page, 'Plain again');
    await page.keyboard.press('Control+\\');
    await expect(editor.locator('.editor-text-bold')).toHaveCount(0);
    await expect(editor.locator('[style*="color"]')).toHaveCount(0);
    await expect(editor).toContainText('Plain again');

    // The toolbar button also puts the alignment back
    await page.getByRole('button', { name: 'Center Align' }).click();
    await expect(editor.locator('p[style*="text-align: center"]')).toHaveText('Plain again');
    await page.getByRole('button', { name: 'Clear formatting' }).click();
    await expect(editor.locator('[style*="text-align"]')).toHaveCount(0);

    // A line from the toolbar, and one from typing ---
    await page.keyboard.press('End');
    await page.getByRole('button', { name: 'Horizontal line' }).click();
    await expect(editor.locator('hr')).toHaveCount(1);
    await editor.getByText('Plain again').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('--- ', { delay: 20 });
    await expect(editor.locator('hr')).toHaveCount(2);
  });

  test('javascript: links are rejected', async ({ page }) => {
    await createDocument(page);

    await editorOf(page).click();
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('Paste or type a link').fill('javascript:alert(1)');

    await expect(page.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  test('inserts a table and adds and removes rows and columns', async ({ page }) => {
    await createDocument(page);
    const editor = editorOf(page);
    const table = page.getByRole('button', { name: 'Table', exact: true });

    await editor.click();
    await table.click();
    await page.getByRole('button', { name: 'Insert 3 × 3 table' }).click();

    await expect(editor.locator('table tr')).toHaveCount(3);
    await expect(editor.locator('table tr').first().locator('th, td')).toHaveCount(3);

    await editor.locator('table td').first().click();
    // Zero-delay typing can drop characters in the Lexical/Yjs sync
    await page.keyboard.type('cell text', { delay: 20 });
    await expect(editor.locator('table td').first()).toHaveText('cell text');

    await table.click();
    await page.getByRole('button', { name: 'Insert row below' }).click();
    await expect(editor.locator('table tr')).toHaveCount(4);

    await table.click();
    await page.getByRole('button', { name: 'Insert column right' }).click();
    await expect(editor.locator('table tr').first().locator('th, td')).toHaveCount(4);

    await table.click();
    await page.getByRole('button', { name: 'Delete table' }).click();
    await expect(editor.locator('table')).toHaveCount(0);
  });

  test('inserts an image from a URL and rejects non-web URLs', async ({ page, baseURL }) => {
    await createDocument(page);
    const editor = editorOf(page);

    await editor.click();
    await page.getByRole('button', { name: 'Insert image' }).click();
    const insert = page.getByRole('button', { name: 'Insert', exact: true });

    await page.getByLabel('Image URL').fill('javascript:alert(1)');
    await expect(insert).toBeDisabled();

    await page.getByLabel('Image URL').fill(`${baseURL}/assets/images/logo.png`);
    await page.getByLabel('Image description').fill('LiveDocs logo');
    await insert.click();

    const image = editor.getByRole('img', { name: 'LiveDocs logo' });
    await expect(image).toBeVisible();
    // The browser actually loaded it
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });

  test('uploads an image from the computer and refuses non-images', async ({ page }) => {
    await createDocument(page);
    const editor = editorOf(page);
    await editor.click();

    await page.getByRole('button', { name: 'Insert image' }).click();
    await page.getByLabel('Upload image').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') });
    await expect(page.getByText('Use a PNG, JPEG, GIF, or WebP image.')).toBeVisible();

    await page.getByLabel('Upload image').setInputFiles('public/assets/images/logo.png');
    const image = editor.getByRole('img', { name: 'logo.png' });
    await expect(image).toBeVisible({ timeout: 30_000 });
    // The browser actually loaded the uploaded file
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });

  test('every toolbar button has a hover tooltip', async ({ page }) => {
    await createDocument(page);

    const buttons = page.locator('.toolbar button');
    const count = await buttons.count();
    expect(count).toBeGreaterThan(15);

    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      // A hint can miss a mouse that lands and stops dead, so keep moving until this button's own hint shows
      await expect(async () => {
        await button.hover();
        const box = (await button.boundingBox())!;
        await page.mouse.move(box.x + 4, box.y + 4, { steps: 4 });
        await expect(button).toHaveAccessibleDescription(/\S/, { timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
    }
  });
});

test.describe('document tools', () => {
  test('word count and outline follow the content', async ({ page }) => {
    await createDocument(page);

    await editorOf(page).click();
    await page.keyboard.type('# Introduction', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('one two three', { delay: 20 });

    await expect(page.getByText('4 words')).toBeVisible();

    const outline = page.getByRole('navigation', { name: 'Document outline' });
    await expect(outline.getByRole('button', { name: 'Introduction' })).toBeVisible();
  });

  test('find and replace', async ({ page }) => {
    await createDocument(page);
    const editor = editorOf(page);

    await editor.click();
    await page.keyboard.type('The cat sat on the mat.', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('Cat food.', { delay: 20 });

    // Ctrl+F opens the box; matches are counted and highlighted
    await page.keyboard.press('Control+f');
    const box = page.getByRole('dialog', { name: 'Find and replace' });
    await box.getByLabel('Find').fill('at');
    await expect(box.getByText('1 of 4')).toBeVisible();
    await expect.poll(() => page.evaluate(() => CSS.highlights.get('find-match')?.size)).toBe(4);
    await box.getByLabel('Find').press('Enter');
    await expect(box.getByText('2 of 4')).toBeVisible();
    await box.getByLabel('Find').press('Shift+Enter');
    await expect(box.getByText('1 of 4')).toBeVisible();

    await box.getByLabel('Find').fill('cat');
    await expect(box.getByText('1 of 2')).toBeVisible();
    await box.getByRole('button', { name: 'Match case' }).click();
    await expect(box.getByText('1 of 1')).toBeVisible();

    // A bad regular expression says so instead of failing
    await box.getByRole('button', { name: 'Use regular expression' }).click();
    await box.getByLabel('Find').fill('(');
    await expect(box.getByText('Invalid pattern')).toBeVisible();
    await box.getByLabel('Find').fill('[cm]at');
    await expect(box.getByText('1 of 2')).toBeVisible();

    // Replace one, then all; a regular expression can reuse what it found
    await box.getByRole('button', { name: 'Show replace' }).click();
    await box.getByLabel('Replace with').fill('dog');
    await box.getByRole('button', { name: 'Replace', exact: true }).click();
    await expect(editor).toContainText('The dog sat on the mat.');
    await box.getByLabel('Find').fill('(\\w+)at');
    await box.getByLabel('Replace with').fill('$1og');
    await box.getByRole('button', { name: 'Replace all' }).click();
    await expect(editor).toContainText('The dog sog on the mog.');
    await expect(editor).toContainText('Cog food.');
    await expect(box.getByText('No results')).toBeVisible();

    // Escape closes it and clears the highlights
    await box.getByLabel('Find').press('Escape');
    await expect(box).toBeHidden();
    await expect.poll(() => page.evaluate(() => CSS.highlights.has('find-match'))).toBe(false);
  });

  test('downloads the document as Markdown', async ({ page }) => {
    await createDocument(page);

    await editorOf(page).click();
    await page.keyboard.type('# Notes', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('- remember this', { delay: 20 });

    await page.getByRole('button', { name: 'Download' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Markdown (.md)' }).click(),
    ]);

    expect(download.suggestedFilename()).toBe('Untitled.md');
    const markdown = await readFile((await download.path())!, 'utf8');
    expect(markdown).toContain('# Notes');
    expect(markdown).toContain('- remember this');
  });

  test('makes a copy that you own, with the same text', async ({ page }) => {
    const original = await createDocument(page);

    await editorOf(page).click();
    await page.keyboard.type('# Plans', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('Copy me exactly', { delay: 20 });

    await page.getByRole('button', { name: 'Make a copy' }).click();
    await page.waitForURL((url) => /\/documents\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith(original));
    await waitForEditor(page);

    await expect(page.getByText('Copy of Untitled')).toBeVisible();
    await expect(editorOf(page).locator('h1')).toHaveText('Plans');
    await expect(editorOf(page)).toContainText('Copy me exactly');

    // The copy is a separate document: typing in it leaves the original alone
    await editorOf(page).click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' and more', { delay: 20 });
    await page.goto(`/documents/${original}`);
    await waitForEditor(page);
    await expect(editorOf(page)).toContainText('Copy me exactly');
    await expect(editorOf(page)).not.toContainText('and more');
  });

  test('downloads the document as Word, with suggestions as tracked changes', async ({ page }) => {
    await createDocument(page);
    const editor = editorOf(page);

    await editor.click();
    await page.keyboard.type('# Notes', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('Plain and **bold** text ', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('- first point', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('1. step one', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Read https://liveblocks.io today', { delay: 20 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('The quick brown fox', { delay: 20 });

    // Suggest "red" for "brown"
    await page.keyboard.press('End');
    for (let i = 0; i < ' fox'.length; i++) await page.keyboard.press('ArrowLeft');
    for (let i = 0; i < 'brown'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
    await waitForSelection(page, 'brown');
    await page.getByRole('button', { name: 'Suggest edit' }).click();
    await page.getByLabel('Suggested text').fill('red');
    await page.getByRole('button', { name: 'Suggest', exact: true }).click();
    await expect(editor.locator('ins')).toHaveText('red');

    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await page.getByRole('button', { name: 'Insert 3 × 3 table' }).click();
    await page.keyboard.type('cell text', { delay: 20 });

    await page.getByRole('button', { name: 'Download' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Word document (.docx)' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('Untitled.docx');

    const files = unzipSync(new Uint8Array(await readFile((await download.path())!)));
    const xml = strFromU8(files['word/document.xml']);
    const links = strFromU8(files['word/_rels/document.xml.rels']);

    expect(xml).toMatch(/<w:pStyle w:val="Heading1"\/>.*?Notes/);
    expect(xml).toMatch(/<w:b\/>.*?<w:t xml:space="preserve">bold<\/w:t>/);
    expect(xml).toMatch(/<w:numPr>.*?first point/); // a bullet
    expect(xml).toMatch(/<w:numPr>.*?step one/); // a number
    expect(xml).toContain('<w:hyperlink');
    expect(links).toContain('Target="https://liveblocks.io"');
    expect(xml).toMatch(/<w:del [^>]*w:author="Olivia Owner".*?<w:delText[^>]*>brown<\/w:delText>/);
    expect(xml).toMatch(/<w:ins [^>]*w:author="Olivia Owner".*?red/);
    expect(xml).toMatch(/<w:tbl>.*cell text.*<\/w:tbl>/);
  });

  test('delete dialog opens and Cancel closes it', async ({ page }) => {
    await createDocument(page);

    // Regression: this dialog used to crash with a Radix Slot error
    await page.locator('.toolbar-wrapper').getByRole('button').filter({ has: page.getByAltText('delete') }).click();
    await expect(page.getByRole('dialog', { name: 'Delete document' })).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  });
});

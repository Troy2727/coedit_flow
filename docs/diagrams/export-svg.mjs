// Saves each diagram as two SVG pictures, for GitHub's dark and light theme.
// Run with: node docs/diagrams/export-svg.mjs (needs Chrome)
// GitHub shows pictures without web fonts, so every text becomes a shape.
import { writeFile } from 'node:fs/promises';

import { chromium } from '@playwright/test';

const DIAGRAMS = ['how-it-works', 'typing-to-replay'];
const FONTS = { Manrope: 'Manrope:wght@700', 'Geist Mono': 'Geist+Mono:wght@500' };

/** Runs in the page: replaces every <text> by a <path> that looks the same. */
async function textToShapes(fontUrls) {
  const fonts = {};
  for (const [family, url] of Object.entries(fontUrls)) {
    fonts[family] = window.opentype.parse(await (await fetch(url)).arrayBuffer());
  }
  await document.fonts.ready;

  for (const text of document.querySelectorAll('svg text')) {
    const style = getComputedStyle(text);
    const size = parseFloat(style.fontSize);
    const letterSpacing = (parseFloat(style.letterSpacing) || 0) / size;
    const start = text.getStartPositionOfChar(0);
    const font = fonts[style.fontFamily.split(',')[0].replaceAll('"', '')];

    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('class', text.getAttribute('class'));
    shape.setAttribute('d', font.getPath(text.textContent, start.x, start.y, size, { letterSpacing }).toPathData(2));
    text.replaceWith(shape);
  }
}

const fontUrls = {};
for (const [family, query] of Object.entries(FONTS)) {
  const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${query}`)).text();
  fontUrls[family] = css.match(/url\((.+?\.ttf)\)/)[1];
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const name of DIAGRAMS) {
  await page.goto(new URL(`${name}.html`, import.meta.url).href);
  await page.addScriptTag({ url: 'https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/dist/opentype.min.js' });
  await page.evaluate(textToShapes, fontUrls);

  for (const theme of ['dark', 'light']) {
    const svg = await page.locator('svg').evaluate((element, className) => {
      element.setAttribute('class', className);
      return new XMLSerializer().serializeToString(element);
    }, theme);
    await writeFile(new URL(`renders/${name}-${theme}.svg`, import.meta.url), svg + '\n');
  }
}
await browser.close();

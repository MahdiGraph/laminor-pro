'use strict';
/*
 * Offline test: can Laminor Pro still read a song page when laminor.org
 * changes its markup? Each fixture is a song page in a markup the site has
 * used or plausibly could use next. Pages are served at laminor.org URLs by
 * this script (no network), so the content scripts run as on the real site.
 *
 *   npm install
 *   npx playwright-core install chromium   # once
 *   npm run test:fixtures
 *
 * CHROMIUM_PATH=/path/to/chromium overrides the browser.
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXT = path.resolve(__dirname, '../../extension');

// A made-up song: two chord lines over two lines of placeholder lyrics.
const CHORD_LINES = ['Am       G        C', 'F        E7       Am'];
const LYRICS = ['یک دو سه چهار پنج شش هفت', 'هشت نه ده یازده دوازده'];
const CHORDS = 'Am G C F E7 Am';
const UP_TWO = 'Bm A D G F#7 Bm';

// Chord line text with each chord wrapped by `wrap(chord)`.
const markChords = (line, wrap) => line.replace(/\S+/g, (chord) => wrap(chord));

/** Sheet markups, keyed by name. Chords carry data-test-chord so the test can measure them. */
const SHEETS = {
  // laminor.org, November 2026: CSS modules named "<file>__<hash>__<name>".
  'nov-2026': () => {
    const c = (name) => `chord-lyrics-module__i0pirW__${name}`;
    return `<div dir="rtl" class="ml-auto ${c('sheet')}">${CHORD_LINES.map(
      (line, i) => `<div><div dir="ltr" class="${c('sourceLine')} ${c('chordLine')}">${markChords(line, (ch) => `<span dir="ltr" data-test-chord class="${c('chord')}">${ch}</span>`)}</div><div dir="ltr" class="${c('sourceLine')} ${c('lyricLine')}">${LYRICS[i]}</div></div><div class="${c('sourceLine')}" aria-hidden="true"></div>`
    ).join('')}</div>`;
  },
  // laminor.org, December 2026: "<hash>_<name>", the sheet inside a scroll box that carries dir.
  'dec-2026': () => {
    const c = (name) => `i0pirW_${name}`;
    return `<div dir="rtl" class="max-w-full overflow-x-auto"><div class="ml-auto w-max min-w-full ${c('sheet')}">${CHORD_LINES.map(
      (line, i) => `<div><div dir="ltr" class="${c('sourceLine')} ${c('chordLine')}">${markChords(line, (ch) => `<span dir="ltr" data-test-chord class="${c('chord')}">${ch}</span>`)}</div><div dir="ltr" class="${c('sourceLine')} ${c('lyricLine')}">${LYRICS[i]}</div></div>`
    ).join('')}</div></div>`;
  },
  // Next.js's default naming: "<file>_<name>__<hash>".
  'next-default': () => {
    const c = (name) => `ChordLyrics_${name}__Xy12z`;
    return `<div dir="rtl" class="${c('sheet')}">${CHORD_LINES.map(
      (line, i) => `<div class="${c('chordLine')}">${markChords(line, (ch) => `<b data-test-chord class="${c('chord')}">${ch}</b>`)}</div><div class="${c('lyricLine')}">${LYRICS[i]}</div>`
    ).join('')}</div>`;
  },
  // No meaningful class names at all: found by its text.
  'no-names': () =>
    `<div dir="rtl" class="q1">${CHORD_LINES.map(
      (line, i) => `<div class="q2">${markChords(line, (ch) => `<span data-test-chord class="q3" style="color:#2563eb;font-weight:700">${ch}</span>`)}</div><div class="q2">${LYRICS[i]}</div>`
    ).join('')}</div>`,
  // One block of text, like the site's old <pre>.
  pre: () =>
    `<pre dir="rtl" class="z">${CHORD_LINES.map((line, i) => `${markChords(line, (ch) => `<span data-test-chord class="z1">${ch}</span>`)}\n${LYRICS[i]}`).join('\n\n')}</pre>`,
  // Word by word, each chord above its word (a layout the site already has styles for).
  words: () => {
    const c = (name) => `i0pirW_${name}`;
    const words = LYRICS.map((line) => line.split(' '));
    const chords = CHORD_LINES.map((line) => line.split(/\s+/));
    return `<div dir="rtl" class="${c('sheet')}">${words
      .map(
        (line, i) =>
          `<div class="${c('row')}">${line
            .map((word, j) => {
              const chord = j % 2 === 0 ? chords[i][j / 2] : null;
              return `<span class="${c('word')}">${chord ? `<span class="${c('chordRow')}"><span data-test-chord class="${c('chord')}">${chord}</span></span>` : ''}${word}</span>`;
            })
            .join(' ')}</div>`
      )
      .join('')}</div>`;
  },
};

// A song page of the site around a sheet: header with the key, the site's tools, the sheet.
const page = (sheet) => `<!doctype html>
<html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>آکورد گیتار آهنگ آزمایشی از خواننده - لامینور</title>
<style>
  body { font: 16px/1.8 sans-serif; margin: 0; }
  [class*="Line"], .q2 { white-space: pre; text-align: right; }
  [class*="chordLine"], .q2 { direction: ltr; }
  [class*="_chord"]:not([class*="Line"]):not([class*="Row"]) { color: #2563eb; font-weight: 700; padding-inline: 2px; }
  [class*="_word"] { display: inline-flex; flex-direction: column; }
</style></head>
<body><main><section>
  <header><h1>آکورد آهنگ آزمایشی</h1><a href="/artists/test">خواننده</a><span>گام اصلی: <b dir="ltr">Am</b></span></header>
  <div class="tools"><div class="grid"><div data-chord-tool="guide">راهنمای آکورد</div><div data-chord-tool="capo">ساده‌سازی با کاپو</div></div></div>
  <article><div id="chord-text-section">${sheet}</div></article>
</section></main><next-route-announcer></next-route-announcer></body></html>`;

/** Every fixture page by name, plus one the extension can't read. */
function fixturePages() {
  return {
    ...Object.fromEntries(Object.entries(SHEETS).map(([name, sheet]) => [name, page(sheet())])),
    // A song page whose sheet the extension can't read (chords drawn as images, say).
    unreadable: page(`<div><img alt="Am G C" src="data:,"><p>${LYRICS.join('</p><p>')}</p></div>`),
  };
}

module.exports = { fixturePages, SHEETS: Object.keys(SHEETS), CHORDS, UP_TWO };

let failures = 0;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : '  — ' + JSON.stringify(detail)}`);
}

async function main() {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'laminor-pro-fixtures-')), {
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    viewport: { width: 1100, height: 800 },
  });
  const pages = fixturePages();
  await ctx.route('https://laminor.org/**', (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname).split('/').pop();
    if (pages[name]) route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pages[name] });
    else route.fulfill({ status: 404, body: '' });
  });

  const tab = await ctx.newPage();
  const errors = [];
  tab.on('pageerror', (e) => errors.push(e.message));
  tab.on('console', (m) => /Laminor Pro/.test(m.text()) && errors.push(m.text()));
  const names = () => tab.locator('[data-lp-sheet] .lp-c-name').allTextContents().then((n) => n.join(' '));

  for (const name of Object.keys(SHEETS)) {
    await tab.goto(`https://laminor.org/artists/test/${name}`);
    const found = await tab.waitForSelector('.lp-panel', { timeout: 10000 }).then(() => true, () => false);
    if (!found) {
      check(`${name}: sheet found`, false);
      continue;
    }
    const layout = await tab.evaluate(() => {
      const copy = document.querySelector('[data-lp-sheet]');
      const original = document.querySelector('[data-lp-original]');
      const hidden = getComputedStyle(original).display === 'none';
      const at = (els, box) => els.map((e) => {
        const r = e.getBoundingClientRect();
        return [box.right - r.right, r.top - box.top, r.width];
      });
      original.removeAttribute('data-lp-original');
      copy.style.display = 'none';
      const a = at([...original.querySelectorAll('[data-test-chord]')], original.getBoundingClientRect());
      original.setAttribute('data-lp-original', '');
      copy.style.display = '';
      // Rebuilt chord lines hold our slots; in a word layout the site's own chord elements stay.
      const marked = [...copy.querySelectorAll('[data-test-chord]')];
      const b = at(marked.length ? marked : [...copy.querySelectorAll('.lp-c')], copy.getBoundingClientRect());
      const drift = a.length === b.length ? Math.max(0, ...a.map((p, i) => Math.max(...p.map((v, j) => Math.abs(v - b[i][j]))))) : 999;
      return { hidden, drift: Math.round(drift * 100) / 100 };
    });
    check(`${name}: sheet found and replaced`, layout.hidden && (await names()) === CHORDS, await names());
    check(`${name}: chords keep their place`, layout.drift <= 1, `${layout.drift}px`);
    await tab.click('.lp-panel button[title="نیم‌پرده بالاتر"]');
    await tab.click('.lp-panel button[title="نیم‌پرده بالاتر"]');
    check(`${name}: transposes`, (await names()) === UP_TWO, await names());
  }

  await tab.goto('https://laminor.org/artists/test/unreadable');
  await tab.waitForTimeout(6000);
  const unreadable = await tab.evaluate(() => ({
    notice: Boolean(document.querySelector('.lp-notice:not([hidden])')),
    report: (document.querySelector('.lp-notice-report') || {}).href || '',
    siteTools: getComputedStyle(document.querySelector('[data-chord-tool="guide"]')).display !== 'none',
  }));
  check('unreadable page: says so, with a report link', unreadable.notice && unreadable.report.startsWith('https://github.com/MahdiGraph/laminor-pro/issues/new'), unreadable.report.slice(0, 60));
  check("unreadable page: the site's own tools come back", unreadable.siteTools);

  check('no extension errors', errors.length === 0, errors);
  await ctx.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(2);
  });
}

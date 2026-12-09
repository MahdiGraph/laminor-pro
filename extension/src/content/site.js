/*
 * Laminor Pro — laminor.org adapter.
 * Everything that depends on the site's markup lives in this file.
 *
 * The site (Next.js) renders each song page in its own <main>: a header with
 * the title, artist and original key ("گام اصلی: Cm"), the site's tools
 * (subscriber-only) and #chord-text-section with the sheet: one <div> per
 * line of the original text, chord lines holding one <span> per chord.
 * Next.js keeps recently visited pages in the DOM, hidden with display:none,
 * so several sheets can exist at the same time.
 *
 * The site has been rebuilt twice in a few weeks, so nothing here depends on
 * one exact markup. Sheets are found in layers, each one a fallback for the
 * one before:
 *   1. by the site's own names for the parts of a sheet ("sheet", "chordLine",
 *      "chord", …), whatever naming scheme its build gives the class names
 *      ("chord-lyrics-module__i0pirW__sheet" in Nov 2026, "i0pirW_sheet" in
 *      Dec 2026);
 *   2. by content: the element inside the chord section that holds the lines
 *      made of chords, whatever it is called.
 * Lines are the site's named lines, else every innermost block, else the
 * lines of a single block of text (a <pre>).
 */
(function (root) {
  'use strict';

  const LP = (root.LaminorPro = root.LaminorPro || {});
  const { parseKey, parseChord } = LP.music;
  const { parseChordLine } = LP.sheet;

  const OURS = '[data-lp-sheet], [data-lp-owned], .lp-panel, .lp-print-root';
  const BLOCKS = 'div, p, pre, li';
  const LINE_PARTS = ['sourceLine', 'chordLine', 'lyricLine'];
  const KEY_LABEL = /گام\s*اصلی\s*:?\s*([A-G][#b♯♭]?(?:m(?!aj))?)/;
  const NOTE = /^[A-G][#b♯♭]?$/;
  const LOCKED_TOOLS = '[data-chord-tool="guide"], [data-chord-tool="capo"]';
  const SONG_PATH = /^\/artists\/[^/]+\/[^/]+\/?$/;

  /** True for elements created by Laminor Pro. */
  function isOurs(el) {
    return Boolean(el.closest(OURS));
  }

  function isVisible(el) {
    return Boolean(el && el.isConnected && el.getClientRects().length);
  }

  // ---------- class names, whatever their format ----------

  const partPatterns = new Map();

  /**
   * Does one of the element's classes contain `name` as a whole part, between
   * "_" or "-" separators or the ends? "i0pirW_chord" has the part "chord";
   * "i0pirW_chordLine" has "chordLine" but not "chord".
   */
  function hasPart(el, name) {
    let re = partPatterns.get(name);
    if (!re) partPatterns.set(name, (re = new RegExp(`(?:^|[_-])${name}(?:$|[_-])`)));
    const list = el.classList;
    if (!list) return false;
    for (let i = 0; i < list.length; i++) if (re.test(list[i])) return true;
    return false;
  }

  /** Elements under `scope` with the class part `name`. */
  function withPart(scope, name) {
    return [...scope.querySelectorAll(`[class*="${name}"]`)].filter((el) => hasPart(el, name));
  }

  /** Drops the elements that contain another one of the list. */
  function innermost(list) {
    return list.filter((el) => !list.some((other) => other !== el && el.contains(other)));
  }

  // ---------- finding the sheets ----------

  /** Blocks with no block inside: the lines of a sheet of unknown markup. */
  function leafBlocks(scope) {
    return [...scope.querySelectorAll(BLOCKS)].filter((el) => !el.querySelector(BLOCKS));
  }

  /** A line made of chords only ("Am   G   C"), judged by its text alone. */
  function isChordLine(el) {
    const text = el.textContent;
    return text.length < 300 && Boolean(parseChordLine(text));
  }

  /** A block of text with several lines and several of them chord lines. */
  function isTextSheet(el) {
    const lines = el.textContent.split('\n');
    return lines.length > 2 && lines.filter((line) => parseChordLine(line)).length >= 2;
  }

  /** Where a song page shows its sheet; the whole page when it has no such section. */
  function sheetScopes() {
    const sections = [...document.querySelectorAll('[id="chord-text-section"]')];
    if (sections.length) return sections;
    const mains = innermost([...document.querySelectorAll('main')]);
    return mains.length ? mains : [document.body];
  }

  /** Layer 2: the element that holds the chord lines, whatever its name. */
  function sheetByContent(scope) {
    const blocks = leafBlocks(scope).filter((el) => !isOurs(el));
    const chordLines = blocks.filter(isChordLine);
    if (chordLines.length >= 2) {
      let common = chordLines[0].parentElement;
      while (common && common !== scope && !chordLines.every((el) => common.contains(el))) common = common.parentElement;
      return common && !isOurs(common) ? common : null;
    }
    return blocks.find(isTextSheet) || null;
  }

  /** The site's chord sheets currently in the document, hidden ones included. */
  function findSheets() {
    const named = innermost(withPart(document, 'sheet').filter((el) => !isOurs(el))).filter(
      (el) => withPart(el, 'chord').length || withPart(el, 'chordLine').length || leafBlocks(el).some(isChordLine)
    );
    if (named.length) return named;
    const found = [];
    for (const scope of sheetScopes()) {
      const sheet = sheetByContent(scope);
      if (sheet && !found.includes(sheet)) found.push(sheet);
    }
    return found;
  }

  // ---------- lines and chords of a sheet ----------

  /** Line elements of a sheet (or of our copy of it), top to bottom. */
  function lineElements(sheet) {
    const named = [...sheet.querySelectorAll('[class*="Line"]')].filter((el) => LINE_PARTS.some((part) => hasPart(el, part)));
    return named.length ? named : leafBlocks(sheet);
  }

  /** How the site shows a line: 'chords', 'text', or null when it doesn't say. */
  function lineKind(el) {
    if (hasPart(el, 'chordLine')) return 'chords';
    if (hasPart(el, 'lyricLine')) return 'text';
    return null;
  }

  /**
   * A sheet written as one block of text (like a <pre>): wraps each of its
   * lines in a <span>, keeping the line breaks, so lines can be handled one
   * by one. Only ever used on our copy.
   */
  function wrapTextLines(block) {
    const newLine = () => {
      const span = document.createElement('span');
      span.className = 'lp-line';
      return span;
    };
    const lines = [];
    let current = newLine();
    const nodes = [...block.childNodes];
    block.replaceChildren();
    for (const node of nodes) {
      if (node.nodeType === Node.TEXT_NODE && node.nodeValue.includes('\n')) {
        node.nodeValue.split('\n').forEach((part, i) => {
          if (i > 0) {
            block.append(current, '\n');
            lines.push(current);
            current = newLine();
          }
          if (part) current.append(part);
        });
      } else {
        current.append(node);
      }
    }
    block.append(current);
    lines.push(current);
    return lines;
  }

  /** The site's chord elements in a sheet: named "chord", holding one chord. */
  function chordElements(sheet) {
    return innermost(withPart(sheet, 'chord')).filter((el) => {
      const text = el.textContent.trim();
      return text && parseChordLine(text, { force: true }) && !/\s/.test(text);
    });
  }

  /** One of the site's chord elements, to give our chords the same look. */
  function chordTemplate(sheet, chordLines) {
    const named = chordElements(sheet)[0];
    if (named) return named;
    for (const line of chordLines) {
      const el = [...line.children].find((child) => parseChord(child.textContent.trim()));
      if (el) return el;
    }
    return null;
  }

  // ---------- the rest of the song page ----------

  /** The element holding one song page: its header, the tools and the sheet. */
  function pageScope(sheet) {
    for (let el = sheet.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.querySelector('h1')) return el;
    }
    return document.body;
  }

  /** Is this page a song page (where a sheet should be found)? */
  function looksLikeSongPage() {
    let path = location.pathname;
    try {
      path = decodeURIComponent(path);
    } catch (_) {
      // keep the raw path
    }
    return SONG_PATH.test(path) || Boolean(document.querySelector('[id="chord-text-section"]'));
  }

  /** { title, artist } from the song header; empty strings when not found. */
  function songInfo(scope) {
    const heading = scope.querySelector('h1');
    const title = heading ? heading.textContent.replace(/^\s*آکورد\s+(گیتار\s+)?(آهنگ\s+)?/, '').trim() : '';
    const link = scope.querySelector('header a[href^="/artists/"]') || scope.querySelector('a[href^="/artists/"]');
    return { title, artist: link ? link.textContent.trim() : '' };
  }

  /**
   * Key of the chords the sheet shows: the original key from the header,
   * moved to the selected key button when a subscriber transposed with the
   * site's own tool. Null when the page doesn't say.
   */
  function readKey(scope) {
    const header = scope.querySelector('header');
    const section = scope.querySelector('[id="chord-text-section"]');
    let original = null;
    for (const el of [header, section]) {
      const m = el && KEY_LABEL.exec(el.textContent);
      if (m && (original = parseKey(m[1]))) break;
    }
    const pressed = [...scope.querySelectorAll('button[aria-pressed="true"]')].find(
      (b) => !isOurs(b) && NOTE.test(b.textContent.trim())
    );
    const shown = pressed ? parseKey(pressed.textContent.trim()) : null;
    if (original && shown) return { root: shown.root, minor: original.minor };
    return original;
  }

  /** Where the site shows its tools; the panel goes at the top of it. */
  function toolsContainer(scope, sheet) {
    const grid = withPart(scope, 'toolsGrid')[0];
    const tool = grid || scope.querySelector('[data-chord-tool]');
    const container = tool && (grid ? grid.parentElement : tool.parentElement && tool.parentElement.parentElement);
    if (!container || container.contains(sheet) || container.querySelector('h1') || isOurs(container)) return null;
    return container;
  }

  /** The site's "download PDF" buttons (subscriber-only) under `rootEl`. */
  function pdfButtons(rootEl) {
    return [...rootEl.querySelectorAll('button')].filter(
      (b) => !isOurs(b) && /PDF/.test(b.textContent) && /دانلود/.test(b.textContent)
    );
  }

  /**
   * The site's subscriber-only controls that Laminor Pro replaces: chord
   * guide, capo simplification, key picker with "save key", auto-scroll and
   * PDF download. The rhythm videos stay: they are not replaced.
   */
  function lockedControls(scope, sheet) {
    const found = new Set();
    const add = (el) => {
      if (el && !isOurs(el) && !el.contains(sheet) && !el.querySelector('h1')) found.add(el);
    };
    const tools = [...scope.querySelectorAll(LOCKED_TOOLS)];
    tools.forEach(add);
    // A tools grid with nothing else in it would stay behind as an empty box.
    for (const grid of new Set(tools.map((el) => el.parentElement))) {
      if (grid && [...grid.children].every((child) => child.matches(LOCKED_TOOLS))) add(grid);
    }
    const keyButton = scope.querySelector('button[aria-label*="گام اصلی"], button[aria-controls="mobile-key-picker"]');
    if (keyButton) add(keyButton.closest('section'));
    for (const button of scope.querySelectorAll('button[aria-label="شروع اسکرول خودکار"]')) add(button);
    pdfButtons(scope).forEach(add);
    return [...found];
  }

  LP.site = {
    isOurs,
    isVisible,
    hasPart,
    findSheets,
    lineElements,
    lineKind,
    wrapTextLines,
    chordElements,
    chordTemplate,
    isTextSheet,
    pageScope,
    looksLikeSongPage,
    songInfo,
    readKey,
    toolsContainer,
    pdfButtons,
    lockedControls,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

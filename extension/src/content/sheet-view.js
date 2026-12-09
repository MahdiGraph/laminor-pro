/*
 * Laminor Pro — renders the interactive copy of the chord sheet.
 * The copy is a deep clone of the site's sheet, so every wrapper, class and
 * lyric marker looks exactly like the original. Every chord sits in a "slot"
 * that keeps the width of the original chord (an invisible copy of its text)
 * with the displayed name on top of it, so changing a chord never moves the
 * other chords or the lyrics.
 *
 * Two layouts are handled:
 *   - chord lines above lyric lines (the site's layout): each chord line is
 *     rebuilt from its text, so chords the site didn't mark are found too;
 *   - chords among the words of a line (a word-by-word layout): each of the
 *     site's chord elements becomes a slot where it is.
 */
(function (root) {
  'use strict';

  const LP = (root.LaminorPro = root.LaminorPro || {});
  const { h } = LP.dom;
  const { site } = LP;
  const parser = LP.sheet;

  /**
   * A slot; `look` is a chord element of the site whose class, style and
   * direction it copies. Nothing else is added that could change how the
   * browser orders the line's text (no dir, no inline-block of our own).
   */
  function slot(text, chord, index, line, look) {
    const name = h('span', { class: 'lp-c-name' }, text);
    const el = h(
      'span',
      { class: look ? `${look.getAttribute('class') || ''} lp-c` : 'lp-c', dataset: { i: String(index) } },
      h('span', { class: 'lp-c-in' }, h('span', { class: 'lp-c-ghost', 'aria-hidden': 'true' }, text), name)
    );
    for (const attr of ['style', 'dir']) {
      if (look && look.hasAttribute(attr)) el.setAttribute(attr, look.getAttribute(attr));
    }
    return { chord, slot: el, name, line };
  }

  /** Chord lines are rebuilt: text stays text, each chord becomes a slot. */
  function lineSlots(model, lineEls, look) {
    const slots = [];
    model.lines.forEach((line, index) => {
      const lineEl = lineEls[index];
      if (line.kind !== 'chords' || !lineEl) return;
      const parts = line.segments.map((segment) => {
        if (!segment.chord) return document.createTextNode(segment.text);
        const s = slot(segment.text, segment.chord, slots.length, index, look);
        slots.push(s);
        return s.slot;
      });
      lineEl.replaceChildren(...parts);
    });
    return slots;
  }

  /** Chords among words: each chord element of the site becomes a slot in place. */
  function elementSlots(chordEls) {
    const slots = [];
    for (const el of chordEls) {
      const segments = parser.parseChordLine(el.textContent, { force: true });
      if (!segments) continue;
      const parts = segments.map((segment) => {
        if (!segment.chord) return document.createTextNode(segment.text);
        // Each slot is its own "line": the page already lists them in reading order.
        // The site's element around it keeps its look.
        const s = slot(segment.text, segment.chord, slots.length, slots.length, null);
        slots.push(s);
        return s.slot;
      });
      el.replaceChildren(...parts);
    }
    return slots;
  }

  /**
   * Builds the copy of the site's sheet `original`. Returns
   * { sheet, slots, rtl } — slots[i].chord is the parsed chord and
   * slots[i].name the element showing its name — or null when the sheet has
   * no chords.
   */
  function buildSheet(original) {
    const copy = original.cloneNode(true);
    copy.removeAttribute('id');
    copy.removeAttribute('data-lp-original');
    copy.setAttribute('data-lp-sheet', '');
    copy.classList.add('lp-sheet');

    let lineEls = site.lineElements(copy);
    if (!lineEls.length || (lineEls.length === 1 && site.isTextSheet(lineEls[0]))) {
      lineEls = site.wrapTextLines(lineEls[0] || copy);
    }
    const model = parser.parseLines(lineEls.map((el) => ({ text: el.textContent, kind: site.lineKind(el) })));

    const lineIndex = new Map(lineEls.map((el, i) => [el, i]));
    const lineOf = (el) => {
      for (let node = el; node && node !== copy; node = node.parentElement) {
        if (lineIndex.has(node)) return lineIndex.get(node);
      }
      return -1;
    };
    const chordEls = site.chordElements(copy);
    const amongWords = chordEls.some((el) => {
      const i = lineOf(el);
      return i < 0 || model.lines[i].kind !== 'chords';
    });

    let slots;
    if (amongWords) {
      slots = elementSlots(chordEls);
    } else {
      const chordLines = lineEls.filter((el, i) => model.lines[i].kind === 'chords');
      const look = site.chordTemplate(copy, chordLines);
      slots = lineSlots(model, lineEls, look);
      if (!look) for (const s of slots) s.slot.classList.add('lp-c-plain');
    }
    if (!slots.length) return null;
    copy.classList.toggle('lp-ltr', !model.rtl);
    return { sheet: copy, slots, rtl: model.rtl };
  }

  /**
   * Slot indexes in the order a player meets them. In a right-aligned sheet
   * of Persian lyrics the rightmost chord of a line comes first.
   */
  function readingOrder(slots, rtl) {
    const order = [];
    let line = [];
    const flush = () => {
      order.push(...(rtl ? line.reverse() : line));
      line = [];
    };
    slots.forEach((s, i) => {
      if (i > 0 && s.line !== slots[i - 1].line) flush();
      line.push(i);
    });
    flush();
    return order;
  }

  /**
   * Marks the slots that sit in right-to-left lines (see content.css). Needs
   * the copy in the page, to read the direction each line inherits.
   */
  function markDirections(slots) {
    for (const s of slots) {
      const line = s.slot.parentElement;
      s.slot.classList.toggle('lp-c-rtl', Boolean(line) && getComputedStyle(line).direction === 'rtl');
    }
  }

  /** Writes the displayed names; `shown[i]` matches `slots[i]`. */
  function updateSheet(slots, shown) {
    slots.forEach((s, i) => {
      const text = shown[i].name;
      if (s.name.textContent !== text) s.name.textContent = text;
      s.slot.classList.toggle('lp-c-changed', text !== s.chord.text);
    });
  }

  LP.sheetView = { buildSheet, markDirections, updateSheet, readingOrder };
})(typeof globalThis !== 'undefined' ? globalThis : this);

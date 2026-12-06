// Pulls the entries out of Lyndy Abraham's "A Dictionary of Alchemical Imagery" (PDF scan with an OCR
// text layer) into private/alchemy/entries.json. That file is the book's own text, so it stays out of
// git (see .gitignore): `npm run seal` encrypts it for the site.
//
//   npm run extract -- "C:/path/to/LyndyDictionaryAlchemicalImagery.pdf"
//
// Each PDF page is a two-page spread. On every book page the headword sits in bold in the left
// margin and the entry runs in one column beside it, so the parser works on the word positions
// pdf.js reports: halves of the spread, lines by height on the page, headwords by being bold and
// out in the margin. The OCR layer drops line-end hyphens, runs some words together and reads
// small capitals as spaced-out letters; cleanup.mjs repairs what it can.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildVocabulary, cleanHeadword, cleanText, joinLines } from './cleanup.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'private/alchemy/entries.json');
const FIXES = path.join(ROOT, 'data/alchemy/fixes.json');

const LAST_PAGE = 221;
const BODY_MIN_H = 8; // body text is 8.5pt; running heads, captions and page numbers are 7–7.5
const HEADWORD_MIN_H = 7.3; // a few headwords were OCR'd a size small
const SMALL_CAPS_MAX_H = 6.5; // source abbreviations (TCB, HM...) in small capitals

// Headwords the OCR misread
const HEADWORD_FIXES = {
  ')(^blution': 'ablution',
};

async function readPages(file) {
  const doc = await getDocument({ data: new Uint8Array(await readFile(file)), verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { width } = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    await page.getOperatorList(); // loads the font objects, which say which are bold and italic
    const style = {};
    for (const it of tc.items) {
      if (style[it.fontName]) continue;
      let f = {};
      try { f = page.commonObjs.get(it.fontName) ?? {}; } catch {}
      style[it.fontName] = { bold: Boolean(f.bold), italic: Boolean(f.italic) };
    }
    const items = tc.items
      .filter((it) => it.str.trim())
      .map((it) => ({
        x: it.transform[4],
        y: it.transform[5],
        w: it.width,
        h: it.height,
        str: it.str,
        ...style[it.fontName],
      }));
    pages.push({ n, width, items });
  }
  return pages;
}

// Items of one book page into lines, top to bottom, each sorted left to right.
function toLines(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    // Headwords sit a few points off their line's baseline, so group loosely.
    const line = lines.find((l) => Math.abs(l.y - it.y) <= 4.5);
    if (line) line.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const l of lines) l.items.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

// One book page: its number, and its lines tagged as headword starts, paragraph starts or runs.
function readBookPage(items, side) {
  let number = null;
  for (const it of items) if (it.h < BODY_MIN_H && /^\d{1,3}$/.test(it.str.trim()) && it.y < 40) number = Number(it.str.trim());

  const lines = toLines(items)
    // Running heads, page numbers and figure captions: lines with no body-size text.
    .filter((l) => l.items.some((it) => it.h >= BODY_MIN_H))
    // Running head at the top (sometimes OCR'd at body size)
    .filter((l) => l.y < 645);
  if (!lines.length) return { side, number, lines: [] };

  // The body column's left edge drifts a few points down the page (the scan is slightly skewed).
  // Fit it from lines that start with ordinary text.
  const starts = lines.map((l) => l.items.find((it) => it.h >= BODY_MIN_H)?.x ?? l.items[0].x);
  const indent = median(starts);

  const out = [];
  for (const [i, l] of lines.entries()) {
    const first = l.items[0];
    const head = [];
    // Headwords hang in the margin. The OCR usually marks them bold, but not on every page, so
    // anything starting well out in the margin counts, plus any bold words that follow it.
    if (first.x < indent - 12 && first.h >= HEADWORD_MIN_H) {
      for (const it of l.items) {
        const inMargin = it.x + it.w < indent - 2;
        if (!(it.bold || (inMargin && !head.some((h) => h.bold)))) break;
        if (!inMargin && !it.bold) break;
        head.push(it);
      }
    }
    const rest = l.items.slice(head.length);
    const start = rest[0]?.x ?? indent;
    // A paragraph indent is ~8pt in from the lines around it.
    const near = [starts[i - 1], starts[i + 1]].filter((v) => v != null);
    const paragraph = !head.length && near.length > 0 && start - Math.min(...near) > 5 && start - indent > 4;
    out.push({ y: l.y, headword: head.length ? head.map((it) => it.str).join(' ') : null, items: rest, paragraph });
  }
  return { side, number, lines: out };
}

// The text of a line's items, with italics marked and small capitals joined up and capitalised.
function lineText(items) {
  let text = '';
  let prev = null;
  for (const it of items) {
    let s = it.str;
    if (it.h < SMALL_CAPS_MAX_H) s = s.replace(/\s+/g, '').toUpperCase();
    if (it.italic && it.h >= BODY_MIN_H) s = `\u0001${s}\u0002`;
    if (prev) {
      const gap = it.x - (prev.x + prev.w);
      const tight = prev.h < BODY_MIN_H || it.h < BODY_MIN_H; // citation brackets hug their contents
      if (gap > (tight ? 2.2 : 1) && !/\s$/.test(text) && !/^\s/.test(s)) text += ' ';
    }
    text += s;
    prev = it;
  }
  return text.replace(/\u0002\s*\u0001/g, ' ').replace(/\s+/g, ' ').trim();
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Give the path to the PDF: npm run extract -- "path/to/book.pdf"');
  const pages = await readPages(file);

  // Book pages in reading order: left then right half of each spread.
  const bookPages = [];
  for (const p of pages) {
    const mid = p.width / 2;
    for (const side of ['left', 'right']) {
      const items = p.items.filter((it) => (side === 'left' ? it.x < mid : it.x >= mid));
      bookPages.push({ pdfPage: p.n, ...readBookPage(items, side) });
    }
  }

  // Page numbers: the OCR reads many of them, some wrongly. Every half is one page, so take the
  // most common offset between a half's position and the number printed on it.
  const offsets = new Map();
  for (const [i, bp] of bookPages.entries()) if (bp.number != null) offsets.set(bp.number - i, (offsets.get(bp.number - i) ?? 0) + 1);
  const offset = [...offsets].sort((a, b) => b[1] - a[1])[0][0];
  for (const [i, bp] of bookPages.entries()) bp.number = i + offset;

  // The dictionary runs from "ablution" on page 1 to "zephyr" on page 221; the Bibliography follows.
  const entries = [];
  let current = null;
  let started = false;
  for (const bp of bookPages) {
    for (const line of bp.lines) {
      const text = lineText(line.items);
      if (!started) {
        if (line.headword && /blution/i.test(line.headword)) started = true;
        else continue;
      }
      if (bp.number > LAST_PAGE) break;
      if (line.headword) {
        current = { headword: HEADWORD_FIXES[line.headword.trim()] ?? line.headword.trim(), page: bp.number, paragraphs: [[]] };
        entries.push(current);
      } else if (line.paragraph && current.paragraphs.at(-1).length) {
        current.paragraphs.push([]);
      }
      if (text) current.paragraphs.at(-1).push(text);
    }
  }

  const vocab = buildVocabulary(entries.flatMap((e) => e.paragraphs.flat()));
  const cleaned = entries.map((e) => {
    // A cross-reference in bold can run on from the headword: "apples see Atalanta, ..."
    const raw = e.headword.replace(/[\u0001\u0002]/g, '');
    const at = raw.search(/(?:\s|(?<=[a-z]))see(?=\s|[A-Za-z]{3})/);
    const head = at > 0 ? raw.slice(0, at) : raw;
    const paragraphs = e.paragraphs.map((lines) => cleanText(joinLines(lines, vocab), vocab)).filter(Boolean);
    if (at > 0) paragraphs.unshift(cleanText(raw.slice(at).trim().replace(/^see(?=\S)/, 'see '), vocab));
    return { headword: cleanHeadword(head, vocab), page: e.page, paragraphs };
  });
  const fixed = applyFixes(cleaned, JSON.parse(await readFile(FIXES, 'utf8')));

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(fixed, null, 1));
  console.log(`${fixed.length} entries -> ${path.relative(ROOT, OUT)}`);
}

// Corrections from data/alchemy/fixes.json (see its _about).
function applyFixes(entries, fixes) {
  const out = [];
  for (let i = 0; i < entries.length; i++) {
    let e = { ...entries[i], paragraphs: [...entries[i].paragraphs] };
    if (fixes.drop.includes(e.headword)) continue;
    if (fixes.mergeIntoPrevious.includes(e.headword) && out.length) {
      // The text carries on mid-sentence, so its first piece joins the previous paragraph.
      const prev = out.at(-1);
      const [first, ...rest] = e.paragraphs;
      if (first) prev.paragraphs[prev.paragraphs.length - 1] = `${prev.paragraphs.at(-1) ?? ''} ${first}`.trim();
      prev.paragraphs.push(...rest);
      continue;
    }
    if (fixes.joinWithNext.includes(e.headword) && entries[i + 1]) {
      const next = entries[++i];
      const [first = '', ...rest] = next.paragraphs;
      const paragraphs = [...e.paragraphs];
      if (paragraphs.length) paragraphs[paragraphs.length - 1] = `${paragraphs.at(-1)} ${first}`.trim();
      else if (first) paragraphs.push(first);
      e = { ...e, headword: `${e.headword} ${next.headword}`, paragraphs: [...paragraphs, ...rest] };
    }
    const fix = fixes.rename[e.headword];
    if (typeof fix === 'string') e.headword = fix;
    else if (fix) e = { ...e, headword: fix.headword, paragraphs: fix.text ? [fix.text] : e.paragraphs };
    e.paragraphs = e.paragraphs.map((p) => fixText(p, fixes)).filter(Boolean);
    out.push(e);
  }
  return out;
}

// textFixes, plus the headword corrections wherever the text names that headword in a
// cross-reference ("see At al anta" -> "see Atalanta"). Very short misreadings ("com") are left
// alone, since they could be real words elsewhere.
function fixText(text, fixes) {
  let t = fixes.textFixes.reduce((s, [from, to]) => s.split(from).join(to), text);
  for (const [from, to] of Object.entries(fixes.rename)) {
    if (typeof to !== 'string' || from.length < 5 || from === to) continue;
    const esc = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`(?<![A-Za-z])\\*?${esc}(?![A-Za-z])`, 'g'), (m) => (m.startsWith('*') ? `*${to}` : to));
  }
  return t;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

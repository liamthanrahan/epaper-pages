// Repairs for the OCR text layer of the dictionary scan. The scan's text is good letter by letter;
// the faults are in the spacing:
//   - line-end hyphens are gone ("ele" / "ments")
//   - spaces are missing, mostly in italic titles ("TheCompoundof Alchymie", "alchemistbrought")
//   - the book's cross-reference asterisk often comes through as "‘ " ("the ‘ nigredo")
// Words are judged against an English word list plus the book's own vocabulary, so old spellings
// and alchemical terms the list lacks ("Alchymie", "nigredo") still count as words.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ENGLISH = new Set(JSON.parse(readFileSync(require.resolve('an-array-of-english-words/index.json'), 'utf8')));

// Italic runs are marked with \u0001 ... \u0002 until the text is turned into HTML.
const MARKS = /[\u0001\u0002]/g;
const WORD = /[A-Za-zÀ-ɏ]+/g;

// Word and word-pair counts from the book itself. Only words inside a line count, since the first
// and last words of a line may be halves of a broken word.
export function buildVocabulary(lines) {
  const words = new Map();
  const pairs = new Map();
  for (const line of lines) {
    const toks = line.replace(MARKS, '').match(WORD) ?? [];
    for (let i = 1; i < toks.length - 1; i++) {
      const w = toks[i].toLowerCase();
      words.set(w, (words.get(w) ?? 0) + 1);
      if (i < toks.length - 2) {
        const p = `${w} ${toks[i + 1].toLowerCase()}`;
        pairs.set(p, (pairs.get(p) ?? 0) + 1);
      }
    }
  }
  return { words, pairs };
}

const count = (vocab, w) => vocab.words.get(w.toLowerCase()) ?? 0;
const isWord = (vocab, w) => ENGLISH.has(w.toLowerCase()) || count(vocab, w) >= 3;

// Joins a paragraph's lines, mending words that were hyphenated across a line break.
export function joinLines(lines, vocab) {
  let text = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!text) { text = line; continue; }
    if (/[A-Za-z]-$/.test(text.replace(MARKS, ''))) {
      // A hyphen that survived is a real one ("Horse-" / "belly"): keep it, no space.
      text = joinTight(text, line);
      continue;
    }
    const a = text.replace(MARKS, '').match(/([A-Za-zÀ-ɏ]+)$/)?.[1];
    const b = line.replace(MARKS, '').match(/^([A-Za-zÀ-ɏ]+)/)?.[1];
    if (a && b && /^[a-z]/.test(b) && shouldJoin(a, b, vocab)) text = joinTight(text, line);
    else text += ` ${line}`;
  }
  return text;
}

// Glue two pieces with no space, merging italic runs that meet at the join.
function joinTight(a, b) {
  return (a + b).replace(/\u0002\u0001/g, '');
}

function shouldJoin(a, b, vocab) {
  const joined = a + b;
  const aWord = isWord(vocab, a);
  const bWord = isWord(vocab, b);
  if (isWord(vocab, joined) || count(vocab, joined) > 0) return !(aWord && bWord) || shouldJoinWords(a, b, vocab);
  // A first half that isn't a word is a broken word ("regi" / "ment"); so is a word followed by a
  // short ending ("cleans" / "ing"). A word followed by a long unknown ("Aurora" / "consurgens")
  // is usually two words.
  if (!aWord) return true;
  if (!bWord) return b.length <= 4;
  return false;
}

function shouldJoinWords(a, b, vocab) {
  const joined = a + b;
  // Both halves are words ("with" / "out"): join only if the book uses the joined word more
  // often than the pair.
  const pair = vocab.pairs.get(`${a.toLowerCase()} ${b.toLowerCase()}`) ?? 0;
  return isWord(vocab, joined) && count(vocab, joined) > pair && count(vocab, joined) >= 2;
}

// Splits a run-together token into known words, if it isn't a word itself.
function splitRunOn(token, vocab, maxParts = 3) {
  if (token.length < 6 || isWord(vocab, token)) return token;
  const n = token.length;
  // best[i]: the fewest pieces that spell token.slice(0, i)
  const best = Array(n + 1).fill(null);
  best[0] = [];
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(0, i - 20); j < i; j++) {
      if (!best[j]) continue;
      const piece = token.slice(j, i);
      const ok = piece.length >= 2 ? isWord(vocab, piece) : /^[aAI]$/.test(piece);
      if (ok && (!best[i] || best[j].length + 1 < best[i].length)) best[i] = [...best[j], piece];
    }
  }
  const parts = best[n];
  return parts && parts.length <= maxParts ? parts.join(' ') : token;
}

// Breaks at a lowercase-to-capital join ("TheBook", "ofLambspring"), but not inside names
// like McLean or MacDonald.
function splitCamel(token) {
  return token.replace(/([a-z])([A-Z])/g, (m, lo, up, at) => {
    const before = token.slice(0, at + 1);
    if (/^(Mc|Mac|De|Le|La|Van|Von|Di|Da)$/i.test(before) || /^O$/.test(before)) return m;
    return `${lo} ${up}`;
  });
}

export function cleanText(text, vocab) {
  let t = text;
  // Cross-reference marks: the asterisk, often read as an opening quote with a space after it.
  t = t.replace(/(^|[\s(\u0001/])(?:‘|`|'|"|'')\s+(?=[\u0001]?[A-Za-z])/g, '$1*');
  t = t.replace(/\*\s+/g, '*');
  // Citation brackets read as braces
  t = t.replace(/\{/g, '(').replace(/\}/g, ')');
  // "o f‘the" and "o f the"
  t = t.replace(/\bo f(?=[‘\s])/g, 'of').replace(/\bo f$/g, 'of');
  t = t.replace(/of‘/g, 'of ‘');
  // Spaces after punctuation that OCR glued on: "(165).The", "‘Dastin’s Dreame’:‘Old"
  t = t.replace(/([a-z)’][.;:])([A-Z‘])/g, '$1 $2').replace(/\b([A-Z]{2,5}),(?=\d)/g, '$1, ').replace(/([),])(?=[A-Za-z‘])/g, '$1 ');
  // A possessive or an italic title glued to the next word: "Trismosin’sSplendor", "Weddingthe"
  t = t.replace(/’s(?=[A-Z])/g, '’s ');
  t = t.replace(/([A-Za-z.,;:’)])\u0001/g, '$1 \u0001').replace(/\u0002([A-Za-z‘(])/g, '\u0002 $1');
  // Words run together
  t = t.replace(/[A-Za-zÀ-ɏ]+/g, (tok) =>
    splitCamel(tok).split(' ').map((p) => splitRunOn(p, vocab)).join(' '));
  // Words broken apart: "gray ne", "th enjoined"
  const toks = t.split(' ');
  for (let i = 0; i + 1 < toks.length; i++) {
    if (!/^[a-z]+$/.test(toks[i])) continue;
    const m = toks[i + 1].match(/^([a-z]+)(.*)$/);
    if (!m) continue;
    const mended = mendSplit(toks[i], m[1], vocab);
    if (mended == null || mended === `${toks[i]} ${m[1]}`) continue;
    toks.splice(i, 2, ...`${mended}${m[2]}`.split(' '));
  }
  // Figure engravings read as text near some entries: drop tokens no word would contain.
  t = toks.filter((tok) => !/[\^»«£<>|~@]|[a-z][A-Z]{2}|\d[a-z]{2}|[a-z]\d/.test(tok.replace(MARKS, ''))).join(' ');
  return t.replace(/\s+/g, ' ').replace(/\u0001\s+/g, ' \u0001').replace(/\s+\u0002/g, '\u0002 ').replace(/\s+/g, ' ').trim();
}

// Two lowercase pieces where one isn't a word: rejoin them ("gray ne" -> "grayne"), or rejoin and
// split in the right place ("th enjoined" -> "then joined"). Returns null to leave them be.
function mendSplit(a, b, vocab) {
  // The word list includes rarities ("col", "ers"), so short words only count if the book uses them.
  const common = (w) => count(vocab, w) >= 3 || (w.length >= 4 && ENGLISH.has(w.toLowerCase()));
  const joined = a + b;
  // Endings never stand alone: "crawl eth", "col ers"
  if (a.length >= 2 && /^(eth|es|ers|ed|ing|nes|ness|tion|ous)$/.test(b)) return joined;
  if (common(a) && common(b)) return null;
  if (isWord(vocab, joined) || count(vocab, joined) > 0) return joined;
  // Two unknowns, one a stub: "col ers", "bo wells". Two long unknowns are old words side by side.
  if (!common(a) && !common(b) && Math.min(a.length, b.length) <= 3 && joined.length <= 12) return joined;
  const resplit = splitRunOn(joined.toLowerCase(), vocab, 2);
  return resplit !== joined.toLowerCase() && /^[a-z]/.test(a) ? resplit : null;
}

// Headwords come through letter-spaced in places ("At al anta", "black sh irt", "b olt’s-head").
// Rejoin pieces when one of them isn't a word and the joined form is one, or appears in the book.
export function cleanHeadword(raw, vocab) {
  const variants = raw.replace(/^[^A-Za-z(]+/, '').replace(/[.,;:\s]+$/, '').split(/\s*,\s*/);
  return variants.map((v) => {
    const toks = splitCamel(v).split(/\s+/).filter(Boolean);
    const out = [];
    for (const tok of toks) {
      const prev = out.at(-1);
      if (prev) {
        const merged = prev + tok;
        const letters = (w) => w.replace(/[^A-Za-z\u00C0-\u024F]/g, '');
        const known = (w) => isWord(vocab, letters(w)) || count(vocab, letters(w)) > 0;
        const partsOk = isWord(vocab, letters(prev)) && isWord(vocab, letters(tok)) && letters(prev).length > 2 && letters(tok).length > 2;
        if (!partsOk && known(merged)) { out[out.length - 1] = merged; continue; }
      }
      out.push(tok);
    }
    // Words run together ("amorousbirdsofprey")
    return out.map((t) => splitRunOn(t, vocab, 6)).join(' ');
  }).join(', ');
}

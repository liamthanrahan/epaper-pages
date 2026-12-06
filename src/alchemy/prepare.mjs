// Turns the extracted entries into what the page shows: each entry's text as HTML with its
// cross-references marked, a period quotation, its related terms, and the order the days walk
// through the book by following those cross-references.

const START = 'prima materia';
const MIN_TEXT = 140; // shorter entries ("see albedo.") are pointers, not a day's reading

// Modern writers the dictionary quotes; their words aren't period voice.
const MODERN = /\b(Jung|Burckhardt|Dobbs|Read|Fabricius|McLean|Abraham|Eliade|Holmyard|Taylor|Westfall|Yates|Hillman|Linden|Nicholl|Klossowski|Roob|Edinger|Haeffner|Hodgson|Gilchrist|Coudert|Waite|Wilding|Yourcenar|Nabokov|Wodehouse|Durrell|Amis|Clarke|Hughes|Schuler|Bolton|Merkur|Pritchard|Gettings|Lennep|Debus|Patai|Pagel|Rattansi|Shumaker|Stewart|Webster|Mebane|Szulakowska|Hopkins|von Franz)\b/;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const norm = (s) => s.toLowerCase().replace(/[‘’'`]/g, '’').replace(/[^a-z’ \-]/g, '').replace(/\s+/g, ' ').trim();

// "alembic, limbeck" -> ["alembic", "limbeck"]; "griffin (griffon, gryphon)" -> ["griffin (griffon, gryphon)", "griffin", "griffon", "gryphon"]
function variants(headword) {
  const out = new Set();
  const inParens = [...headword.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
  const outer = headword.replace(/\([^)]*\)/g, '').split(',').map((s) => s.trim()).filter(Boolean);
  out.add(norm(headword));
  for (const v of outer) out.add(norm(v));
  for (const p of inParens) for (const v of p.split(',')) if (!/^(red|white|black|earthly|six-pointed|truncated)$/.test(v.trim())) out.add(norm(v));
  // "rose (red)" is also reached as "red rose"
  const qual = headword.match(/^(\w+) \((red|white|black)\)$/);
  if (qual) out.add(`${qual[2]} ${qual[1]}`);
  return [...out].filter(Boolean);
}

// Looks up a cross-reference: the longest run of words (up to five) at the start of `text`
// that names a headword, allowing plurals and possessives. Returns [entry index, words used].
function lookup(index, text) {
  const words = text.replace(/[\u0001\u0002]/g, '').split(/\s+/).slice(0, 5);
  for (let n = words.length; n >= 1; n--) {
    const phrase = norm(words.slice(0, n).join(' ').replace(/[.,;:)!?]+$/, ''));
    for (const form of [phrase, phrase.replace(/’s$/, ''), phrase.replace(/es$/, ''), phrase.replace(/s$/, '')]) {
      if (index.has(form)) return [index.get(form), n];
    }
  }
  return null;
}

function seeTargets(index, text) {
  const out = [];
  for (const m of text.matchAll(/\b[Ss]ee(?: also)?\s+([^.)]*)/g)) {
    for (const part of m[1].split(/,|;|\band\b/)) {
      const hit = lookup(index, part.trim());
      if (hit) out.push(hit[0]);
    }
  }
  return out;
}

// The entry's text as HTML: italics, and cross-references (the book's asterisks) wrapped so the
// page can set them apart. Returns the HTML and the entries it points to, in order.
function render(index, paragraph) {
  const refs = [];
  let html = '';
  const parts = paragraph.split(/(\*)/);
  html += esc(parts[0]);
  for (let i = 1; i < parts.length; i += 2) {
    const rest = parts[i + 1] ?? '';
    const hit = lookup(index, rest);
    if (!hit) { html += esc(rest); continue; }
    refs.push(hit[0]);
    // Wrap the matched words, keeping any punctuation after them outside.
    const m = rest.match(new RegExp(`^((?:\\S+\\s+){${hit[1] - 1}}\\S*?)([.,;:)!?’]*)(?=\\s|$)`));
    const words = m ? m[1] : rest;
    html += `<span class="xref">${esc(words)}</span>${esc(rest.slice(words.length))}`;
  }
  return {
    html: html.replace(/\u0001/g, '<i>').replace(/\u0002/g, '</i>').replace(/(?<=\S)\(/g, ' ('),
    refs,
  };
}

// OCR noise: stray letters, words broken mid-way, capitals inside words.
const SHORT_WORDS = new Set('a an as at be by do go he if in is it me my no of oh on or so to up us we ye i o’ th’ ’t'.split(' '));
function garbled(text) {
  const toks = text.split(/[\s/]+/).map((t) => t.replace(/^[‘’'"(\[]+|[’'",.;:!?)\]]+$/g, '')).filter(Boolean);
  const bad = toks.filter((t) => (/^[a-z]{1,2}$/.test(t) && !SHORT_WORDS.has(t)) || /[a-z][A-Z]/.test(t) || /\d[a-z]|[a-z]\d/i.test(t));
  return bad.length >= 2;
}

// A period quotation: a passage in quotation marks followed by its citation. Attributed to the
// name before a "wrote", "said" and so on in the sentence that introduces it.
const SAYS = 'wrote|writes|said|says|described|describes|commented|comments|referred|refers|stated|states|observed|declared|asserted|explained|explains|tells|told|claimed|claims|advised|advises|noted|notes|spoke|speaks|calls|called|asks|asked|recommends|warns|warned|instructs|informs|cites|quotes|sang|sings|lamented|exclaims|exclaimed|equates|compares|insisted|urged|promised|gave';
function pickQuote(paragraphs) {
  const found = [];
  for (const [pi, raw] of paragraphs.entries()) {
    const text = raw.replace(/[\u0001\u0002*]/g, '');
    for (const m of text.matchAll(/‘([^‘]{50,330}?)’\s?\(([^()]{1,48})\)/g)) {
      const lead = text.slice(Math.max(0, m.index - 220), m.index);
      const sentence = lead.split(/(?<=[.!?])\s+(?=[A-Z‘])/).at(-1) ?? '';
      const names = [...sentence.matchAll(new RegExp(`((?:(?:Sir|St|de|von|van|the)\\s)?(?:[A-Z][\\w’'-]+\\s){0,3}[A-Z][\\w’'-]+?)(?:’s\\s[\\w ]+?)?\\s(?:also\\s|likewise\\s|himself\\s|once\\s)?(?:${SAYS})\\b`, 'g'))];
      let by = names.at(-1)?.[1]?.replace(/^(?:In|As|And|But|Thus|When|The|This|His|Her|Like)\s/, '') ?? null;
      if (by && /^(He|She|It|They|This|The|One|Alchemists?|Here)$/.test(by)) by = null;
      const quote = m[1].replace(/\s+/g, ' ').trim();
      if (garbled(quote)) continue;
      let score = 0;
      if (by) score += 3;
      if (MODERN.test(sentence) || MODERN.test(m[2])) score -= 6;
      if (quote.length >= 70 && quote.length <= 240) score += 2;
      if (/\b(hath|doth|thou|thy|ye|our|wch|whych|yt|ys)\b|eth\b/.test(quote)) score += 1; // period voice
      score -= pi * 0.5 + found.length * 0.2; // earlier is more central to the entry
      found.push({ quote, by, cite: m[2].replace(/\s+/g, ' ').trim(), score });
    }
  }
  found.sort((a, b) => b.score - a.score);
  const best = found[0];
  return best && best.score > -3 ? { text: best.quote, by: best.by, cite: best.cite } : null;
}

export function prepare(raw) {
  const index = new Map();
  raw.forEach((e, i) => {
    for (const v of variants(e.headword)) if (!index.has(v)) index.set(v, i);
  });

  const length = (e) => e.paragraphs.join(' ').length;
  const isPointer = (e) => length(e) < MIN_TEXT;

  // Pointers ("hart see cervus fugitivus") stand for the entry they point to.
  const target = raw.map((e, i) => {
    if (!isPointer(e)) return i;
    const t = seeTargets(index, e.paragraphs.join(' ')).find((j) => !isPointer(raw[j]));
    return t ?? null;
  });
  const resolve = (i) => target[i];

  const entries = raw.map((e, i) => {
    const rendered = e.paragraphs.map((p) => render(index, p));
    const refs = [...rendered.flatMap((r) => r.refs), ...seeTargets(index, e.paragraphs.join(' '))]
      .map(resolve)
      .filter((j) => j != null && j !== i);
    const related = [...new Set(refs)];
    return {
      headword: e.headword,
      page: e.page,
      html: rendered.map((r) => r.html),
      quote: pickQuote(e.paragraphs),
      related,
      pointer: isPointer(e),
    };
  });

  return { entries, order: walk(entries) };
}

// The daily order: start at the prima materia, and each day go to the first related entry not
// yet read. At a dead end, step back along the trail to the latest entry that still has an
// unread neighbour. If the whole connected web is read, start a new thread at the unread entry
// the most others point to. Each step records which entry it was reached from.
function walk(entries) {
  const main = entries.map((e, i) => (!e.pointer ? i : null)).filter((i) => i != null);
  const seen = new Set();
  const order = [];
  const inbound = new Map(main.map((i) => [i, 0]));
  for (const i of main) for (const j of entries[i].related) if (inbound.has(j)) inbound.set(j, inbound.get(j) + 1);

  const start = entries.findIndex((e) => e.headword === START);
  const trail = [];
  let next = { at: start >= 0 ? start : main[0], from: null };
  while (next) {
    const { at, from } = next;
    seen.add(at);
    order.push({ at, from });
    trail.push(at);
    next = null;
    for (let k = trail.length - 1; k >= 0 && !next; k--) {
      const j = entries[trail[k]].related.find((r) => !entries[r].pointer && !seen.has(r));
      if (j != null) next = { at: j, from: trail[k] };
    }
    // Nothing left to follow forward: take an unread entry that points back to one already read,
    // most recently read first.
    if (!next) {
      for (let k = order.length - 1; k >= 0 && !next; k--) {
        const back = main.find((i) => !seen.has(i) && entries[i].related.includes(order[k].at));
        if (back != null) { trail.length = 0; trail.push(order[k].at); next = { at: back, from: order[k].at }; }
      }
    }
    if (!next) {
      const fresh = main.filter((i) => !seen.has(i)).sort((a, b) => inbound.get(b) - inbound.get(a))[0];
      if (fresh != null) { trail.length = 0; next = { at: fresh, from: null }; }
    }
  }
  return order;
}

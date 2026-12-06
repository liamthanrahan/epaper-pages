// Draws today's entry. Runs each time the page loads (for the device, at every Seeedash refresh):
// works out today's date in the page's time zone, unlocks sealed.json with the key in the URL
// (#key=... or ?key=...), and fills in the day's entry, shrinking or trimming text to fit.
//
// For previews: ?date=YYYY-MM-DD shows that day, ?day=N shows the Nth entry of the walk.
(function () {
  const root = document.documentElement;
  const timeZone = root.dataset.tz;
  const firstDay = root.dataset.firstDay;
  const params = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const $ = (id) => document.getElementById(id);
  // ?guide outlines the space kept for the battery widget, to line it up in Seeedash.
  if (params.has('guide')) root.classList.add('guide');

  // Today's date where the reader is, as YYYY-MM-DD, whatever zone the renderer runs in.
  function today() {
    if (/^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '')) return params.get('date');
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  const dayNumber = (ymd) => Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${firstDay}T00:00:00Z`)) / 86400000);

  async function unlock() {
    const key = hash.get('key') ?? params.get('key');
    if (!key) throw Object.assign(new Error('This page is locked. Add the key to its address: …/alchemy/#key=…'), { title: 'Sealed' });
    const res = await fetch('sealed.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`sealed.json: ${res.status}`);
    const sealed = await res.json();
    const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    let plain;
    try {
      const cryptoKey = await crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, ['decrypt']);
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(sealed.iv) }, cryptoKey, bytes(sealed.data));
    } catch {
      throw Object.assign(new Error('The key in this page’s address doesn’t open it. Check it against ALCHEMY_KEY in .env.'), { title: 'Wrong key' });
    }
    const text = await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(text);
  }

  function render({ days }) {
    const ymd = today();
    const n = params.has('day') ? Number(params.get('day')) - 1 : dayNumber(ymd);
    const index = ((n % days.length) + days.length) % days.length;
    const d = days[index];
    const next = days[(index + 1) % days.length];

    const date = new Date(`${ymd}T12:00:00Z`);
    $('date').textContent = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
    $('day-no').textContent = `Entry ${index + 1} of ${days.length}`;
    $('headword-text').textContent = d.h;
    $('trail').innerHTML = d.f ? `Followed from <b>${escapeHtml(d.f)}</b>` : 'A new thread';
    $('page-ref').textContent = `p. ${d.p}`;
    $('tomorrow').textContent = next.h;

    const ul = $('related');
    // Non-breaking spaces keep each name on one line; lines break between names.
    ul.replaceChildren(...d.r.map((h) => Object.assign(document.createElement('li'), { textContent: h.replace(/ /g, ' ') })));
    // Keep to whole names: drop the ones past the box's last line.
    while (ul.children.length > 1 && ul.scrollHeight > ul.clientHeight + 1) ul.lastChild.remove();
    $('quote-text').textContent = d.q ? d.q.t : '';
    $('quote-by').textContent = d.q ? [d.q.b, d.q.c].filter(Boolean).join(', ') : '';
    // No quotation for this entry: give its space to the cross-references.
    root.classList.toggle('no-quote', !d.q);

    root.classList.add('rendered');
    fitText($('headword'), 44, 24);
    fitBody($('body'), d.t, d.p);
    fitQuote($('quote'), $('quote-text'));
  }

  function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  const overflows = (el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;

  function fitText(el, max, min) {
    for (let size = max; size >= min; size -= 1) {
      el.style.fontSize = `${size}px`;
      if (!overflows(el)) return size;
    }
    return min;
  }

  // The entry in full at the largest size that fits; if it doesn't fit even small, as many whole
  // sentences as fit at a readable size, then "…" and where to read on.
  function fitBody(el, paragraphs, page) {
    const full = paragraphs.map((p) => `<p>${p}</p>`).join('');
    el.innerHTML = full;
    for (let size = 20; size >= 15; size -= 0.5) {
      el.style.fontSize = `${size}px`;
      if (!overflows(el)) return;
    }
    el.style.fontSize = '16.5px';
    el.innerHTML = full;
    const ends = sentenceEnds(el.textContent);
    const more = `<span class="more"> … <i>(read on, p. ${page})</i></span>`;
    let lo = 0;
    let hi = ends.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      cutAt(el, full, ends[mid], more);
      if (overflows(el)) hi = mid - 1;
      else { best = mid; lo = mid + 1; }
    }
    if (best >= 0) { cutAt(el, full, ends[best], more); return; }
    // Not even one sentence fits: cut at a word.
    const words = [...el.textContent.matchAll(/\s/g)].map((m) => m.index);
    for (let i = words.length - 1; i > 0; i -= 3) {
      cutAt(el, full, words[i], more);
      if (!overflows(el)) return;
    }
  }

  // Where sentences end in plain text, skipping abbreviations like "fig." and "i.e."
  function sentenceEnds(text) {
    const ends = [];
    const re = /[.!?][’”)]?(?=\s+[A-Z‘(“*])/g;
    let m;
    while ((m = re.exec(text))) {
      const before = text.slice(Math.max(0, m.index - 6), m.index + 1);
      if (/\b(fig|figs|bk|i\.e|e\.g|cf|St|Dr|Mr|ch|vol|no|p|pp|ll|ed|trans|viz|embl|MS|ms|f)\.$/.test(before)) continue;
      ends.push(m.index + m[0].length);
    }
    return ends;
  }

  // Fill el with the first `chars` characters of html's text, keeping its markup, then `tail`.
  function cutAt(el, html, chars, tail) {
    el.innerHTML = html;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let seen = 0;
    let node;
    const drop = [];
    while ((node = walker.nextNode())) {
      if (seen >= chars) { drop.push(node); continue; }
      if (seen + node.data.length > chars) node.data = node.data.slice(0, chars - seen).replace(/[\s,;:]+$/, '');
      seen += node.data.length;
    }
    for (const n of drop) n.remove();
    // Remove paragraphs left empty, then add the tail to the last one.
    for (const p of [...el.querySelectorAll('p')]) if (!p.textContent.trim()) p.remove();
    el.querySelector('p:last-child')?.insertAdjacentHTML('beforeend', tail);
  }

  function fitQuote(box, textEl) {
    const full = textEl.textContent;
    for (let size = 18; size >= 12; size -= 0.5) {
      box.style.fontSize = `${size}px`;
      if (!overflows(box)) return;
    }
    const words = full.split(' ');
    for (let n = words.length - 1; n > 5; n--) {
      textEl.textContent = `${words.slice(0, n).join(' ').replace(/[\s,;:/]+$/, '')} …`;
      if (!overflows(box)) return;
    }
  }

  function showNotice(err) {
    $('notice-title').textContent = err.title ?? 'The furnace has gone out';
    $('notice-sub').textContent = err.title ? err.message : `Today’s entry couldn’t be prepared. It will try again at the next refresh. (${err.message})`;
    const ymd = today();
    $('date').textContent = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${ymd}T12:00:00Z`));
    root.dataset.ready = 'error';
  }

  async function main() {
    try {
      const data = await unlock();
      await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})));
      render(data);
      root.dataset.ready = 'true';
    } catch (err) {
      console.error(err);
      await document.fonts.ready;
      showNotice(err);
    }
  }

  main();
})();

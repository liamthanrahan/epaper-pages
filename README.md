# ePaper pages

Pages for an 800 × 480, 4-grey ePaper display (the Seeed reTerminal E1001), each drawn fresh every time the display refreshes. Built the same way as the Cenzo Daily: a static GitHub Pages site that Seeedash's HTML widget loads.

Each page has its own folder:

```
pages/<name>/     the page: index.html, style.css, page.js
data/<name>/      what it shows
src/<name>/       tools that make that data
config.json       time zone, and each page's settings
```

and is published at `https://<user>.github.io/<repo>/<name>/`. There's nothing at the top level, and `robots.txt` keeps search engines out.

## Lexicon Alchymicum (`alchemy/`)

One entry a day from Lyndy Abraham's *A Dictionary of Alchemical Imagery* (Cambridge, 1998), as background for writing about an alchemist. Each day shows:

- the headword and the entry in the book's own words. Long entries are cut at a sentence, with "… (read on, p. 135)" pointing to the page.
- **Followed from**: the entry that led here. Each day follows a cross-reference from the one before, starting at *prima materia*: nigredo, then crow, then putrefaction, and so on. At a dead end it steps back along the trail to the last entry with an unread cross-reference. The walk covers all 343 full entries, then starts again. The 278 entries that are only pointers ("hart: see cervus fugitivus") aren't days of their own; their cross-references go to the entries they point to.
- **From the Adepts**: a quotation from the entry, preferring period writers (Ripley, Sendivogius, Philalethes…) over modern scholars, with who said it and the book's citation.
- **Cross-references**: the entries this one points to, in small capitals, as they are in the text.
- **Tomorrow**: the next entry on the trail.

`firstDay` in `config.json` is the day *prima materia* appears; each day after moves one step along the trail, in Sydney time.

### Why the data is sealed

The dictionary is still in copyright, and GitHub Pages is public. So the book's text never goes into the repo as text:

1. `npm run extract` reads your PDF and writes the entries to `private/alchemy/entries.json`. `private/` is in `.gitignore`.
2. `npm run seal` gzips and encrypts them (AES-256-GCM) into `data/alchemy/sealed.json`, which is what gets committed and published. The key is in `.env` as `ALCHEMY_KEY` (also ignored by git). The first run makes the key.
3. The page decrypts the data in the browser, using the key from its own address: `…/alchemy/#key=<ALCHEMY_KEY>`.

Without the key, the published site holds nothing readable. **Keep `.env` safe**: if you lose the key you can seal again with a new one (`npm run seal` makes a new key if `.env` has none), but then the device needs the new URL.

The key goes after `#`, which browsers never send to the server, so it doesn't appear in GitHub's logs. If Seeedash ever drops the `#` part, `?key=` works too.

### Fixing the text

The PDF is a scan with an OCR text layer. The extractor repairs most of what the OCR got wrong (words broken across lines, words run together, the book's cross-reference asterisks), but some slips remain, mostly in old-spelling quotations. To fix one:

- **a headword**: add it to `rename` in `data/alchemy/fixes.json` (keyed by the headword as extracted).
- **a word or phrase in the text**: add `["wrong", "right"]` to `textFixes` in the same file.
- **a caption read as an entry**: add it to `drop`.

Then run `npm run extract -- "<path to PDF>"` and `npm run seal`, check with `npm run preview`, and commit `data/alchemy/`.

## Run it locally

You need Node 20+, and Chrome (or Edge) for previews. If neither is found, set `CHROME_PATH`.

```sh
npm install
npm run extract -- "C:/path/to/LyndyDictionaryAlchemicalImagery.pdf"
npm run seal
npm run preview -- --days=1-10      # entries 1–10 of the walk -> previews/*.png (4 greys)
npm run preview -- --date=2027-01-01
npm run check                       # confirms the published site has no readable book text
npm run serve                       # http://localhost:8800/alchemy/#key=<ALCHEMY_KEY>
```

The page also takes `?day=N` and `?date=YYYY-MM-DD` for checking a particular day. `previews/` is in `.gitignore` too, since the images show the text.

## Setting up the repo

1. Push to GitHub. A private repo is fine; the published site is public either way, which is why the data is sealed.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Run the **Publish the pages** workflow once from the **Actions** tab. Later pushes to `main` publish automatically.

## The device

In Seeedash, add an **HTML** widget, set its URL to `https://<user>.github.io/<repo>/alchemy/#key=<ALCHEMY_KEY>`, choose **4-Level Grayscale**, and apply it to the device. The top-right corner of the page is left empty for Seeedash's **battery** widget: place it at about x 746, y 18, and size it to fit a 36 × 18 px space. If your widget is a different size, change `--battery-w` and `--battery-h` at the top of `pages/alchemy/style.css`; the date moves over to make room. `npm run preview` outlines the space (as does opening the page with `?guide`), and prints where it is.

One refresh a day is enough for this page (the entry changes at midnight), though refreshing more often does no harm.

## Adding a page

Make `pages/<name>/` with an `index.html`, `style.css` and `page.js` (copy `alchemy/` as a start), and add `"<name>": { ... }` under `pages` in `config.json`. Anything in it can be used in the HTML as `{{key}}`, along with `{{timezone}}`. The build copies the page, its fonts and `data/<name>/sealed.json` if there is one.

## Credits

Fonts: UnifrakturMaguntia, Old Standard TT and Libre Caslon Text, all under the SIL Open Font License, via Fontsource. The dictionary text is © Lyndy Abraham 1998 and is used here only on the owner's own device.

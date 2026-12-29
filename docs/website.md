# The website

The pages around the player: Astro and TypeScript in `web/src/`, built to static files. [design.md](design.md) says how they look, [browser-host.md](browser-host.md) how a game is played and kept, [library.md](library.md) how the list of games is made.

The three large parts have a page of their own: [landing-page.md](landing-page.md), [library-page.md](library-page.md), [game-view.md](game-view.md).

| Folder of `web/src/` | What |
| --- | --- |
| `pages/`, `layouts/`, `components/` | the landing page (`index.astro`), the player (`play.astro`), a page for each game (`play/[game].astro`), and their parts |
| `docs/` | the docs for developers, [below](#the-docs) |
| `landing/` | scripts of the landing page |
| `player/` | scripts of the library and of the game view |
| `styles/` | shared colours, typefaces and corners (`tokens.css`), keys, the comparison |
| `build/`, `integrations/` | what runs while the site is built |
| `service-worker/` | playing without a connection |
| `emulator/`, `shared/` | the browser host and what everybody uses |

## Where games come from and what is refused

The site holds no games. There are three places a game can come from:

- **The list that comes with the site**, `web/catalog/archive.json`: 13,745 games in the Internet Archive.
- **Files the visitor adds** from their own disk, in the library or by dropping them on the landing page. They stay in that browser, and what is in them is the visitor's own business.
- **A folder on the visitor's disk**, read in place where the browser can do that.

Nobody can make the site load a JAR from an address, neither by typing one nor with a link, so it cannot be used to pass on harmful files. This holds in four places, each without the others:

1. A link names a game of the list, `play/bounce-tales/`, and nothing else. Any other link opens the library.
2. `web/src/emulator/games/allowed-hosts.ts` names the servers a game may be asked for. There is one, archive.org. Redirects count.
3. Each game of the list has a fingerprint, `sum`, the first half of the JAR's SHA-256. Whatever comes back is opened only if it is that very file, and so is a copy kept from an earlier visit. A file somebody swaps at the Archive is refused.
4. The browser holds the pages to a content security policy (`web/astro.config.ts`): scripts only from the site, connections only to the site and the allowed hosts, no forms, no frames.

A game itself runs in a worker, inside WebAssembly. In the browser it has no network at all and sees only the files that games here keep for themselves; an address it wants opened is shown as text. The camera needs the visitor's permission, and its pictures stay in the browser.

## Errors

Everything on the way to a game can fail, and the visitor has to be told what did.

- An error gets its kind where it happens (`AppError` in `web/src/shared/errors.ts`) and its words in `web/src/player/error-messages.ts`. One without a kind says only that the game did not start.
- A new kind needs `tests/unit/errors.test.ts` and `tests/browser/parts/errors.ts` too.
- A worker may be stuck for good, so nothing waits for one without an end.
- After each `await` the visitor may have left the game or opened another. Keep what came in a local variable, ask [`currentVisit()`](game-view.md#shared-state), and only then store it.

## The list in the browser

The page does not load the list whole. `web/src/build/catalog-files.ts` cuts it into pages of 100 games when the site is built, and the library fetches those that scroll into view. The names are one more file, fetched when the visitor first searches.

- `names.json`: `by` has the number of each game's maker in `makers` (the maker `''` is unknown), `also` the titles in other languages by position. The index (`CatalogIndex` in `web/src/emulator/games/catalog.ts`): `first` has the address of the first game of each page, `popular` the positions of the well-known games, -1 for one that is not in the list.
- A page of the list is found from an address by comparing sort keys with `first`. Build and player must both use `slugSortKey`, or games are looked for on the wrong page.
- The list stands in a folder named after its content. A 404 for one of its pages means that the site was updated while this tab was open (`isOutdatedCatalog`), not that something is broken.
- `archive.json` is read through `import.meta.glob<unknown>`. With a normal import TypeScript infers a type for all four megabytes.
- `web/catalog/hidden.json` is written by the build and is not in the repository. It lists packs that changed at the Archive; their games are left out of the build.

A game in several languages is one entry and one address (`web/src/emulator/games/game-languages.ts`):

- A visitor whose browser is in another language gets the edition of that language if there is one, with its title. The search finds both titles. Each file has saves of its own.
- Where there is more than one language to choose from, Settings, Game has them. The choice is kept in `localStorage` under `jasm.languages`, by address. It is read again before writing because another tab may have added some.
- `languageChoices` gives one entry for a file that asks for the language itself: nobody can answer that for the visitor.
- `attrs`, `still`, `speaks`, `asks` and `turn` belong to one file, not to the game. `editionFor` must not carry them from the English file to another language. Title, maker and `adult` belong to the game.

## Pages

- Each game has a page, `play/bounce-tales/`. It is the player, which opens the game at once; what is its own is the title, the description and the picture that search engines and chats show (`web/src/build/game-page.ts`). A page is 10 KB, and all of them share their styles, their scripts and the start of the list.
- Astro writes the styles into the landing page and the library page. For the thousands of game pages they are one file, `look/HASH.css` (`web/src/build/player-styles.ts`), and the start of the list is a file as well.
- Games without a known maker or picture, and those for adults, ask search engines not to list them (`isForSearchEngines`).
- The title of a game page stays the same while the game plays, so a visitor sees the name they found in the search.
- `404.astro` is shown at any address, so every link in it begins with the base address. An address of a game that left the list leads to the library.
- `Page.astro`: `hidden` is for a page nobody should link to, `noindex` only asks search engines not to list it. Everything that needs a whole address is left out when `SITE_URL` is not set.
- `web/src/player/early-layout.js` is the one script written into a page as text; the policy admits it by its hash. `Player.astro` takes out its type comments and indentation before the hash is made. A `//` after code on the same line would stay in every page.
- `/design/` shows every colour, key and icon. It exists only under `npm --prefix web run dev` (`web/src/integrations/site-extras.ts`).

## The docs

`/docs/` explains the package `jasm-player` to developers. A page is a Markdown file in `web/src/docs/pages/` with a title and a description; `contents.ts` has the order at the side, and the build stops when a file is not in it. `pages/docs/[...page].astro` puts the frame around it.

- A page is of one kind: how to start, how to use one framework, how to do one thing, or a list of what there is. A guide shows the common way and links to the list; a list has every name as a heading, so that each has an address. Troubleshooting begins with what somebody sees, not with the cause.
- The first sentence says what the reader gets. Code comes before the explanation, can be copied and works as it is.
- `<div class="tabs">` around code blocks with `tab="React"` behind the language makes tabs (`web/src/build/docs-markdown.ts`, `code-boxes.ts`). Without a script all are shown. The framework and the package manager somebody chose are kept.
- `<div class="live" data-live="plain">` is a player that runs (`live-player.ts`). It imports the source of `sdk/`, with the site's own worker and emulator. The Vite plugin `createBuiltParts` gives it the styles, which are empty in the source.
- That import splits files the game player uses into more pieces, and more pieces pack worse. `FILES_SENT_TOGETHER` in `astro.config.ts` puts the small ones together again. Each group has only what the landing page loads at the same time anyway.
- The search (`search.ts`) has one entry for each heading, from `docs/search.json`, fetched when it is opened. Each page is also there as Markdown, `docs/saving.md`, and `llms.txt` lists them.
- Links between pages are relative, `../saving/#on-your-server`, so they work in any folder. `pages` in `tools/verify.ts` follows them all, with their headings. `tests/unit/docs.test.ts` compares the lists with `sdk/src/types.ts`, the styles and the exports.
- Starlight was looked at and left out: its theme script and styles need a wider policy, and nearly every part would have had to be replaced for our look.

## Pictures for shared links

They are 1200 × 630, one for each game, with its name and the moment `still` stands for, or for adult games and those without such a moment the cover the library paints. `tools/library/pictures.py` makes them in `web/pictures`, which is not in the repository; [Releases](development.md#releases-of-share-pictures) says how they get into the site. A site built without them shows its own picture instead.

- The name (`web/src/build/share-picture-name.ts`) is a hash of everything drawn in the picture, because chats keep a picture by its address for ever. Raise `DESIGN_VERSION` when `tools/library/share-picture.html` or `tools/library/share-picture-canvas.ts` changes the look, or the painting of the covers does.
- The moment of an adult game is left out of the name, since its picture shows the painted cover.

## Playing without a connection

The player can be installed as an app. `web/src/service-worker/service-worker.js` keeps the library's page and all it uses, the emulator too, 2 MB in all, so games that were downloaded play without a connection.

- The translator is in a file of its own (`SHARED_BY_WORKERS` in `web/astro.config.ts`), because three workers need it and each would carry a copy of 12 KB packed.
- `web/src/integrations/service-worker.ts` puts the version and the list of files in place of `'__VERSION__'` and `['__FILES__']` and writes `sw.js`. `tools/verify/built-site-checks.ts` looks for the same two marks there.
- The files to keep are found by following names from `play/index.html`: a file is needed when a needed file names it. The pictures of the landing page stay out that way.
- `_astro/` and `catalog/` have a hash in their path and never change, so the copy is used first. Everything else comes from the network first and from the copy after 3 seconds, so an old copy never hides a new version.
- Files without a hash are installed with `cache: 'reload'`. An older copy from the browser's own cache would not fit the new files.
- The library's page stands in for the page of any game, because the player goes by the address.
- All paths are relative and only caches beginning with `jasm-` are deleted: the site may stand in a folder, and its origin may hold other sites.

## Scripts that come later

A deploy takes the files of the version before away, and a page may be open since then. `web/src/shared/late-scripts.ts` is for scripts fetched later than the page.

- `loadPatiently` tries again after half a second, 2 and 5 seconds.
- `reloadIfOutdated` loads the landing page again when the site now has another first script than this page. Not during a game, and at most once a minute, so that a broken site does not make it go round.
- The docs do not load themselves again, because a player of theirs may be running. The player's own page has its files from the [service worker](#playing-without-a-connection) and shows a button when one is missing.

## Policy and headers

- `web/astro.config.ts` holds the policy for scripts, styles and connections. It forbids `style` attributes; lengths of bars and similar are set by scripts.
- What a page cannot say about itself is in `web/public/_headers`: who may frame the site, and what its workers may do. A worker takes its policy from its own answer, hence the block for `/_astro/*`. Cloudflare and Netlify read the file as it is; elsewhere give the host the same headers.
- `assetsInlineLimit` is 0, because Vite would turn small modules and models into `data:` addresses, which the policy forbids.

## Styles

`web/src/styles/tokens.css` has every shared value.

- `--ringed` draws the focus ring in the shape of the key. It works only with `outline: 5px solid` and `outline-offset: 1px`; at 0 the ring would show between two pixels of the edge.
- A section may set its own `--ground`, between #121212 and #262626.

## Publishing

The site is static: upload `web/dist/` to any host with HTTPS, which the File System API and offline use need. JavaScript, WebAssembly, JSON and SVG have to be sent compressed, with gzip or Brotli.

Build it with its address, `SITE_URL=https://example.org npm --prefix web run build`, so that it gets canonical links, a sitemap and the picture for shared links. The address may have a folder (`https://example.org/jasm`); the build then works there and only there. To try one here, `node tools/website/serve.ts 8080 jasm` serves a site built with `SITE_URL=http://localhost:8080/jasm`.

### On Cloudflare

Two Workers that are only files: `jasm` for jasm.devfunsho.me ([web/wrangler.jsonc](../web/wrangler.jsonc)) and `jasm-player` for jasmplayer.devfunsho.me ([sdk/wrangler.jsonc](../sdk/wrangler.jsonc)). Cloudflare takes a push to `main` and builds both itself; requests for files are free. Each is set up once in the dashboard, under Settings, Builds, Connect:

| | `jasm` | `jasm-player` |
| --- | --- | --- |
| Build command | `node tools/website/build-for-cloudflare.ts website` | `node tools/website/build-for-cloudflare.ts player` |
| Deploy command | `npx wrangler@4.177.0 deploy --config web/wrangler.jsonc` | `npx wrangler@4.177.0 deploy --config sdk/wrangler.jsonc` |
| Production branch | `main` | `main` |
| Preview builds | off | off |
| Path | `/` | `/` |
| Variables | none | none |

- The address of each is the `routes` of its file. Cloudflare makes the DNS entry and the certificate at the deploy. Without `routes` the files are deployed but nobody can reach them.
- Both run one small script, [missing-file.ts](../tools/website/missing-file.ts), and only for a file that is not there; those requests count against the 100,000 a day of the free plan. For some seconds after a deploy a page can be new at one of Cloudflare's places while its scripts are not there yet. The rule of `_headers` for `_astro/` holds for that answer too, and Chrome would keep "not found" for a year, also when the page is loaded again. The script says `no-store` instead.
- With preview builds on, every push to another branch would cost minutes too.
- Give them an API token of their own, which that form can make, so that nothing done to another project's token stops these builds.
- The script stops, and the old version stays, when the emulator is not the released one, the site is larger than agreed, or a page is broken. It does not play: GitHub does that for every pull request.
- Both build the emulator from its source with [tools of fixed versions](development.md#building), in about a minute and a half, and stop when it is not the released one byte for byte. So the repository may be private.
- A deployment may have 20,000 files on the free plan. The site has 14,000, and 14,000 more with its share pictures. So these are in the R2 bucket `jasm-assets`, at jasm-assets.devfunsho.me/share-pictures/.
- [archive.yml](../.github/workflows/archive.yml), started by hand, [compares the packs](library.md#when-the-archive-changes) with the Archive and writes an issue. It changes nothing on the site: every build makes the same comparison and leaves out the games of changed packs. To hide them at once, build again in the dashboard of `jasm`. The hash of `hidden.json` in the first line of its issue (`<!-- HASH -->`) tells it whether anything changed since the last run.
- A redirect rule of the zone, "JASM: http to https", sends both addresses from `http://` to `https://`. It exists only in the dashboard, under Rules.

### The bucket of share pictures

```sh
node tools/emulator/release-files.ts pictures
CLOUDFLARE_ACCOUNT_ID=... node tools/website/upload-share-pictures.ts jasm-assets
```

- Only pictures that are not there yet are uploaded, a thousand in five minutes, since Cloudflare takes no more. All of them take over an hour.
- `names.txt` next to them says which are there. It is written after the pictures. The build reads it, so no page names a picture that is missing.
- A picture is never changed, only added or deleted, so browsers and Cloudflare may keep it for ever. After pictures were deleted, take their names out of `names.txt` and clear Cloudflare's cache for them.
- The bucket is reached at jasm-assets.devfunsho.me only. `r2.dev` is slowed down and stays off.

// What lies over the shelf while it is needed: the search, which is also the index of letters and
// makers, the place to add games, and the settings. All three are the same quiet sheet.
import { painted } from './covers.ts';
import { dissolve } from '../../shared/dither.ts';
import { errorName, errorKind, errorMessage } from '../../shared/errors.ts';
import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import * as E from '../emulator.ts';
import { $, $$, findElement, getElementOf } from '../../shared/dom.ts';
import { h, formatSize } from '../../shared/elements.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { install } from '../install.ts';
import { ask, tell } from '../interface/dialog.ts';
import { fit } from './screen-size-step.ts';
import { focus, steered, reach } from '../interface/focus-navigation.ts';
import { Typer } from '../interface/letter-picker.ts';
import { fault } from '../error-messages.ts';
import type { Found, Maker } from './search.ts';
import type { Way } from '../interface/focus-navigation.ts';
import type { At, Filter } from './library.ts';

/** A place games come from, with those it has. */
export interface Placed extends E.Answered {
  place: E.Source;
}
/** What the sheets need of the shelf. */
interface Library {
  all(g: { position: number }): Promise<void>;
  made(maker: string): Promise<void>;
  toGame(nth: number): void;
  shelf(want: Filter | null, onto?: At): void;
  gather(): Promise<void>;
  current(): At;
  readonly prefs: { live: boolean };
  keepPrefs(): void;
  readonly own: E.Game[];
  readonly placed: Placed[];
}
interface Given {
  library: Library;
  said(t: string): void;
  enter(): void;
  leave(): Promise<void>;
  playing(): boolean;
  rest(on: boolean): void;
}
interface Find {
  readonly el: HTMLDialogElement;
  readonly q: HTMLInputElement;
  readonly hits: HTMLElement;
  /** The hit that is marked. */
  at: number;
  found: (Maker | Found['games'][number])[];
  /** The search that runs, or ran last, and what tells it from those before. */
  done?: Promise<void>;
  turn?: object;
  /** Where the pointer was. */
  point?: string;
  open(q: string, pad?: boolean): void;
  keys(): void;
  pad(input: string, dir: Way | undefined, again?: boolean): void;
  run(): Promise<void>;
  seek(): Promise<void>;
  moved(e: PointerEvent): boolean;
  say(t: string): void;
  mark(k: number, still?: boolean): void;
  choose(k: number): void;
}
type Kind = 'add' | 'menu';
export interface Panels {
  find: Find;
  drawer(kind: Kind): void;
  dlg: HTMLDialogElement;
  open(files: File[] | Promise<File[]>): Promise<void>;
}
/** One of several to choose. */
type Picker = <V extends string | number | boolean>(
  name: string,
  value: V,
  opts: readonly (readonly [V, string])[],
  set: (v: V) => void,
) => HTMLElement;
/** Files the visitor said yes to, as games, with the screens of those that are new. */
interface Trusted {
  games: E.Brought[];
  sizes: Map<E.Brought, string>;
}

/** Whether the games are all here, in an array. */
export const isAll = (games: E.Answered['games']): games is E.Game[] => Array.isArray(games);
const CLOSED = 'This browser gives no access to its storage.';
/** Why nothing could be written. */
const unkept = (e: unknown, more = '') =>
  errorName(e) === 'QuotaExceededError'
    ? 'This browser has no room left. Remove downloaded games in Settings, then try again.'
    : `${CLOSED} ${more}`.trim();

const makerOf = (g: { maker?: string }) => g.maker || 'Unknown maker';
const count = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'game' : 'games'}`;

export function panels({ library: L, said, enter, leave, playing, rest }: Given): Panels {
  const open = (el: HTMLDialogElement) => {
    if (!el.open) {
      el.showModal();
      dissolve(el, true, reducedMotion.matches ? 0 : 300);
    }
  };
  const dlg = getElementOf(HTMLDialogElement, '#drawer');
  for (const el of [getElementOf(HTMLDialogElement, '#find'), dlg])
    el.addEventListener('click', (e) => {
      if (e.target === el) el.close();
    });

  // ---------------------------------------------------------------- search
  let typer: Typer | null = null;
  const find: Find = {
    el: getElementOf(HTMLDialogElement, '#find'),
    q: getElementOf(HTMLInputElement, '#q'),
    hits: $('#hits'),
    at: 0,
    found: [],
    /** With a controller there are letters to choose from, in place of a keyboard. */
    open(q, pad) {
      if (pad)
        typer ??= new Typer($('#typer'), (k) => {
          this.q.value = k === '\b' ? this.q.value.slice(0, -1) : this.q.value + k;
          void this.run();
        });
      $('#typer').hidden = !pad;
      this.el.classList.toggle('typed', !!pad);
      open(this.el);
      this.q.value = q;
      void this.run();
      if (pad) this.keys();
      else this.q.focus();
    },
    keys() {
      this.el.classList.add('typing');
      typer?.focus();
    },
    pad(input, dir, again) {
      if (!typer || $('#typer').hidden) {
        this.open(this.q.value, true);
        return;
      }
      const typing = this.el.classList.contains('typing');
      if (typing && dir) {
        if (!typer.pad(input, dir) && dir === 'down' && this.found.length) {
          this.el.classList.remove('typing');
          this.hits.focus({ preventScroll: true });
          this.mark(0);
        }
      } else if (dir === 'up' && !this.at) {
        this.el.scrollTop = 0;
        this.keys();
      } else if (dir === 'up' || dir === 'down') this.mark(this.at + (dir === 'up' ? -1 : 1));
      if (dir) return;
      if (typing || input === 'b2' || input === 'b3') {
        if (typer.pad(input, null, again) && !typing) this.keys();
      } else if (!again && input === 'b0') this.choose(this.at);
      else if (input === 'b4' || input === 'b5') this.mark(this.at + (input === 'b4' ? -8 : 8));
      if (input === 'b1' && !again) this.el.close();
    },
    /** Shows what is found. The names may still be on their way; what was typed last is what counts. */
    run() {
      return (this.done = this.seek());
    },
    async seek() {
      const typed = this.q.value.trim();
      const turn = (this.turn = {});
      let got: Found;
      $('#index').hidden = !!typed;
      const late = setTimeout(() => {
        if (this.turn === turn) {
          this.say('Loading the names of all games…');
          this.hits.replaceChildren();
        }
      }, 400);
      try {
        got = await (await import('./search.ts')).search(typed, L.own);
      } catch (e) {
        if (this.turn === turn) {
          this.found = [];
          this.hits.replaceChildren();
          this.say(
            E.isOld(e)
              ? 'There is a newer list of games. Reload the page to search it.'
              : 'The names of the games could not be loaded. Check your connection, then type again.',
          );
        }
        return;
      } finally {
        clearTimeout(late);
      }
      if (this.turn !== turn) return;
      const { makers: by, games, near } = got;
      this.found = [...by, ...games];
      this.at = 0;
      this.say(
        near
          ? `No game is called “${typed}”. ${games.length ? 'These names are close to it.' : 'Try a part of the name, or its maker.'}`
          : '',
      );
      this.hits.replaceChildren(
        ...this.found.map((f, k) =>
          h(
            'li',
            {
              id: 'hit' + k,
              role: 'option',
              'aria-selected': String(k === 0),
              onclick: () => this.choose(k),
              onpointermove: (e) => {
                if (this.moved(e) && this.at !== k) this.mark(k, true);
              },
            },
            'n' in f
              ? [h('b', null, f.maker), h('small', null, count(f.n))]
              : [
                  h('span.thumb', { dataset: { k } }),
                  h(
                    'span.what',
                    null,
                    h('b', null, f.title),
                    h('small', null, makerOf(f), f.adult && h('span.adult', null, '18+')),
                  ),
                ],
          ),
        ),
      );
      this.hits.classList.toggle('makers', !typed);
      this.hits.setAttribute('aria-label', !typed ? 'Makers' : near ? 'Close names' : `${this.found.length} found`);
      this.q.setAttribute('aria-activedescendant', this.found.length ? 'hit0' : '');
      this.el.scrollTop = 0;
      for (const el of $$('.thumb', this.hits)) seer.observe(el);
    },
    /** Whether the pointer itself moved. A browser also tells of one that rests while the list goes by under it. */
    moved({ screenX, screenY }) {
      const at = `${screenX} ${screenY}`;
      const was = this.point;
      this.point = at;
      return !!was && was !== at;
    },
    say(t) {
      $('#none').hidden = !t;
      $('#none').textContent = t;
    },
    mark(k, still) {
      findElement('#hit' + this.at)?.setAttribute('aria-selected', 'false');
      this.at = Math.max(0, Math.min(this.found.length - 1, k));
      const el = findElement('#hit' + this.at);
      el?.setAttribute('aria-selected', 'true');
      if (still) {
        /* it is under the pointer */
      } else {
        if (!this.at) this.el.scrollTop = 0;
        el?.scrollIntoView({ block: 'nearest' });
      }
      this.q.setAttribute('aria-activedescendant', el?.id ?? '');
    },
    choose(k) {
      const f = this.found[k];
      if (!f) return;
      this.el.close();
      if ('n' in f) {
        void L.made(f.maker);
        return;
      }
      if (f.position !== undefined) L.toGame(f.position);
      else if ('id' in f) L.shelf(null, { id: f.id, section: 'Added' });
      focus($('#go'), { preventScroll: true });
    },
  };
  const seer = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting || target.firstChild || !(target instanceof HTMLElement)) continue;
      seer.unobserve(target);
      let g = find.found[Number(target.dataset.k)];
      if (!g || 'n' in g || !g.title) continue;
      if (g.position !== undefined) {
        const is = E.list.at(g.position);
        if (!is.pending) g = is;
      } // its picture, if its page is here anyway
      const face = h('canvas');
      const sz = parseSize(('screen' in g && g.screen) || '') ?? [240, 320];
      const k = 60 / Math.max(...sz);
      painted(g, face, Math.round(sz[0] * k), Math.round(sz[1] * k));
      target.append(face);
      if ('id' in g && !g.adult)
        void E.known(g).then((b) => {
          if (b) {
            const im = h('img', { alt: '', src: URL.createObjectURL(b) });
            im.onload = () => {
              face.replaceWith(im);
              URL.revokeObjectURL(im.src);
            };
          }
        });
    }
  });
  find.q.addEventListener('input', () => void find.run());
  find.q.addEventListener('keydown', (e) => {
    const to = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (to) {
      e.preventDefault();
      find.mark(find.at + to);
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      void find.done?.then(() => find.choose(find.at));
    }
    // A search box clears itself on Escape; here Escape closes the search at once.
    if (e.key === 'Escape') {
      e.preventDefault();
      find.el.close();
    }
  });
  const abc = $('#abc');
  find.el.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return;
    abc.replaceChildren(
      ...E.list.letters.map(([l, k]) =>
        h(
          'button',
          {
            type: 'button',
            'aria-label': l === '#' ? 'Games that start with a number' : `Games that start with ${l}`,
            onclick: () => {
              find.el.close();
              L.toGame(k);
            },
          },
          l,
        ),
      ),
    );
  });

  // ---------------------------------------------------------------- adding games, settings
  const body = $('.sheet-in > div', dlg);
  $('.shut', dlg).onclick = () => dlg.close();
  function drawer(kind: Kind) {
    $('#drawer-title').textContent = { add: 'Add games', menu: 'Settings' }[kind];
    body.replaceChildren(...{ add: adding, menu }[kind]());
    open(dlg);
    if (steered()) focus(reach(body)[0]);
  }
  /** Waits for something to be written; says so when it is not, and answers whether it was. */
  const kept = (done: Promise<unknown>) =>
    done.then(
      () => true,
      async (e: unknown) => {
        console.warn(e);
        await tell({ title: 'This could not be kept', text: unkept(e) });
        return false;
      },
    );
  const toSource = (p: E.Source, onto?: At) => {
    dlg.close();
    const games = L.placed.find((q) => q.place.id === p.id)?.games ?? [];
    if (p.kind === 'catalog') void L.all({ position: 0 });
    else L.shelf({ name: p.name, games: E.sort(isAll(games) ? [...games] : []) }, onto);
  };
  function adding() {
    const out = h('p.out', { role: 'status' });
    const bad = (t: string) => {
      out.textContent = t;
      out.className = 'out bad';
    };
    return [
      h(
        'div.pair',
        null,
        h(
          'button.key.small.lit',
          {
            type: 'button',
            onclick: () => {
              if (navigator.userActivation?.isActive === false)
                void tell({
                  title: 'Choose files with the mouse or keyboard',
                  text: 'This browser does not let a controller open its window for files.',
                });
              else $('#files').click();
            },
          },
          h('span', null, 'Choose .jar files'),
        ),
        E.folder.canOpenFolders &&
          h(
            'button.key.small',
            {
              type: 'button',
              onclick: async () => {
                try {
                  const f = await E.folder.pickFolder();
                  if (!(await trust([], [f]))) return;
                  const p = await E.addFolder(f);
                  await L.gather();
                  toSource(p);
                } catch (e) {
                  if (errorName(e) !== 'AbortError') bad(errorMessage(e));
                }
              },
            },
            h('span', null, 'Choose a folder'),
          ),
      ),
      h(
        'p.aside',
        null,
        'Files are copied into this browser and go nowhere else. You can also drop them anywhere on the shelf.',
      ),
      out,
      h('h3', null, 'Where the games come from'),
      h(
        'ul.rows',
        null,
        L.placed.map(({ place, games, error, ask: closed }) =>
          h(
            'li',
            null,
            h(
              'button.row',
              { type: 'button', onclick: () => toSource(place), disabled: !games.length },
              h('b', null, place.name),
              h('small', { className: error ? 'bad' : '' }, error || (games.length ? count(games.length) : 'None yet')),
            ),
            closed &&
              place.kind === 'folder' &&
              h(
                'button.key.small',
                {
                  type: 'button',
                  onclick: async () => {
                    if (await E.folder.hasFolderPermission(place, true)) {
                      await L.gather();
                      drawer('add');
                    }
                  },
                },
                h('span', null, 'Allow'),
              ),
            !place.fixed &&
              h(
                'button.key.small',
                {
                  type: 'button',
                  'aria-label': `Remove ${place.name}`,
                  onclick: async () => {
                    if (
                      !(await ask({
                        title: `Remove “${place.name}”?`,
                        text: 'Its games leave the library. The files on your disk stay, and so do your saves.',
                        yes: 'Remove',
                      }))
                    )
                      return;
                    if (!(await kept(E.dropFolder(place.id)))) return;
                    await L.gather();
                    L.shelf(null, L.current());
                    drawer('add');
                  },
                },
                h('span', null, 'Remove'),
              ),
          ),
        ),
      ),
    ];
  }
  function menu() {
    const pick: Picker = (name, value, opts, set) =>
      h(
        'fieldset.pick',
        null,
        h('legend', null, name),
        h(
          'div',
          { role: 'group' },
          opts.map(([v, l]) =>
            h(
              'button.key',
              {
                type: 'button',
                'aria-pressed': String(value === v),
                onclick: (e) => {
                  set(v);
                  const chosen = e.currentTarget;
                  if (chosen instanceof HTMLElement)
                    for (const b of chosen.parentElement?.children ?? [])
                      b.setAttribute('aria-pressed', String(b === chosen));
                },
              },
              l,
            ),
          ),
        ),
      );
    const room = h('div');
    void keeping(room, pick);
    return [
      innerWidth < 800 &&
        h('button.key.small.lit', { type: 'button', onclick: () => drawer('add') }, h('span', null, 'Add games')),
      install(),
      pick(
        'Preview the game in the middle',
        L.prefs.live,
        [
          [true, 'On'],
          [false, 'Off'],
        ],
        (v) => {
          L.prefs.live = v;
          L.keepPrefs();
        },
      ),
      pick(
        'Vibrate when a key is pressed',
        E.conf.cfg.tick,
        [
          [0, 'Off'],
          [12, 'Light'],
          [25, 'Strong'],
        ],
        (v) => E.conf.set('tick', v),
      ),
      room,
      matchMedia('(hover: hover)').matches && [
        h('h3', null, 'Keys'),
        h(
          'dl.keys',
          null,
          [
            ['← →', 'Next or previous game'],
            ['Page Up, Page Down', 'Next or previous letter'],
            ['Enter', 'Play'],
            ['/ or any letter', 'Search'],
            ['Esc', 'Back'],
          ].map(([k, v]) => [h('dt', null, k), h('dd', null, v)]),
        ),
      ],
    ]
      .flat()
      .filter((x) => x !== false);
  }
  /** How much room downloaded games may take. */
  async function keeping(box: HTMLElement, pick: Picker) {
    let now: { games: number; bytes: number };
    let mb: number;
    try {
      [now, mb] = await Promise.all([E.keep.cacheUsage(), E.keep.cacheLimitMb()]);
    } catch {
      box.replaceChildren(h('p.aside', null, `${CLOSED} Games are downloaded each time, and saves are not kept.`));
      return;
    }
    box.replaceChildren(
      pick(
        'Room for downloaded games',
        mb,
        E.keep.CACHE_LIMITS_MB.map((n) => [n, `${n} MB`]),
        (v) =>
          void (async () => {
            if (
              now.bytes <= v * 1048576 ||
              (await ask({
                title: `Keep only ${v} MB of games?`,
                text: 'The ones unused the longest are removed until the rest fit. You can download them again, and your saves stay.',
                yes: 'Remove games',
                grave: true,
              }))
            )
              await kept(E.keep.setCacheLimit(v));
            await keeping(box, pick);
          })(),
      ),
      h(
        'p.aside',
        null,
        now.games
          ? `${now.games === 1 ? 'One game takes' : `${now.games} games take`} ${formatSize(now.bytes)}. They open at once, even without a connection. Past the limit, the ones unused the longest go. Saves always stay.`
          : 'None yet. A game you open is kept here, so it is downloaded once.',
      ),
      ...(now.games
        ? [
            h(
              'button.key.small',
              {
                type: 'button',
                onclick: async () => {
                  if (
                    !(await ask({
                      title: `Remove ${now.games === 1 ? 'the downloaded game' : `all ${now.games} downloaded games`}?`,
                      text: 'You can download them again, but not without a connection. Your saves and the files you added stay.',
                      yes: 'Remove',
                      grave: true,
                    }))
                  )
                    return;
                  await kept(E.keep.clearDownloads());
                  void keeping(box, pick);
                },
              },
              h('span', null, 'Remove downloaded games'),
            ),
          ]
        : []),
    );
  }

  // ---------------------------------------------------------------- files, chosen or dropped anywhere
  const chooser = getElementOf(HTMLInputElement, '#files');
  chooser.onchange = async () => {
    const f = [...(chooser.files ?? [])];
    chooser.value = '';
    await addAll(f);
  };
  /**
   * Nobody has checked a visitor's own files, so they say yes to each before anything of it is kept or run; then
   * comes the size of its screen. A file that was here before is not asked about again. Answers the games and the
   * sizes for `put`, or null.
   */
  async function trust(files: File[], dirs: { name: string }[] = []): Promise<Trusted | null> {
    const jars = files.filter((f) => /\.jar$/i.test(f.name));
    const { bad, fresh } = await E.look(jars);
    if (!dirs.length && bad.length === jars.length) {
      await tell(
        bad.length
          ? {
              title: bad.length === 1 ? `“${bad[0]?.name}” can’t be opened` : 'These files can’t be opened',
              text: 'This is not a working .jar file. It may be damaged, or something else under that name.',
            }
          : {
              title: 'Only .jar files can be opened',
              text: files.some((f) => /\.jad$/i.test(f.name))
                ? 'A .jad file only describes a game. Choose the .jar file that belongs to it as well.'
                : 'Java phone games come as files that end in .jar.',
            },
      );
      return null;
    }
    const n = fresh.length + dirs.length;
    const single = n === 1;
    if (
      n &&
      !(await ask({
        title: !single
          ? `Open ${n} files and folders?`.replace(dirs.length ? '' : ' and folders', '')
          : dirs.length
            ? `Add the folder “${dirs[0]?.name}”?`
            : `Open “${fresh[0]?.name}”?`,
        text: [
          `JASM has not checked ${single && !dirs.length ? 'this file' : 'these files'}. Open only what you trust and have the right to use; what you open is your own responsibility.`,
          dirs.length
            ? 'The games are read from your disk and sent nowhere.'
            : `${single ? 'It is' : 'They are'} copied into this browser and sent nowhere.`,
        ],
        yes: single && dirs.length ? 'Add folder' : single ? 'Open file' : 'Open',
      }))
    )
      return null;
    if (bad.length)
      await tell({
        title: `${bad.length === 1 ? 'One file' : `${bad.length} files`} can’t be opened`,
        text: `${bad.map((f) => f.name).join(', ')}: not a working .jar file. The others are added.`,
      });
    let games: E.Brought[];
    try {
      games = await E.read(files.filter((f) => !bad.includes(f)));
    } catch (e) {
      console.warn(e);
      const { head, text } = fault(errorKind(e) ?? 'site-file-missing', { title: jars[0]?.name ?? '' });
      await tell({ title: head, text });
      return null;
    }
    // A JAR that says nothing of itself holds no game: its list of files is lost, or it never was one.
    const none = games.filter((g) => g.empty);
    games = games.filter((g) => !g.empty);
    if (none.length) {
      await tell({
        title: none.length === 1 ? `“${none[0]?.file.name}” can’t be opened` : `${none.length} files can’t be opened`,
        text: `${none.length === 1 ? 'There is no phone game in it, or the file is damaged.' : `${none.map((g) => g.file.name).join(', ')}: there is no phone game in them, or the files are damaged.`}`,
      });
      if (!games.length && !dirs.length) return null;
    }
    const sizes = await fit(games.filter((g) => fresh.includes(g.file)));
    return sizes && { games, sizes };
  }
  const addAll = async (files: File[], dirs: FileSystemDirectoryHandle[] = []) => {
    try {
      const ok = await trust(files, dirs);
      return ok ? await put(ok, dirs) : [];
    } catch (e) {
      // a file that was moved or deleted since it was chosen, say
      console.warn(e);
      await tell({
        title: 'The files could not be read',
        text: 'They may have been moved or deleted since. Choose them again.',
      });
      return [];
    }
  };
  async function put({ games, sizes }: Trusted, dirs: FileSystemDirectoryHandle[] = []): Promise<string[]> {
    if (dlg.open) dlg.close();
    for (const d of dirs) if (!(await kept(E.addFolder({ kind: 'folder', name: d.name, handle: d })))) return [];
    const ids = games.length
      ? await E.addGames(games, sizes).catch(async (e: unknown) => {
          console.warn(e);
          await tell({
            title: 'The files could not be added',
            text: unkept(e, 'JASM keeps a copy of each file there.'),
          });
          return [];
        })
      : [];
    await L.gather();
    const from = ids.length
      ? L.placed.find((p) => p.place.kind === 'mine')
      : dirs.length
        ? L.placed.findLast((p) => p.place.kind === 'folder')
        : undefined;
    if (from) toSource(from.place, ids.length ? { id: ids[0] } : undefined);
    if (ids.length) said(`Added ${count(ids.length)}`);
    return ids;
  }
  let over = 0;
  addEventListener('dragenter', (e) => {
    if (e.dataTransfer?.types.includes('Files') && !playing()) {
      over++;
      $('#drop').hidden = false;
    }
  });
  addEventListener('dragleave', () => {
    if (--over <= 0) {
      over = 0;
      $('#drop').hidden = true;
    }
  });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => {
    e.preventDefault();
    over = 0;
    $('#drop').hidden = true;
    if (!playing()) void dropped(e);
  });
  async function dropped(e: DragEvent) {
    const got = await Promise.all(
      [...(e.dataTransfer?.items ?? [])].map(
        async (it) => [it.getAsFile(), await it.getAsFileSystemHandle?.().catch(() => null)] as const,
      ),
    );
    const files: File[] = [];
    const dirs: FileSystemDirectoryHandle[] = [];
    for (const [f, handle] of got)
      if (handle?.kind === 'directory') dirs.push(handle);
      else if (f) files.push(f);
    if (files.length || dirs.length) await addAll(files, dirs);
  }
  /** Files opened with the installed app or brought from the landing page: one is played, more are shown. */
  async function openFiles(files: File[] | Promise<File[]>) {
    rest(true);
    const ok = await Promise.resolve(files)
      .then((all) => trust(all))
      .catch(async (e: unknown) => {
        console.warn(e);
        await tell({
          title: 'The file could not be read',
          text: 'It may have been moved or deleted since. Choose it again.',
        });
        return null;
      });
    rest(false);
    if (!ok) return;
    if (playing()) await leave();
    if ((await put(ok)).length === 1) enter();
  }
  return { find, drawer, dlg, open: openFiles };
}

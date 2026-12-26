// What lies over the shelf while it is needed: the search, which is also the index of letters and
// makers, the place to add games, and the settings. All three are the same quiet sheet.
import { painted } from './covers.js'
import { dissolve } from '../../js/dither.js'
import * as E from './engine.js'
import { $, $$, h, kb, reduced } from './ui.js'
import * as L from './library.js'
import { install } from './install.js'
import { ask, tell } from './ask.js'
import { fit } from './fitting.js'
import { focus, steer, steered, reach } from './steer.js'
import { Typer } from './typer.js'

const norm = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '')
const makerOf = (g) => g.maker || 'Unknown maker', count = (n) => `${n.toLocaleString('en')} ${n === 1 ? 'game' : 'games'}`

export function panels({ said, jump, enter, leave, playing, rest }) {
  const open = (el) => { if (!el.open) { el.showModal(); dissolve(el, true, reduced.matches ? 0 : 300) } }
  for (const el of [$('#find'), $('#drawer')]) el.addEventListener('click', (e) => { if (e.target === el) el.close() })

  // ---------------------------------------------------------------- search
  const makers = () => { const c = new Map(); for (const g of L.everything) c.set(makerOf(g), (c.get(makerOf(g)) ?? 0) + 1); return [...c].map(([maker, n]) => ({ maker, n })).sort((a, b) => b.n - a.n || a.maker.localeCompare(b.maker)) }
  let typer = null
  const find = {
    el: $('#find'), q: $('#q'), hits: $('#hits'), at: 0, found: [],
    /** With a controller there are letters to choose from, in place of a keyboard. */
    open(q, pad) {
      if (pad) typer ??= new Typer($('#typer'), (k) => { this.q.value = k === '\b' ? this.q.value.slice(0, -1) : this.q.value + k; this.run() })
      $('#typer').hidden = !pad; this.el.classList.toggle('typed', !!pad)
      open(this.el); this.q.value = q; this.run(); if (pad) this.keys(); else this.q.focus()
    },
    keys() { this.el.classList.add('typing'); typer.focus() },
    pad(input, dir, again) {
      if ($('#typer').hidden) { this.open(this.q.value, true); return }
      const typing = this.el.classList.contains('typing')
      if (typing && dir) {
        if (!typer.pad(input, dir) && dir === 'down' && this.found.length) { this.el.classList.remove('typing'); this.hits.focus({ preventScroll: true }); this.mark(0) }
      } else if (dir === 'up' && !this.at) { this.hits.parentElement.scrollTop = 0; this.keys() } else if (dir === 'up' || dir === 'down') this.mark(this.at + (dir === 'up' ? -1 : 1))
      if (dir) return
      if (typing || input === 'b2' || input === 'b3') { if (typer.pad(input, null, again) && !typing) this.keys() }
      else if (!again && input === 'b0') this.choose(this.at)
      else if (input === 'b4' || input === 'b5') this.mark(this.at + (input === 'b4' ? -8 : 8))
      if (input === 'b1' && !again) this.el.close()
    },
    run() {
      const typed = this.q.value.trim(), q = norm(typed), words = q.split(/\s+/).filter(Boolean)
      let near = false, games = [], by = []
      if (!words.length) by = makers().filter((m) => m.maker !== 'Unknown maker').slice(0, 24)
      else {
        // The name itself first, then names that have the words whole, then the rest; shorter names
        // before longer ones, so that Snake II comes before Snake 2005.
        games = L.everything.map((g) => {
          const t = norm(g.title), m = norm(g.maker || ''), tw = t.split(/[^a-z0-9]+/).filter(Boolean)
          if (!words.every((w) => t.includes(w) || m.includes(w))) return null
          const whole = words.every((w) => tw.includes(w))
          return [g, t === q ? 0 : whole && t.startsWith(q) ? 1 : whole ? 2 : t.startsWith(q) ? 3 : tw.some((p) => p.startsWith(words[0])) ? 4 : words.every((w) => t.includes(w)) ? 5 : 6, t.length]
        }).filter(Boolean).sort((a, b) => a[1] - b[1] || a[2] - b[2]).slice(0, 80).map(([g]) => g)
        by = q.length > 1 ? makers().filter((m) => norm(m.maker).split(/[^a-z0-9]+/).some((p, i) => p.startsWith(q) || (!i && norm(m.maker).startsWith(q)))).slice(0, 2) : []
        if (!games.length && !by.length) { games = nearby(q); near = true }
      }
      this.found = [...by, ...games]; this.at = 0
      $('#index').hidden = !!words.length
      $('#none').hidden = !near
      $('#none').replaceChildren(`No game is called “${typed}”. ${games.length ? 'These names are close to it.' : 'Try a part of the name, or its maker.'}`)
      this.hits.replaceChildren(...this.found.map((f, k) => h('li', { id: 'hit' + k, role: 'option', 'aria-selected': String(k === 0), onclick: () => this.choose(k), onpointermove: () => { if (this.at !== k) this.mark(k, true) } },
        f.maker && f.n ? [h('b', null, f.maker), h('small', null, count(f.n))] : [h('span.thumb', { dataset: { k } }), h('span.what', null, h('b', null, f.title), h('small', null, makerOf(f)))])))
      this.hits.classList.toggle('makers', !words.length)
      this.hits.setAttribute('aria-label', !words.length ? 'Makers' : near ? 'Close names' : `${this.found.length} found`)
      this.q.setAttribute('aria-activedescendant', this.found.length ? 'hit0' : '')
      this.hits.parentElement.scrollTop = 0
      for (const el of $$('.thumb', this.hits)) seer.observe(el)
    },
    mark(k, still) {
      $('#hit' + this.at)?.setAttribute('aria-selected', 'false')
      this.at = Math.max(0, Math.min(this.found.length - 1, k))
      const el = $('#hit' + this.at); el?.setAttribute('aria-selected', 'true')
      if (!still) el?.scrollIntoView({ block: 'nearest' })
      this.q.setAttribute('aria-activedescendant', el?.id ?? '')
    },
    choose(k) {
      const f = this.found[k]; if (!f) return
      this.el.close()
      if (f.n) return L.shelf({ maker: f.maker, name: f.maker })
      const i = L.indexOf(f.id)
      if (i < 0) L.shelf(null, { id: f.id, section: 'All games' }); else jump(i)
      focus($('#go'), { preventScroll: true })
    },
  }
  /** Names that are a few typing slips away from what was typed. */
  function nearby(q) {
    const dist = (a, b) => {
      let row = Array.from({ length: b.length + 1 }, (_, j) => j)
      for (let i = 1; i <= a.length; i++) {
        const next = [i]
        for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
        row = next
      }
      return row[b.length]
    }
    const most = Math.max(1, Math.round(q.length / 3))
    return L.everything.map((g) => { const t = norm(g.title); return [g, Math.min(...[t.slice(0, q.length), ...t.split(/[^a-z0-9]+/).filter(Boolean)].map((p) => dist(q, p))), t.length] })
      .filter(([, d]) => d <= most).sort((a, b) => a[1] - b[1] || a[2] - b[2]).slice(0, 8).map(([g]) => g)
  }
  const seer = new IntersectionObserver((seen) => {
    for (const s of seen) {
      if (!s.isIntersecting || s.target.firstChild) continue
      seer.unobserve(s.target)
      const g = find.found[s.target.dataset.k]; if (!g?.id) continue
      const face = h('canvas'), sz = (g.screen || '240x320').split('x').map(Number), k = 60 / Math.max(...sz)
      painted(g, face, Math.round(sz[0] * k), Math.round(sz[1] * k)); s.target.append(face)
      E.known(g).then((b) => { if (b) { const im = h('img', { alt: '', src: URL.createObjectURL(b) }); im.onload = () => { face.replaceWith(im); URL.revokeObjectURL(im.src) } } })
    }
  })
  find.q.addEventListener('input', () => find.run())
  find.q.addEventListener('keydown', (e) => {
    const to = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (to) { e.preventDefault(); find.mark(find.at + to) }
    if (e.key === 'Enter') { e.preventDefault(); find.choose(find.at) }
    // A search box clears itself on Escape; here Escape closes the search at once.
    if (e.key === 'Escape') { e.preventDefault(); find.el.close() }
  })
  const abc = $('#abc')
  find.el.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return
    const seen = new Set(), all = []; for (const g of L.everything) { const l = E.initial(g); if (!seen.has(l)) { seen.add(l); all.push([l, g.id]) } }
    abc.replaceChildren(...all.map(([l, id]) => h('button', { type: 'button', 'aria-label': l === '#' ? 'Games that start with a number' : `Games that start with ${l}`, onclick: () => { find.el.close(); L.shelf(null, { id, section: 'All games' }) } }, l)))
  })

  // ---------------------------------------------------------------- adding games, settings
  const dlg = $('#drawer'), body = $('.sheet-in > div', dlg)
  $('.shut', dlg).onclick = () => dlg.close()
  function drawer(kind) {
    $('#drawer-title').textContent = { add: 'Add games', menu: 'Settings' }[kind]
    body.replaceChildren(...{ add: adding, menu }[kind]())
    open(dlg)
    if (steered()) focus(reach(body)[0])
  }
  const toSource = (p) => { dlg.close(); L.shelf({ source: p.id, name: p.name }) }
  function adding() {
    const out = h('p.out', { role: 'status' }), bad = (t) => { out.textContent = t; out.className = 'out bad' }
    return [
      h('div.pair', null,
        h('button.key.small.lit', { type: 'button', onclick: () => { if (navigator.userActivation?.isActive === false) tell({ title: 'Choose files with the mouse or keyboard', text: 'This browser does not let a controller open its window for files.' }); else $('#files').click() } }, h('span', null, 'Choose .jar files')),
        E.folder.usable && h('button.key.small', { type: 'button', onclick: async () => { try { const f = await E.folder.pick(); if (!await trust([], [f])) return; const p = await E.addFolder(f); await L.gather(); toSource(p) } catch (e) { if (e.name !== 'AbortError') bad(e.message) } } }, h('span', null, 'Choose a folder'))),
      h('p.aside', null, 'Files are copied into this browser and go nowhere else. You can also drop them anywhere on the shelf.'),
      out,
      h('h3', null, 'Where the games come from'),
      h('ul.rows', null, L.placed.map(({ place, games, error, ask }) => h('li', null,
        h('button.row', { type: 'button', onclick: () => toSource(place), disabled: !games.length }, h('b', null, place.name), h('small', { className: error ? 'bad' : '' }, error || (games.length ? count(games.length) : 'None yet'))),
        ask && h('button.key.small', { type: 'button', onclick: async () => { if (await E.folder.allowed(place, true)) { await L.gather(); drawer('add') } } }, h('span', null, 'Allow')),
        !place.fixed && h('button.key.small', { type: 'button', 'aria-label': `Remove ${place.name}`, onclick: async () => { if (!await ask({ title: `Remove “${place.name}”?`, text: 'Its games leave the library. The files on your disk stay, and so do your saves.', yes: 'Remove' })) return; await E.dropFolder(place.id); await L.gather(); L.shelf(null, L.current()); drawer('add') } }, h('span', null, 'Remove'))))),
    ]
  }
  function menu() {
    const pick = (name, value, opts, set) => h('fieldset.pick', null, h('legend', null, name), h('div', { role: 'group' }, opts.map(([v, l]) => h('button.key', { type: 'button', 'aria-pressed': String(value === v), onclick: (e) => { set(v); for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)) } }, l))))
    const kept = h('div'); keeping(kept, pick)
    return [
      innerWidth < 800 && h('button.key.small.lit', { type: 'button', onclick: () => drawer('add') }, h('span', null, 'Add games')),
      install(),
      pick('Preview the game in the middle', L.prefs.live, [[true, 'On'], [false, 'Off']], (v) => { L.prefs.live = v; L.keepPrefs() }),
      pick('Vibrate when a key is pressed', E.conf.cfg.tick, [[0, 'Off'], [12, 'Light'], [25, 'Strong']], (v) => E.conf.set('tick', v)),
      kept,
      matchMedia('(hover: hover)').matches && [h('h3', null, 'Keys'), h('dl.keys', null, [['← →', 'Next or previous game'], ['Page Up, Page Down', 'Next or previous letter'], ['Enter', 'Play'], ['/ or any letter', 'Search'], ['Esc', 'Back']].map(([k, v]) => [h('dt', null, k), h('dd', null, v)]))],
    ].flat().filter(Boolean)
  }
  /** How much room downloaded games may take. */
  async function keeping(box, pick) {
    const [now, mb] = await Promise.all([E.keep.held(), E.keep.limit()])
    box.replaceChildren(
      pick('Room for downloaded games', mb, E.keep.LIMITS.map((n) => [n, `${n} MB`]), async (v) => {
        if (now.bytes <= v * 1048576 || await ask({ title: `Keep only ${v} MB of games?`, text: 'The ones unused the longest are removed until the rest fit. You can download them again, and your saves stay.', yes: 'Remove games', grave: true })) await E.keep.setLimit(v)
        keeping(box, pick)
      }),
      h('p.aside', null, now.games ? `${now.games === 1 ? 'One game takes' : `${now.games} games take`} ${kb(now.bytes)}. They open at once, even without a connection. Past the limit, the ones unused the longest go. Saves always stay.` : 'None yet. A game you open is kept here, so it is downloaded once.'),
      ...(now.games ? [h('button.key.small', { type: 'button', onclick: async () => { if (!await ask({ title: `Remove ${now.games === 1 ? 'the downloaded game' : `all ${now.games} downloaded games`}?`, text: 'You can download them again, but not without a connection. Your saves and the files you added stay.', yes: 'Remove', grave: true })) return; await E.keep.clear(); keeping(box, pick) } }, h('span', null, 'Remove downloaded games'))] : []))
  }

  // ---------------------------------------------------------------- files, chosen or dropped anywhere
  $('#files').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; await addAll(f) }
  /**
   * Nobody has checked a visitor's own files, so they say yes to each before anything of it is kept or run; then
   * comes the size of its screen. A file that was here before is not asked about again. Answers the games and the
   * sizes for `put`, or null.
   */
  async function trust(files, dirs = []) {
    const jars = files.filter((f) => /\.jar$/i.test(f.name)), { bad, fresh } = await E.look(jars)
    if (!dirs.length && bad.length === jars.length) {
      await tell(bad.length ? { title: bad.length === 1 ? `“${bad[0].name}” can’t be opened` : 'These files can’t be opened', text: 'This is not a working .jar file. It may be damaged, or something else under that name.' } : { title: 'Only .jar files can be opened', text: files.some((f) => /\.jad$/i.test(f.name)) ? 'A .jad file only describes a game. Choose the .jar file that belongs to it as well.' : 'Java phone games come as files that end in .jar.' })
      return null
    }
    const n = fresh.length + dirs.length, one = n === 1
    if (n && !await ask({
      title: !one ? `Open ${n} files and folders?`.replace(dirs.length ? '' : ' and folders', '') : dirs.length ? `Add the folder “${dirs[0].name}”?` : `Open “${fresh[0].name}”?`,
      text: [`JASM has not checked ${one && !dirs.length ? 'this file' : 'these files'}. Open only what you trust and have the right to use; what you open is your own responsibility.`, dirs.length ? 'The games are read from your disk and sent nowhere.' : `${one ? 'It is' : 'They are'} copied into this browser and sent nowhere.`],
      yes: one && dirs.length ? 'Add folder' : one ? 'Open file' : 'Open',
    })) return null
    if (bad.length) await tell({ title: `${bad.length === 1 ? 'One file' : `${bad.length} files`} can’t be opened`, text: `${bad.map((f) => f.name).join(', ')}: not a working .jar file. The others are added.` })
    const games = await E.read(files.filter((f) => !bad.includes(f))), sizes = await fit(games.filter((g) => fresh.includes(g.file)))
    return sizes && { games, sizes }
  }
  const addAll = async (files, dirs = []) => { const ok = await trust(files, dirs); return ok ? put(ok, dirs) : [] }
  async function put({ games, sizes }, dirs = []) {
    if (dlg.open) dlg.close()
    for (const d of dirs) await E.addFolder({ kind: 'folder', name: d.name, handle: d })
    const ids = games.length ? await E.addGames(games, sizes).catch(async () => { await tell({ title: 'The files could not be added', text: 'This browser may have no room left. Remove downloaded games in Settings, then try again.' }); return [] }) : []
    await L.gather()
    if (ids.length) { L.shelf({ source: 'mine', name: 'Added files' }, { id: ids[0] }); said(`Added ${count(ids.length)}`) }
    else if (dirs.length) toSource(L.placed.findLast((p) => p.place.kind === 'folder').place)
    return ids
  }
  let over = 0
  addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files') && !playing()) { over++; $('#drop').hidden = false } })
  addEventListener('dragleave', () => { if (--over <= 0) { over = 0; $('#drop').hidden = true } })
  addEventListener('dragover', (e) => e.preventDefault())
  addEventListener('drop', async (e) => {
    e.preventDefault(); over = 0; $('#drop').hidden = true
    if (playing()) return
    const got = await Promise.all([...e.dataTransfer.items].map(async (it) => [it.getAsFile(), await it.getAsFileSystemHandle?.().catch(() => null)])), files = [], dirs = []
    for (const [f, handle] of got) if (handle?.kind === 'directory') dirs.push(handle); else if (f) files.push(f)
    if (files.length || dirs.length) addAll(files, dirs)
  })
  /** Files opened with the installed app or brought from the landing page: one is played, more are shown. */
  async function openFiles(files) {
    rest(true); const ok = await trust(files); rest(false)
    if (!ok) return
    if (playing()) await leave()
    if ((await put(ok)).length === 1) enter()
  }
  return { find, drawer, dlg, open: openFiles }
}

// The game screen: the game in the middle of one dark ground, its soft keys on the slim sill below,
// a keypad faint in the room on its left, settings in the room on its right, and a bar that goes
// when it is not wanted. None of them moves or resizes the game.
import * as E from './engine.js'
import { $, $$, h, icon, icons, kb, coarse, after } from './ui.js'
import { dissolve } from '../../js/dither.js'
import { ask, tell, press as catchKey, asking, turnList } from './ask.js'
import { sizeList, shown } from './sizes.js'

const { conf, store } = E, { KEYS, LABEL, codeName } = E.keys, cfg = conf.cfg
const TITLE = document.title, root = $('#play'), holder = $('#holder'), panelEl = $('#panel')
let hooks, player = null, game = null, jar = null, attrs = '', size = [240, 320], fitted = '240x320', started = 0, played = 0
let isOpen = false, tab = 'Picture', padded = false, buzzing = 0, noteTimer, fitNote = '', suite = [], split = 0
const more = new Set() // the groups whose rarer settings are open
const offline = import.meta.env.DEV && new URLSearchParams(location.search).has('offline')

const zip = (b) => new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
const unzip = async (b) => new Uint8Array(await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
const say = (t) => { const s = $('#play-said'); s.textContent = ''; setTimeout(() => { s.textContent = t }, 30) }

export const open = () => isOpen
/** Holds a running game while something is asked, and lets it go on. */
export const rest = (on) => { if (isOpen && player && !player.over && panelEl.hidden) player.pause(on) }
export const game0 = () => game
export { game0 as game }
export const glassRect = () => $('.glass', root).getBoundingClientRect()

// ---------------------------------------------------------------- the keys
const LETTERS = { 2: 'abc', 3: 'def', 4: 'ghi', 5: 'jkl', 6: 'mno', 7: 'pqrs', 8: 'tuv', 9: 'wxyz', 0: '␣' }
/** A key answers under the finger: it lights, and the phone gives a short tick unless that is off. */
const tick = () => { if (cfg.tick && coarse.matches && performance.now() > buzzing) navigator.vibrate?.(cfg.tick) }
const light = (name, on) => { for (const b of $$(`[data-key="${name}"]`, root)) b.classList.toggle('on', on) }
let usedTimer
const press = (name, by, down) => {
  light(name, down); if (down) tick(); player?.press(name, by, down)
  // Used, the keypad comes up to full light for a while.
  if (down && !/^soft/.test(name)) { $('#keypad').classList.add('used'); clearTimeout(usedTimer); usedTimer = setTimeout(() => $('#keypad').classList.remove('used'), 2500) }
}
function hold(el) {
  const name = el.dataset.key
  el.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); el.setPointerCapture(e.pointerId); press(name, 'screen' + e.pointerId, true) })
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, (e) => press(name, 'screen' + e.pointerId, false))
  el.addEventListener('contextmenu', (e) => e.preventDefault())
}
/** The ring: a thumb can roll from one direction to the next, and between two for a diagonal. */
function steer(ring) {
  const on = new Map(), ALL = ['right', 'down', 'left', 'up']
  const point = (e) => {
    const r = ring.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2
    if (Math.hypot(x, y) < r.width * .17) return ['fire']
    const t = Math.atan2(y, x) / (Math.PI / 2), near = Math.round(t), off = t - near, dirs = [ALL[(near + 4) % 4]]
    if (cfg.diagonals !== 'off' && Math.abs(off) > .3) dirs.push(ALL[(near + Math.sign(off) + 4) % 4])
    if (dirs.length < 2 || cfg.diagonals !== 'numbers') return dirs
    return [{ 'up-left': '1', 'up-right': '3', 'down-left': '7', 'down-right': '9' }[`${dirs.find((d) => /up|down/.test(d))}-${dirs.find((d) => /left|right/.test(d))}`]]
  }
  const put = (id, dirs) => {
    const was = on.get(id) ?? []
    for (const d of was) if (!dirs.includes(d)) press(d, 'ring' + id, false)
    for (const d of dirs) if (!was.includes(d)) press(d, 'ring' + id, true)
    if (dirs.length) on.set(id, dirs); else on.delete(id)
  }
  ring.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); ring.setPointerCapture(e.pointerId); on.set(e.pointerId, []); put(e.pointerId, point(e)) })
  ring.addEventListener('pointermove', (e) => { if (!on.has(e.pointerId)) return; const was = on.get(e.pointerId); if (was.includes('fire')) return; const d = point(e).filter((x) => x !== 'fire'); if (d.length) put(e.pointerId, d) })
  for (const t of ['pointerup', 'pointercancel']) ring.addEventListener(t, (e) => put(e.pointerId, []))
  ring.addEventListener('contextmenu', (e) => e.preventDefault())
}
/** The digits: sliding onto the next key presses it. */
function glide(pad) {
  const on = new Map()
  const put = (id, key) => { const was = on.get(id); if (was === key) return; if (was) press(was, 'glide' + id, false); if (key) press(key, 'glide' + id, true); on.set(id, key) }
  const at = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest('.digits [data-key]')?.dataset.key
  pad.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); pad.setPointerCapture(e.pointerId); put(e.pointerId, at(e)) })
  pad.addEventListener('pointermove', (e) => { if (on.has(e.pointerId)) { const k = at(e); if (k) put(e.pointerId, k) } })
  for (const t of ['pointerup', 'pointercancel']) pad.addEventListener(t, (e) => { put(e.pointerId, undefined); on.delete(e.pointerId) })
  pad.addEventListener('contextmenu', (e) => e.preventDefault())
}

// ---------------------------------------------------------------- setting up
export async function setup(given) {
  hooks = given
  const digits = $('.digits', root)
  digits.append(...['1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'hash'].map((n) => h('button.key', { type: 'button', tabIndex: -1, 'aria-label': LABEL[n], dataset: { key: n } }, h('b', null, { star: '*', hash: '#' }[n] ?? n), h('small', null, LETTERS[n] ?? ''))))
  for (const b of $$('.ring button', root)) b.tabIndex = -1
  for (const b of $$('.sill .soft', root)) { b.tabIndex = -1; hold(b) }
  steer($('.ring', root)); glide(digits)
  icons(root)
  $('#leave').onclick = () => hooks.leave()
  $('#pause').onclick = () => { if (!panelEl.hidden) panel(false); else if (player && !player.over) player.pause(!player.paused) }
  $('#keep').onclick = () => keep()
  $('#loud').onclick = () => { conf.set('volume', cfg.volume ? 0 : .8); E.volume(cfg.volume); loud(); if (!panelEl.hidden) fill() }
  $('#keyset').onclick = () => { conf.set('keypad', cfg.keypad === 'none' ? 'all' : 'none'); keypad(); if (!panelEl.hidden) fill() }
  $('#tune').onclick = () => panel(panelEl.hidden)
  $('#full').onclick = full
  if (!document.fullscreenEnabled) $('#full').hidden = true
  document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement; icon($('#full'), on ? 'small' : 'full'); $('#full').setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); layout() })
  const away = () => { if (player && !player.over) { remember(); autosave() } }
  addEventListener('pagehide', away)
  document.addEventListener('visibilitychange', () => { if (document.hidden) away(); else awake(lit) })
  coarse.addEventListener('change', layout)
  root.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && padded) { padded = false; layout() } })
  root.addEventListener('pointermove', near)
  const bar = $('.bar', root)
  bar.addEventListener('focusin', () => showBar())
  // A tool clicked with the mouse gives the keys back to the game, so the bar may go again.
  bar.addEventListener('click', (e) => { if (e.detail) setTimeout(() => { if (bar.contains(document.activeElement)) $('.glass', root).focus({ preventScroll: true, focusVisible: false }) }) })
  loud(); keypad()
}
// ---------------------------------------------------------------- the bar, and the keypad's light
let barTimer
/** Shows the bar; on wide screens it goes again after 2 s unless something keeps it. */
function showBar() {
  const bar = $('.bar', root)
  if (bar.classList.contains('away')) { bar.classList.remove('away'); dissolve(bar, true, 300) }
  clearTimeout(barTimer); barTimer = setTimeout(hideBar, 2000)
}
function hideBar() {
  if (!isOpen || root.classList.contains('phone')) return
  const bar = $('.bar', root), held = !panelEl.hidden || player?.paused || !$('#wait').classList.contains('gone') || bar.contains(document.activeElement)
  if (held) { barTimer = setTimeout(hideBar, 2000); return }
  bar.classList.add('away'); dissolve(bar, false, 420)
}
/** The pointer near the top brings the bar back; near the keypad, it lights the keypad. */
function near(e) {
  if (e.pointerType !== 'mouse' || root.classList.contains('phone')) return
  if (e.clientY < 96) showBar()
  const pad = $('#keypad'), a = $('.ring', root).getBoundingClientRect(), b = $('.digits', root).getBoundingClientRect()
  const l = Math.min(a.left, b.left), r = Math.max(a.right, b.right), t = Math.min(a.top, b.top), d = Math.max(a.bottom, b.bottom)
  const far = Math.hypot(Math.max(l - e.clientX, 0, e.clientX - r), Math.max(t - e.clientY, 0, e.clientY - d))
  pad.classList.toggle('near', far < 120)
}
function full() { document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}) }
function loud() { icon($('#loud'), cfg.volume ? 'loud' : 'muted'); $('#loud').setAttribute('aria-label', cfg.volume ? 'Mute' : 'Sound on'); $('#loud').title = (cfg.volume ? 'Mute' : 'Sound on') + ' (M)' }
function keypad() { const on = cfg.keypad !== 'none'; $('#keyset').setAttribute('aria-pressed', on); $('#keyset').setAttribute('aria-label', on ? 'Hide the keypad' : 'Show the keypad'); layout() }

// ---------------------------------------------------------------- in and out
/** Lays the game screen out out of sight, with the sign's picture in the glass, and says where the glass is. */
export function prepare(g, poster, handed) {
  game = g; isOpen = true; padded = false
  arrived = new Promise((ok) => { land = ok })
  root.hidden = false; root.classList.remove('shown')
  $('#game-title').textContent = g.title; document.title = `${g.title} · JASM`
  size = (g.screen || '240x320').split('x').map(Number)
  const c = $('#poster'), pw = poster.naturalWidth || poster.width, ph = poster.naturalHeight || poster.height
  c.width = pw; c.height = ph
  try { c.getContext('2d').drawImage(poster, 0, 0) } catch { /* a picture still loading */ }
  holder.replaceChildren(...(handed ? [handed.player.canvas] : []))
  softs()
  if (handed?.player.lively) wait(null, 0, '', true); else wait(handed ? 'starting' : 'fetching', 0)
  root.classList.remove('held')
  layout()
  return glassRect()
}
/** Whether the game has nothing of the visitor's yet: no saves of its own and no place left off. */
export async function fresh(g) {
  if (await store.get('saves', g.id).catch(() => null)) return false
  const b = await E.buildId()
  return !(await store.under('states', g.id + '/').catch(() => [])).some(([, s]) => s.auto && s.build === b)
}
let arrived, land = () => {}
/** The sign has grown to the size of the glass: the game screen comes, and the game with it if it is up already. */
export function reveal() {
  // The glass stands exactly where the sign has grown to, with the same picture: it is simply
  // there, and only what is new round it comes in dots.
  root.classList.remove('leaving'); root.classList.add('shown'); dissolve(root, true, 0)
  for (const el of [$('.sill', root), $('#keypad')]) if (getComputedStyle(el).visibility === 'visible') dissolve(el, true, 420)
  $('.glass', root).focus({ preventScroll: true, focusVisible: false })
  showBar(); land()
}
/** Fetches and starts the game. This begins while the sign still grows, and waits for `reveal` with what is to be seen. */
export async function start(g, forced, handed) {
  await conf.choose(g.id); loud(); keypad(); hooks.pads?.()
  if (forced && forced !== 'playing') { wait(forced, .55, offline ? 'offline' : 'stopped'); return }
  // The game from the sign goes on where it was.
  if (handed) { jar = handed.data; attrs = handed.attrs; fitted = await E.size(g, jar, attrs); if (game !== g) return; await run(undefined, handed.player); return }
  try {
    jar = await E.jar(g, (p) => { if (game === g) wait('fetching', p) })
    if (game !== g) return
    attrs = await E.attrs(g)
    await E.ready()
    if (game !== g) return
    wait('starting')
    fitted = await E.size(g, jar, attrs)
    if (game !== g) return
    const auto = await lastMoment(true)
    // A first visit goes on from the moment the sign shows; later the visitor's own place comes first.
    // Without previews a game starts at its beginning.
    const way = auto || !hooks.lively() || await store.get('saves', g.id).catch(() => null) ? undefined : await E.way(g)
    if (game !== g) return
    await run(auto ? { ...auto, memory: await unzip(auto.data) } : undefined, undefined, way)
    if (auto) note('Back where you left off.', 'Start over', restart)
  } catch (e) {
    if (game === g) wait('failed', 0, e.offline || !navigator.onLine ? 'offline' : e.message)
  }
}
/** The programs in the file: one, but for a few collections. */
function programs() {
  const all = new Map()
  for (const [, n, what] of `${attrs}\n${E.probe(jar).manifest}`.matchAll(/^MIDlet-(\d+):[ \t]*(.+?)\s*$/gm)) { const cls = what.split(',').pop().trim(); if (!all.has(cls)) all.set(cls, [+n, what]) }
  return [...all.values()].sort((a, b) => a[0] - b[0])
}
async function run(state, given, opening) {
  if (player !== given) await player?.close()
  const look = { look: cfg.look, strength: cfg.strength, tier: cfg.tier, light: coarse.matches }
  suite = programs(); split = 0
  const one = suite.find(([n]) => n === cfg.midlet)
  if (given && holder.firstChild !== given.canvas) holder.replaceChildren(given.canvas)
  const p = player = given ?? new E.Player(holder, {
    jar, attrs: one ? `${attrs}\nMIDlet-1: ${one[1]}\n` : attrs, width: screen()[0], height: screen()[1], state, save: await store.get('saves', game.id).catch(() => null),
    opening, screens: true, background: cfg.background, swift: cfg.swift, maker: +cfg.maker, frameMs: cfg.frameMs, look,
  })
  // The phone's own screens (forms, lists, menus) are part of the page.
  new E.Screens(holder, p)
  if (given) {
    p.drawn = !!p.lively
    p.allow({ screens: true })
    // From the sign: it ran without sound, and in the sign's look.
    p.listen(); p.look(look); p.tune({ background: cfg.background, swift: cfg.swift })
    if (p.lively) seen(p)
  }
  E.volume(cfg.volume); loud(); awake(true)
  p.tune({ speed: cfg.speed })
  started = performance.now(); played = 0
  root.classList.remove('held'); icon($('#pause'), 'pause'); $('#pause').setAttribute('aria-label', 'Pause')
  p.addEventListener('save', (e) => { store.put('saves', game.id, e.detail.data); store.settle() })
  p.addEventListener('opened', () => { layout(); setTimeout(() => seen(p), 2500) })
  p.addEventListener('lively', () => E.shown(p).then(() => { p.drawn = true; seen(p) }), { once: true })
  p.addEventListener('stats', (e) => { if (p === player) stats(e.detail) })
  stats(null)
  p.addEventListener('pause', (e) => {
    const on = e.detail.on
    if (p === player) awake(!on)
    root.classList.toggle('held', on); icon($('#pause'), on ? 'play' : 'pause'); $('#pause').setAttribute('aria-label', on ? 'Resume' : 'Pause'); $('#pause').title = (on ? 'Resume' : 'Pause') + ' (P)'
    if (panelEl.hidden) { if (on) note('Paused.', 'Resume', () => p.pause(false), true); else note('') }
    showBar()
    say(on ? 'Paused' : 'Playing')
  })
  p.addEventListener('press', ({ detail: { name, down } }) => { light(name, down); if (down && !p.paused && $('.sill-mark', root).classList.contains('on') && !noteStays) setTimeout(() => note(''), 1500) })
  p.addEventListener('buzz', (e) => {
    if (!cfg.rumble) return
    hooks.rumble(e.detail.ms)
    if (coarse.matches && navigator.vibrate?.(e.detail.ms)) buzzing = performance.now() + e.detail.ms
  })
  // Only told, never offered as a link: these addresses are twenty years old, and somebody else may own them now.
  p.addEventListener('url', (e) => {
    if (!/^https?:/.test(e.detail.url) || !URL.canParse(e.detail.url)) return
    const u = new URL(e.detail.url)
    note(`The game wanted to open ${u.hostname}.`); say(`The game wanted to open ${u.hostname}`)
  })
  p.addEventListener('state', (e) => { const s = e.detail; softs(s.left, s.right); if (s.fault || s.ended) over(s) })
  if (given) softs(p.info.left, p.info.right)
  layout()
}
/** The display stays on while a game plays. The browser takes this back whenever the page is hidden. */
let lock = null, lit = false
async function awake(on) {
  lit = on
  try {
    if (on && !lock) { lock = await navigator.wakeLock?.request('screen') ?? null; lock?.addEventListener('release', () => { lock = null }) }
    if (!lit) await lock?.release()
  } catch { /* hidden, or a low battery */ }
}
/** Takes the cover off the game. */
const seen = (p) => arrived.then(() => { if (p === player) wait(null) })
/** Until the game has drawn its first frame worth seeing, or a few seconds for games that start dark. */
const drawn = (p) => new Promise((ok) => {
  if (!p || p.drawn) { ok(); return }
  const t = setTimeout(ok, 4000)
  p.addEventListener('lively', () => E.shown(p, 3000).then(() => { clearTimeout(t); ok() }), { once: true })
})
/** Frames a second and how busy the machine is, at the glass's foot, if asked for. */
function stats(s) {
  const el = $('#stats')
  el.hidden = !cfg.stats
  if (cfg.stats) el.textContent = s ? `${Math.round(s.fps)} fps · ${Math.round(s.load * 100)}% busy${s.cost ? ` · ${s.using} ${s.cost.toFixed(1)} ms` : ''}` : '…'
}
/** The screen size the game runs at: its own, unless the visitor chose one for it. */
const screen = () => (cfg.screen !== 'auto' ? cfg.screen : fitted).split('x').map(Number)
async function over(s) {
  const p = player; if (!p || p.over) return
  p.over = true
  await remember()
  if (p !== player) return
  awake(false)
  await p.close(); player = null
  wait('failed', 0, s.fault ? s.fault : 'ended')
}
async function restart() { note(''); await clearAuto(); wait('starting'); await run() }
/** Called on the way out: notes where the game was left and answers a picture of it. */
export async function close() {
  if (!isOpen) return null
  isOpen = false
  panel(false)
  let thumb = null
  if (player && !player.over) { thumb = await remember(); await autosave() }
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
  // The last picture stays in the glass until the sign has taken it over.
  if (thumb && player) await createImageBitmap(thumb).then((b) => {
    const c = $('#poster'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); b.close()
    wait('leaving')
  }).catch(() => {})
  awake(false)
  await player?.close(); player = null
  for (const k of $$('.on', root)) k.classList.remove('on')
  return thumb
}
export async function hide() {
  // The sign now stands under the glass with the same picture: the glass goes at once, the rest in dots.
  root.classList.add('leaving'); root.classList.remove('shown')
  await dissolve(root, false, 380)
  if (isOpen) return
  root.classList.remove('leaving')
  root.hidden = true; game = null; jar = null; holder.replaceChildren(); note('')
  document.title = TITLE
  await conf.choose(null); hooks.pads?.()
}

// ---------------------------------------------------------------- waiting
/** While the game comes and starts, the sign's picture and, if that takes more than half a second, a thin line at the glass's foot. */
let slowTimer
function wait(state, part = 0, why, now) {
  const w = $('#wait'), line = $('#line')
  // The cover goes dot by dot, and the game shows through; it comes back at once.
  if (!state !== w.classList.contains('gone')) { w.classList.toggle('gone', !state); dissolve(w, !!state, state || now ? 0 : 560) }
  if (!state || state === 'failed' || state === 'leaving') { clearTimeout(slowTimer); slowTimer = null; w.classList.remove('slow') }
  if (!state) { say(`${game?.title} is ready`); return }
  const was = w.dataset.state
  w.dataset.state = state
  if (state !== 'failed' && state !== 'leaving' && !slowTimer && !w.classList.contains('slow')) slowTimer = setTimeout(() => { slowTimer = null; if (w.dataset.state !== 'failed' && !w.classList.contains('gone')) w.classList.add('slow') }, 500)
  line.style.setProperty('--part', state === 'fetching' ? Math.max(.02, part).toFixed(3) : 1)
  if (state === 'fetching') { line.setAttribute('role', 'progressbar'); line.setAttribute('aria-label', 'Fetching'); line.setAttribute('aria-valuenow', Math.round(part * 100)); line.setAttribute('aria-valuemin', 0); line.setAttribute('aria-valuemax', 100) }
  else line.removeAttribute('role')
  const g = game, text = $('#wait-say'), act = $('.wait-act', w)
  if (state === was && state !== 'failed') return
  act.replaceChildren()
  text.replaceChildren()
  if (state === 'fetching') say(`Fetching ${g.title}`)
  if (state === 'starting') say(`Starting ${g.title}`)
  if (state === 'failed') {
    const off = why === 'offline', ended = why === 'ended'
    text.replaceChildren(h('b', null, off ? 'No connection' : ended ? 'The game has ended' : 'Power cut'), off ? ' The game could not be fetched. Connect, then try again.' : ended ? '' : ` ${g.title} stopped${why && why !== 'stopped' ? `: ${String(why).replace(/\.$/, '')}.` : '.'}`)
    act.append(h('button.key.lit', { type: 'button', onclick: () => { if (jar && !off) restart(); else start(g) } }, icon(h('button.inner'), 'retry').firstChild, ended ? 'Start again' : 'Try again'), h('button.key', { type: 'button', onclick: () => hooks.leave() }, 'Back to the games'))
    say(text.textContent)
    act.firstChild.focus({ preventScroll: true })
  }
}
/** A short line on the sill, between the soft keys, with one thing to do. */
let noteStays = false
function note(text, action, fn, stay) {
  clearTimeout(noteTimer)
  noteStays = !!stay
  const m = $('.sill-mark', root)
  m.replaceChildren(...(text ? [h('span', null, text), action && h('button.link', { type: 'button', onclick: () => { note(''); fn() } }, action)] : []))
  m.classList.toggle('on', !!text)
  if (text && !stay) noteTimer = setTimeout(() => note(''), 12000)
}
function softs(l, r) {
  for (const [k, t] of [['softl', l], ['softr', r]]) {
    const b = $(`.sill [data-key="${k}"]`, root)
    b.querySelector('span').textContent = t || ''
    b.setAttribute('aria-label', `${k === 'softl' ? 'Left' : 'Right'} soft key${t ? ': ' + t : ''}`)
  }
}

// ---------------------------------------------------------------- the size of the picture
export function layout() {
  if (root.hidden) return
  const W = innerWidth, H = innerHeight, phone = coarse.matches || W < 700 || H < 480, tall = H >= W
  const cl = root.classList
  cl.toggle('phone', phone); cl.toggle('tall', phone && tall); cl.toggle('flat', phone && !tall)
  cl.toggle('bare', cfg.keypad === 'none' || padded); cl.toggle('few', cfg.keypad === 'few'); cl.toggle('tuning', !panelEl.hidden)
  if (phone && $('.bar', root).classList.contains('away')) { $('.bar', root).classList.remove('away'); dissolve($('.bar', root), true, 0) }
  const css = getComputedStyle(root), edge = (n) => parseFloat(css.getPropertyValue('padding-' + n)) || 0
  const sill = $('.sill', root).offsetHeight, rim = parseFloat(css.getPropertyValue('--rim')) || 0
  const gw = player?.width ?? size[0], gh = player?.height ?? size[1]
  // The game's room never depends on what else shows: the keypad keeps its place hidden or not,
  // settings and the bar lie over the ground.
  let rw, rh
  if (phone && tall) {
    const bar = $('.bar', root).offsetHeight, under = $('#keypad').offsetHeight
    rw = W - 16 - edge('left') - edge('right'); rh = H - bar - sill - under - edge('bottom') - edge('top') - 6
    root.style.setProperty('--under', under + 'px')
  } else if (phone) {
    const bar = $('.bar', root).offsetHeight, side = 2 * (Math.max($('.ring', root).offsetWidth, $('.digits', root).offsetWidth) + 20)
    rw = W - side - 24 - edge('left') - edge('right'); rh = H - bar - sill - 10 - edge('top') - edge('bottom')
  } else {
    const m = 6 + rim
    rw = W - 2 * m; rh = H - 2 * m - sill
  }
  const r = devicePixelRatio, fill = Math.max(.25, Math.min(rw / gw, rh / gh)), whole = Math.max(1, Math.floor(fill * r)) / r
  const k = cfg.fit === 'whole' ? whole : cfg.fit === 'half' ? fill * .6 : fill, w = Math.round(gw * k * r) / r, hh = Math.round(gh * k * r) / r
  root.style.setProperty('--gw', w + 'px'); root.style.setProperty('--gh', hh + 'px')
  if (!phone) {
    // The room beside the game, the same on both sides; the keypad scales to it.
    const side = (W - w - 2 * rim) / 2, ks = Math.min(1.25, (side - 56) / 212, (H - 140) / 446)
    root.style.setProperty('--side', side + 'px'); root.style.setProperty('--ks', Math.max(.5, ks).toFixed(3))
    cl.toggle('cramped', ks < .62); cl.toggle('narrow', side < 300)
  }
  root.dataset.share = (hh / H).toFixed(3)
  hooks?.moved?.()
  fitNote = Math.abs(whole - fill) < .01 ? 'At this size the game already has whole pixels.' : `Whole pixels give every game pixel the same number of screen pixels. Here that makes the game ${Math.round(gh * whole)} px high instead of ${Math.round(gh * fill)}.`
}

// ---------------------------------------------------------------- moments
async function keep() {
  if (!player || player.over) return
  try { await moment(false) } catch (e) {
    rest(true); await tell({ title: 'The moment was not saved', text: e?.name === 'QuotaExceededError' ? 'This browser has no room left. Delete older moments or downloaded games, then try again.' : 'Something went wrong. Try again.' }); rest(false)
    return
  }
  say('Moment saved'); note('Moment saved.', 'See them', () => { tab = 'Saves'; panel(true) })
  if (!panelEl.hidden && tab === 'Saves') fill()
}
async function moment(auto) {
  const p = player
  const [shot, s, b] = await Promise.all([p.ask('shot'), p.ask('snapshot'), E.buildId()])
  const thumb = await new Promise((ok) => E.frame(shot).toBlob(ok, 'image/webp', .85)), { memory, ...rest } = s
  if (auto) await clearAuto()
  await store.put('states', `${game.id}/${Date.now()}`, { when: Date.now(), thumb, build: b, auto, ...rest, size: `${p.width}x${p.height}`, data: await zip(memory) })
  store.settle()
}
const autosave = () => moment(true).catch(() => {})
async function clearAuto() { for (const [k, s] of await store.under('states', game.id + '/')) if (s.auto) await store.del('states', k) }
async function lastMoment(auto) {
  const b = await E.buildId(), all = (await store.under('states', game.id + '/').catch(() => [])).filter(([, s]) => s.build === b && (!auto || s.auto))
  return all.pop()?.[1]
}
async function goTo(s) {
  if (s.build !== await E.buildId()) { await tell({ title: 'This moment can’t be opened', text: 'It was saved by another version of the emulator. The game’s own saves still work.' }); return }
  panel(false); wait('starting')
  await run({ ...s, memory: await unzip(s.data) })
  note('Back at the saved moment.')
}
/** Notes the game for the Recent street, with a picture of where it was left. */
async function remember() {
  if (!player || !game) return null
  const g = game, secs = (performance.now() - started) / 1000 - played
  played += secs
  const was = await store.get('games', 'seen/' + g.id).catch(() => null)
  let thumb = was?.thumb ?? null
  const s = await Promise.race([player.ask('shot'), new Promise((ok) => setTimeout(ok, 500))])
  if (s && new Set(new Uint32Array(s.px.buffer).filter((_, i) => i % 37 === 0)).size > 12) thumb = await new Promise((ok) => E.frame(s).toBlob(ok, 'image/webp', .9))
  const { id, title, maker, size: bytes, screen, cover, file, zip: z, slug, jad, attrs: a } = g, { handle, ...source } = g.source
  await store.put('games', 'seen/' + g.id, { id, title, maker, size: bytes, screen, cover, file, zip: z, slug, source: handle ? { ...source, handle } : source, ...(g.handle && { handle: g.handle, paper: g.paper }), jad, attrs: a, last: Date.now(), secs: (was?.secs ?? 0) + secs, thumb })
  return thumb
}

// ---------------------------------------------------------------- settings
function panel(on) {
  if (on === !panelEl.hidden) return
  panelEl.hidden = !on; $('#tune').setAttribute('aria-expanded', on)
  // It comes and goes dot by dot; while it goes it still stands there, but is out of reach.
  panelEl.classList.toggle('leaving', !on); panelEl.inert = !on
  dissolve(panelEl, on, on ? 360 : 300).then(() => { if (panelEl.hidden) panelEl.classList.remove('leaving') })
  if (on) fill()
  if (player && !player.over) player.pause(on)
  if (on) note('')
  layout(); showBar()
  if (on) panelEl.querySelector('[aria-selected=true]')?.focus(); else $('.glass', root).focus({ preventScroll: true, focusVisible: false })
}
/** These change the phone the game believes it runs on, or the program: it starts again. */
const AGAIN = ['maker', 'screen', 'midlet']
const LOST = 'The game goes back to its first screen. What you did since its last save is lost; saved moments stay.'
async function change(k, v) {
  if (AGAIN.includes(k) && player && !player.over && String(cfg[k]) !== String(v) && !await ask({ title: 'Start the game again?', text: `This change needs it. ${LOST}`, yes: 'Start again' })) return
  conf.set(k, v); apply(k); fill()
}
function apply(k) {
  if (k === 'volume') { E.volume(cfg.volume); loud() }
  if (k === 'keypad') keypad()
  if (k === 'fit') layout()
  if (k === 'tick') tick()
  if (k === 'dead' || k === 'diagonals') hooks.pads?.()
  if (k === 'stats') stats(null)
  if (!player) return
  if (['look', 'strength', 'tier'].includes(k)) player.look({ [k]: cfg[k] })
  if (['speed', 'frameMs', 'background', 'swift'].includes(k)) player.tune({ [k]: cfg[k] })
  // It shows its first frame before the open settings hold it.
  if (AGAIN.includes(k)) {
    clearAuto().then(() => { wait('starting'); return run() }).then(() => drawn(player)).then(() => { if (player && !player.over) player.pause(!panelEl.hidden) })
  }
}
const pick = (key, options, label) => h('fieldset', null, h('legend', null, label), h('div.pick', { role: 'group' }, options.map(([v, l]) => h('button.key', { type: 'button', 'aria-pressed': String(String(cfg[key]) === String(v)), 'data-f': key + v, onclick: () => change(key, typeof conf.DEFAULTS[key] === 'number' ? +v : v) }, l))))
const toggle = (key, name) => h('button.toggle', { type: 'button', role: 'switch', 'aria-checked': String(!!cfg[key]), 'data-f': key, onclick: () => change(key, !cfg[key]) }, name, h('i'))
const slide = (key, name, min, max, stepBy, show) => {
  const out = h('output', null, show(cfg[key]))
  return h('fieldset', null, h('legend', null, name, out), h('input', { type: 'range', min, max, step: stepBy, value: cfg[key], 'aria-label': name, 'data-f': key, oninput: (e) => { conf.set(key, +e.target.value); out.textContent = show(cfg[key]); apply(key) } }))
}
/** The rarer settings of a group, behind "More" at its end; it stays open while the panel is redrawn. */
const rarer = (group, ...kids) => {
  kids = kids.filter(Boolean)
  if (!kids.length) return null
  const d = h('details.more', { ontoggle: () => { if (d.open) more.add(group); else more.delete(group) } }, h('summary', { 'data-f': 'more' + group }, 'More'), h('div.more-in', null, ...kids))
  d.open = more.has(group)
  return d
}
/** The screen's size: chosen first, then used, because the game starts again and a controller goes through the list one by one. */
function screens() {
  const use = h('button.key', { type: 'button', hidden: true, 'data-f': 'resize', onclick: () => change('screen', list.value) }, 'Start again at this size')
  const list = sizeList({ first: [['auto', `Automatic, ${shown(fitted)}`]], value: cfg.screen, label: 'Screen size', id: 'screen', change: (v) => { use.hidden = v === cfg.screen } })
  return h('fieldset.sized', null, h('legend', null, 'Screen size'), list.el, use)
}
const alone = () => h('button.toggle', { type: 'button', role: 'switch', 'aria-checked': String(conf.alone()), 'data-f': 'alone', onclick: async () => {
  if (conf.alone() && conf.differs() && !await ask({ title: 'Use the shared settings?', text: 'What you chose for this game alone is forgotten. It then looks, sounds and plays as you set it for all games.', yes: 'Use shared' })) return
  conf.keepAlone(!conf.alone()); for (const k of ['look', 'strength', 'tier', 'volume', 'keypad', 'fit', 'dead', 'stats']) apply(k); fill()
} }, 'Only for this game', h('i'))
const TABS = {
  Picture: () => [
    pick('look', [['detail', 'Detail'], ['crisp', 'Smooth'], ['pixels', 'Pixels'], ['lcd', 'LCD']], 'Look'),
    h('p.aside', null, { detail: player?.info.graphics && player.info.graphics !== 'webgpu' ? 'Needs WebGPU, which this browser does not offer. Smooth stands in for it.' : 'Redrawn at four times the size, with edges and texture.', crisp: 'Scaled without inventing anything.', pixels: 'The exact pixels the game drew, as squares.', lcd: 'The stripes and grid of a phone screen, seen close up.' }[cfg.look]),
    pick('fit', [['fill', 'Fill'], ['whole', 'Whole pixels'], ['half', 'Small']], 'Size'),
    h('p.aside', null, cfg.fit === 'half' ? 'Smaller than the room allows, with ground all round.' : fitNote),
    alone(),
    rarer('Picture',
      cfg.look === 'detail' && slide('strength', 'Amount', 0, 1, .05, (v) => Math.round(v * 100) + '%'),
      cfg.look === 'detail' && pick('tier', [['auto', 'Automatic'], ['high', 'Large'], ['fast', 'Small']], 'Network'),
      cfg.look === 'detail' && h('p.aside', null, player?.info.using === 'off' ? 'Off for now: this device cannot keep up with it.' : player?.info.using ? `Using the ${player.info.using === 'high' ? 'large' : 'small'} one.` : 'Automatic takes the large one if this device keeps up.'),
      cfg.look !== 'pixels' && h('fieldset', null, h('legend', null, 'Compare with the original'), h('input', { type: 'range', min: 0, max: 1, step: .005, value: split, 'aria-label': 'Compare with the original', 'data-f': 'split', oninput: (e) => { split = +e.target.value; player?.look({ split }) } })),
      cfg.look !== 'pixels' && h('p.aside', null, 'Left of the line, the pixels the game drew.'),
      toggle('stats', 'Show frame rate')),
  ],
  Game: () => [
    suite.length > 1 && pick('midlet', suite.map(([n, what], i) => [i ? n : 0, what.split(',')[0].trim() || `Program ${n}`]), 'Program'),
    suite.length > 1 && h('p.aside', null, 'This file holds more than one. The game starts again.'),
    pick('speed', [[0.5, 'Half'], [1, 'Normal'], [2, 'Double'], [4, '4×']], 'Speed'),
    pick('maker', [[0, 'Automatic'], [4, 'Nokia'], [1, 'Siemens'], [2, 'Motorola']], 'Phone'),
    h('p.aside', null, 'Whose keys the game expects. Try another if the arrows or soft keys do nothing. The game starts again.'),
    screens(),
    h('p.aside', null, 'Automatic is the size this game was made for.'),
    h('button.key', { type: 'button', 'data-f': 'over', onclick: async () => { if (await ask({ title: 'Start over?', text: LOST, yes: 'Start over', grave: true })) { panel(false); restart() } } }, 'Start over'),
    rarer('Game',
      pick('frameMs', [[0, 'Automatic'], [16, '60'], [33, '30'], [50, '20'], [66, '15']], 'Frames a second'),
      h('p.aside', null, 'Fewer for games that run too fast.'),
      pick('maker', [[3, 'Older Motorola']], 'Other phones'),
      toggle('swift', 'Use the whole processor'),
      toggle('background', 'Run on when the page is hidden')),
  ],
  Saves: () => {
    const box = h('ul.moments'); moments(box)
    return [h('div.row2', null, h('button.key.lit', { type: 'button', 'data-f': 'keep', onclick: keep }, 'Save this moment')),
      h('p.aside', null, 'The game keeps its own saves without this. B saves a moment, L goes back to the latest.'), box]
  },
  Controls: () => {
    const pad = navigator.getGamepads?.().find(Boolean)
    const cell = (map, name, one) => {
      const has = inputs(map, name)
      return h('td', null, h('button', { type: 'button', className: 'key bind', 'data-f': map + name, 'aria-label': `${one} for ${LABEL[name]}: ${has.join(', ') || 'none'}`, onclick: () => rebind(map, name) }, has.join(', ') || 'None'))
    }
    return [
      coarse.matches && navigator.vibrate && pick('tick', [[0, 'Off'], [12, 'Light'], [25, 'Strong']], 'Vibrate when a key is pressed'),
      pick('keypad', [['all', 'All'], ['few', 'Without digits'], ['none', 'None']], 'Keypad on the screen'),
      h('p.aside', null, pad ? `Controller: ${pad.id.replace(/\s*\(.*/, '')}` : 'No controller found. Connect one and press a button on it.'),
      pick('diagonals', [['arrows', 'Two arrows'], ['numbers', '1 3 7 9'], ['off', 'None']], 'Diagonals'),
      toggle('rumble', coarse.matches ? 'Vibrate when the game does' : 'Rumble the controller when the game vibrates'),
      h('table.map', null, h('thead', null, h('tr', null, h('th', null, 'Phone key'), h('th', null, 'Keyboard'), h('th', null, 'Controller'))),
        h('tbody', null, KEYS.map(([n, , l]) => h('tr', null, h('th', null, l), cell('keyboard', n, 'Key'), cell('pad', n, 'Button'))))),
      h('p.aside', null, 'Choose a key or button to change it.'),
      h('button.key', { type: 'button', 'data-f': 'reset', onclick: async () => {
        if (!await ask({ title: 'Reset the controls?', text: `The keyboard and the controller go back to the keys they came with, for ${conf.alone() ? 'this game' : 'every game'}.`, yes: 'Reset', grave: true })) return
        conf.set('keyboard', conf.DEFAULTS.keyboard); change('pad', conf.DEFAULTS.pad)
      } }, 'Reset controls'),
      alone(),
      rarer('Controls', slide('dead', 'Stick travel before it counts', .1, .8, .05, (v) => Math.round(v * 100) + '%')),
    ]
  },
  Sound: () => {
    const out = h('output', null, Math.round(cfg.volume * 100) + '%')
    return [h('fieldset', null, h('legend', null, 'Volume ', out), h('input', { type: 'range', min: 0, max: 1, step: .05, value: cfg.volume, 'aria-label': 'Volume', 'data-f': 'volume', oninput: (e) => { conf.set('volume', +e.target.value); out.textContent = Math.round(cfg.volume * 100) + '%'; apply('volume') } })), alone()]
  },
}
function fill() {
  const f = document.activeElement?.dataset?.f, top = panelEl.scrollTop
  panelEl.replaceChildren(
    h('div.tabs', { role: 'tablist', 'aria-label': 'Settings' }, Object.keys(TABS).map((t) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(t === tab), 'data-f': 'tab' + t, onclick: () => step(t) }, t))),
    h('div.tab', { role: 'tabpanel', 'aria-label': tab }, ...TABS[tab]().filter(Boolean)),
    h('button.key.done', { type: 'button', onclick: () => panel(false) }, 'Back to the game'))
  if (f) panelEl.querySelector(`[data-f="${f}"]`)?.focus()
  panelEl.scrollTop = top
}
function step(t) {
  const names = Object.keys(TABS)
  tab = typeof t === 'number' ? names[(names.indexOf(tab) + t + names.length) % names.length] : t
  fill(); panelEl.scrollTop = 0
  panelEl.querySelector('[aria-selected=true]').focus()
}
const padId = () => navigator.getGamepads?.().find(Boolean)?.id
const called = (map, input) => (map === 'pad' ? E.inputName(input, padId()) : codeName(input))
/** What works a phone key now, by the names on it. */
const inputs = (map, name) => Object.keys(cfg[map]).filter((c) => cfg[map][c] === name).map((c) => called(map, c))
/** A phone key in a sentence. */
const spoken = (name) => (LABEL[name].length === 1 ? `the ${LABEL[name]} key` : LABEL[name])
/** Asks for another key or button for a phone key. One that has a job already changes it only after a question. */
async function rebind(map, name) {
  const has = inputs(map, name), what = map === 'pad' ? 'button' : 'key'
  const input = await catchKey({
    map, title: `Press a ${what} for ${spoken(name)}`, clear: !!has.length,
    text: [map === 'pad' && !padId() && 'Connect a controller first, then press a button on it.', has.length ? `Now: ${has.join(', ')}. The new ${what} takes ${has.length === 1 ? 'its' : 'their'} place.` : `No ${what} works it now.`],
  })
  if (!input) return
  const was = cfg[map][input]
  if (was && was !== name && !await ask({ title: `Use ${called(map, input)} for ${spoken(name)}?`, text: `It works ${spoken(was)} now${inputs(map, was).length === 1 ? `, which is then left without a ${what}` : ''}.`, yes: 'Use it' })) return
  const next = Object.fromEntries(Object.entries(cfg[map]).filter(([, n]) => n !== name))
  if (input !== 'clear') next[input] = name
  conf.set(map, next); fill()
}
async function moments(box) {
  const all = (await store.under('states', game.id + '/').catch(() => [])).reverse()
  if (!all.length) { box.replaceChildren(h('li.none', null, 'No moments yet.')); return }
  box.replaceChildren(...all.map(([k, s]) => h('li', null,
    h('button.moment', { type: 'button', onclick: async () => { if (s.build !== await E.buildId() || !player || player.over || await ask({ title: 'Go back to this moment?', text: 'Where you are now is lost, unless you save it first.', yes: 'Go back' })) goTo(s) } }, h('img', { src: URL.createObjectURL(s.thumb), alt: '' }), h('span', null, h('b', null, s.auto ? 'Where you left off' : 'Saved moment'), h('small', null, new Date(s.when).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })))),
    h('button.key.small', { type: 'button', 'aria-label': 'Delete this moment', onclick: async () => { if (await ask({ title: 'Delete this moment?', text: 'It cannot be brought back. The game’s own saves stay.', yes: 'Delete', grave: true })) { await store.del('states', k); fill() } } }, 'Delete'))))
}

// ---------------------------------------------------------------- keyboard and controllers
/** A key while the game is open; true when it was used here. */
export function key(e) {
  if (!isOpen) return true
  if (e.code === 'Escape') { e.preventDefault(); panel(panelEl.hidden); showBar(); return true }
  if (e.code === 'Tab') {
    showBar()
    // From the game, Tab goes into the bar: its first button, or with Shift its last.
    const bar = $('.bar', root)
    if (!bar.contains(e.target) && panelEl.hidden && !e.target.closest?.('.wait, .sill-mark, .ps')) {
      e.preventDefault()
      const all = $$('button', bar).filter((b) => !b.hidden && b.getClientRects().length)
      const to = e.shiftKey ? all.at(-1) : all[0]
      to?.focus()
      return true
    }
  }
  if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return true
  if (!panelEl.hidden || e.target.closest?.('input')) return true
  // A focused button in the bar takes Enter and Space; everything else goes to the game.
  if (e.target.closest?.('.bar button, .wait button, .sill-mark button') && (e.code === 'Enter' || e.code === 'Space' || e.code === 'Tab')) return true
  if (e.code === 'Tab') return true
  const p = player
  if (p?.info.typing && (e.key.length === 1 || e.key === 'Backspace')) { e.preventDefault(); p.type(e.key === 'Backspace' ? '\b' : e.key); return true }
  const k = cfg.keyboard[e.code]
  if (k) { e.preventDefault(); if (!e.repeat) { light(k, true); p?.press(k, e.code, true) } return true }
  if (e.code === 'KeyF') full()
  if (e.code === 'KeyP') $('#pause').click()
  if (e.code === 'KeyM') $('#loud').click()
  if (e.code === 'KeyK') $('#keyset').click()
  if (e.code === 'KeyB' && !e.repeat) keep()
  if (e.code === 'KeyL' && !e.repeat) lastMoment(false).then((s) => s ? goTo(s) : say('No saved moment yet. B saves one.'))
  return true
}
export function keyup(e) { const k = cfg.keyboard[e.code]; if (k) { light(k, false); player?.press(k, e.code, false) } }
export function blur() { player?.presser.clear(); for (const k of $$('.on', root)) k.classList.remove('on') }
const DIAG = { 'up-left': '1', 'up-right': '3', 'down-left': '7', 'down-right': '9' }
let again
export function pad(input, down, padObj, held, repeated) {
  if (!isOpen) return
  if (down && (input === 'b16' || (held.has('b8') && held.has('b9')))) { player?.presser.clear(); panel(panelEl.hidden); return }
  if (!panelEl.hidden || root.querySelector('.wait:not(.gone) button')) {
    clearTimeout(again)
    if (!down) return
    const scope = !panelEl.hidden ? panelEl : $('#wait')
    const dir = { b12: -1, b13: 1, b14: -1, b15: 1, 'l-up': -1, 'l-down': 1, 'l-left': -1, 'l-right': 1 }[input]
    if (input === 'b1') { if (!panelEl.hidden) panel(false); else return 'leave' }
    // A held direction repeats. On a slider, left and right move it.
    const at = document.activeElement
    if (dir && at.type === 'range' && /b14|b15|left|right/.test(input)) { at[dir > 0 ? 'stepUp' : 'stepDown'](); at.dispatchEvent(new Event('input')) }
    else if (dir && at.matches('select') && /b14|b15|left|right/.test(input)) turnList(at, dir)
    else if (dir) { const all = $$('button, input, select, summary', scope).filter((x) => x.checkVisibility()), i = all.indexOf(at); all[(i + dir + all.length) % all.length]?.focus() }
    if (dir) again = setTimeout(() => { if (held.has(input) && !asking()) pad(input, true, padObj, held, true) }, repeated ? 110 : 420)
    if (input === 'b0') document.activeElement?.click()
    if (input === 'b4' || input === 'b5') step(input === 'b4' ? -1 : 1)
    return
  }
  if (down && !padded && coarse.matches) { padded = true; layout() }
  const p = player, k = cfg.pad[input]
  if (!p || !k) return
  const dirs = ['up', 'down', 'left', 'right']
  if (cfg.diagonals !== 'numbers' || !dirs.includes(k)) { light(k, down); p.press(k, input, down); return }
  const on = dirs.filter((d) => [...held].some((i) => cfg.pad[i] === d)), v = on.find((d) => d === 'up' || d === 'down'), s = on.find((d) => d === 'left' || d === 'right')
  const corner = v && s ? DIAG[`${v}-${s}`] : null
  for (const c of Object.values(DIAG)) p.press(c, 'corner', c === corner)
  for (const d of dirs) p.press(d, 'pad', !corner && on.includes(d))
}

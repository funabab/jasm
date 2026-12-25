// The one dialog of the page (#ask in components/Sheets.astro): a question before something that
// cannot be taken back, a word about something that went wrong, and "press a key". One at a time;
// a second waits for the first. While it is open it has every key and every button of a controller.
//   if (await ask({ title, text, yes: 'Delete', grave: true })) …
//   await tell({ title, text })
//   const v = await form({ title, body, acts })                                      a step with parts of its own
//   const code = await press({ map: 'keyboard', title, text, clear: true })   a code, 'clear' or null
import { $, $$, h, reduced } from './ui.js'
import { dissolve } from '../../js/dither.js'

const el = $('#ask'), SECONDS = 10
let line = Promise.resolve(), now = null
export const asking = () => !!now

function open(role, { title, text, body, acts, map, answer, wait, begun }) {
  const turn = line.then(() => new Promise((done) => {
    let timer = 0, s = SECONDS
    now = { map, answer, end(v) { now = null; clearInterval(timer); el.close(); done(v) } }
    const left = map === 'pad' && h('p.left')
    el.setAttribute('role', role)
    el.replaceChildren(h('div.ask-in', null,
      h('h2', { id: 'ask-title', tabindex: '-1' }, title),
      h('div.ask-text', { id: 'ask-text' }, [text].flat().map((t) => t && h('p', null, t)), body, left),
      h('div.ask-acts', null, acts.map(([label, value, face]) => h('button.key' + (face ? '.' + face : ''), { type: 'button', disabled: !!wait && face === 'lit', onclick: () => now?.end(typeof value === 'function' ? value() : value) }, h('span', null, label))))))
    // With a controller alone every button is an answer, so this one goes by itself.
    if (left) {
      const count = () => { left.textContent = `Closes in ${s} ${s === 1 ? 'second' : 'seconds'}.` }
      count(); timer = setInterval(() => { if (--s) count(); else now?.end(null) }, 1000)
    }
    el.showModal(); dissolve(el, true, reduced.matches ? 0 : 200)
    // The choice that changes nothing comes first to the hand.
    $(map ? 'h2' : '.ask-acts button', el).focus()
    begun?.()
  }))
  line = turn.catch(() => {})
  return turn
}
/** A question; true only when its `yes` was chosen. `grave`: what goes is gone. */
export const ask = ({ title, text, yes, no = 'Cancel', grave }) => open('alertdialog', { title, text, acts: [[no, false], [yes, true, grave ? 'grave' : 'lit']], answer: false })
/** Something to know, with nothing to choose. */
export const tell = ({ title, text }) => open('alertdialog', { title, text, acts: [['OK', null, 'lit']], answer: null })
/**
 * A step with parts of its own (`body`); an act's value may be a function, asked when it is chosen.
 * The promise it answers has `end(v)` to close it from outside and, with `wait`, `ready()`: until
 * then the lit act is out of reach.
 */
export function form({ title, body, acts, wait }) {
  let mine = null, early, ready = !wait
  const p = open('dialog', { title, body, acts, answer: null, wait, begun() { mine = now; if (early) mine.end(early[0]); else if (ready) p.ready() } })
  p.end = (v) => { if (mine) { if (now === mine) mine.end(v) } else early = [v] }
  p.ready = () => { ready = true; if (mine && now === mine) for (const b of $$('.ask-acts button', el)) b.disabled = false }
  return p
}
/** Waits for a key (`map` is 'keyboard') or a controller's button ('pad'). */
export const press = ({ map, title, text, clear }) => open('dialog', { map, title, text, acts: [['Cancel', null], clear && ['Clear', 'clear']].filter(Boolean), answer: null })

// However it is closed there is an answer: Escape, the way back on a phone, a press beside it. The
// event comes late, when the next question may be open already.
el.addEventListener('close', () => { if (!el.open) now?.end(now.answer) })
el.addEventListener('click', (e) => { if (e.target === el) now?.end(now.answer) })
// Before anything else on the page hears it.
addEventListener('keydown', (e) => {
  if (!now) return
  e.stopImmediatePropagation()
  if (e.code === 'Escape') { e.preventDefault(); now.end(now.answer); return }
  // A key still down from before is no answer.
  if (now.map !== 'keyboard') { if (e.repeat && /^(Numpad)?Enter$|^Space$/.test(e.code)) e.preventDefault(); return }
  // The browser's own shortcuts go on working.
  if (e.metaKey || !e.code || e.repeat || /^(Meta|OS)/.test(e.code)) return
  e.preventDefault(); now.end(/^(Delete|Backspace)$/.test(e.code) ? 'clear' : e.code)
}, true)
/** A controller moves a list by one: it cannot open it. */
export function turnList(list, by) { const i = list.selectedIndex + by; if (i < 0 || i >= list.length) return; list.selectedIndex = i; list.dispatchEvent(new Event('change')) }
/** A controller's button; true when the dialog had it. */
export function pad(input, down) {
  if (!now) return false
  if (!down) return true
  if (now.map === 'pad') now.end(input)
  else if (input === 'b1') now.end(now.answer)
  else if (input === 'b0') document.activeElement?.closest('#ask button')?.click()
  else if (/^b1[45]$|^l-(left|right)$/.test(input) && document.activeElement?.matches('#ask select')) turnList(document.activeElement, /b14|left/.test(input) ? -1 : 1)
  else if (/^b1[2-5]$|^l-/.test(input)) { const all = $$('button:not(:disabled), select, input', el).filter((x) => x.checkVisibility()), by = /b12|b14|up|left/.test(input) ? -1 : 1; all[(all.indexOf(document.activeElement) + by + all.length) % all.length]?.focus() }
  return true
}

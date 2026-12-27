// Notes on games made by the page itself: for any game from any source, the moment most worth
// showing on its sign and the presses that lead there, found once by finder-worker.js and kept in
// this browser. A note is `{ kind, until, keys, rate }`: kind is play, moving (an intro or a moving
// title) or title; `{ kind: null }` means nothing better than the painted sign.
import * as keep from './keep.js'
import * as sources from './sources/index.js'
import { load, loaded } from './core.js'
import { sizeFor } from './sizing.js'

const V = 16 // a new version of the finder looks again
// Most of the wait is for the Internet Archive, so more games are on their way than run at once.
const HANDS = navigator.hardwareConcurrency > 4 && !matchMedia('(pointer: coarse)').matches ? 2 : 1, FETCHES = 5
const waiting = [], line = [], asked = new Map()
let busy = 0, running = 0

/** The note kept for a game: `{ kind, until, keys, rate, png }`, or undefined when nobody looked yet. */
export async function kept(g) {
  const n = await keep.pictures.read(g.id)
  return n?.v === V && (n.turn ?? '') === (g.turn ?? '') ? n : undefined
}
/**
 * The game's note, found now if it was not kept. Those asked for last come first; a `signal` calls
 * one off while it waits. A `jar` already at hand saves fetching it again.
 */
export function find(g, { signal, jar, debug } = {}) {
  if (asked.has(g.id)) return asked.get(g.id)
  const p = kept(g).then((had) => had ?? new Promise((ok, no) => {
    const job = { g, jar, debug, signal, ok, no }
    signal?.addEventListener('abort', () => { const i = waiting.indexOf(job); if (i >= 0) { waiting.splice(i, 1); no(signal.reason) } }, { once: true })
    waiting.push(job); turn()
  }))
  asked.set(g.id, p)
  p.catch(() => {}).finally(() => asked.delete(g.id))
  return p
}
async function turn() {
  if (busy >= FETCHES || !waiting.length) return
  const { g, jar: given, debug, signal, ok, no } = waiting.pop()
  busy++
  try {
    const [jar, attrs] = await Promise.all([given ?? keep.fetched(g), sources.attrs(g), load(() => fetch(new URL('../bin/jasm.wasm', import.meta.url)))])
    if (running >= HANDS) await new Promise((go) => line.push(go)); else running++
    let out
    try {
      signal?.throwIfAborted()
      const [width, height] = (await sizeFor(g, jar, attrs)).split('x').map(Number)
      out = await work({ core: loaded(), jar, attrs, width, height, still: g.still || undefined, turn: g.turn, debug })
    } finally { if (line.length) line.pop()(); else running-- }
    const note = { v: V, ...(out.note ?? { kind: null }), png: out.png ?? null, turn: g.turn, ms: out.ms, log: out.log, fault: out.fault || undefined }
    if (debug) note.screens = out.screens
    keep.pictures.write(g.id, note).catch(() => {})
    ok(note)
  } catch (e) { no(e) }
  busy--; turn()
}
/** One game in a worker of its own, ended afterwards so that its memory goes at once. */
function work(job) {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./finder-worker.js', import.meta.url), { type: 'module' })
    const end = () => w.terminate()
    w.onmessage = ({ data }) => { end(); if (data.error) no(new Error(data.error)); else ok(data) }
    w.onerror = (e) => { end(); no(new Error(e.message)) }
    w.postMessage(job)
  })
}

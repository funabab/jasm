/** `h('button.act', { onclick }, 'Text', node)` makes an element. */
export function h(tag, props, ...kids) {
  const [name, ...classes] = tag.split('.');
  const e = document.createElement(name);
  if (classes.length) e.className = classes.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null) continue;
    if (k in e && !k.startsWith('aria')) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x !== undefined && x !== null && x !== false));
  return e;
}
export const $ = (id) => document.getElementById(id);
export const kb = (n) => (n >= 1e6 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  s.setAttribute('class', 'i'); u.setAttribute('href', '#i-' + name); s.append(u);
  return s;
}
export const reicon = (el, name) => el.querySelector('use').setAttribute('href', '#i-' + name);

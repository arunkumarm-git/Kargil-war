/* Writes to the page only when a value has changed. The heads-up display is refreshed every frame, and
   each needless write makes the browser lay the page out again. */
export function writer(root, ids) {
  const els = {};
  for (const id of ids) els[id] = root.id === id ? root : root.querySelector(`#${id}`);
  const last = new Map();
  const changed = (key, value) => {
    if (last.get(key) === value) return false;
    last.set(key, value);
    return true;
  };
  return {
    els,
    text(id, value) {
      if (changed(`${id}|text`, value)) els[id].textContent = value;
    },
    html(id, value) {
      if (changed(`${id}|html`, value)) els[id].innerHTML = value;
    },
    style(id, property, value) {
      if (changed(`${id}|${property}`, value)) els[id].style.setProperty(property, value);
    },
    toggle(id, name, on) {
      if (changed(`${id}.${name}`, !!on)) els[id].classList.toggle(name, !!on);
    },
    show(id, visible) {
      this.toggle(id, 'hidden', !visible);
    },
  };
}

export const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const KEYS = /\[(hold )?((?:[A-Z\d]|LMB|RMB|SPACE|Shift)(?:[/+][A-Z\d])*)\]/gi;

/* Text with its keys, such as [E] or [Hold E], drawn as key caps. */
export const withKeys = (text) => escapeHtml(text).replace(KEYS, (_, hold, keys) =>
  `${hold ? 'Hold ' : ''}${keys.split(/[/+]/).map((k) => `<kbd>${k === 'SPACE' ? 'Space' : k}</kbd>`).join('')}`);

const said = new WeakMap();

/* Writes text with key caps into an element. Returns false when it already said that. */
export function say(el, text) {
  if (said.get(el) === text) return false;
  said.set(el, text);
  el.innerHTML = withKeys(text);
  return true;
}

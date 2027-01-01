/* A page of Thapa's notebook beside the picture in a cutscene. Lines are written on it while it is open.
   In the last chapter the player writes in the same book (notebook-memorial.js). */
export class NotebookCard {
  constructor(mountEl, audio) {
    this.audio = audio;
    this.el = document.createElement('div');
    this.el.id = 'notebook-card';
    this.el.className = 'hidden';
    mountEl.appendChild(this.el);
  }

  /* lines: [[name, note]] already on the page. */
  open(title, lines = []) {
    this.written = 0;
    this.el.innerHTML = `<div class="nb-title">${title}</div>`;
    for (const [name, note] of lines) this._add(name, note, 'is-existing');
    this.el.classList.remove('hidden');
  }

  write(name, note = '') {
    this._add(name, note, 'is-new');
    this.audio.play('penWrite');
  }

  _add(name, note, kind) {
    this.el.insertAdjacentHTML('beforeend', `<div class="nb-line ${kind}"><span>${name}</span><span class="nb-note">${note}</span></div>`);
  }

  /* For a shot's onUpdate: writes line i of `lines` once t has passed at + i * every seconds. */
  writeOver(lines, t, at = 0.8, every = 1.4) {
    while (this.written < lines.length && t > at + this.written * every) this.write(...lines[this.written++]);
  }

  /* A ten-rupee note, put between the pages. */
  tuckNote() {
    this.el.insertAdjacentHTML('beforeend', '<div class="nb-rupees"><span>10</span> TEN RUPEES</div>');
  }

  close() {
    this.el.classList.add('hidden');
  }

  dispose() {
    this.el.remove();
  }
}

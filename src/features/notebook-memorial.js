/* Thapa's notebook and the memorial screen (epilogue, 26 July 1999).
   - The names he wrote himself in Chapters 2, 5 and 6 are already in the book.
   - The player adds the two he could not write: Imran's, and his own.
   - Then the quiet memorial screen, and from there the roll of honour with all 674 names. */
import { RollOfHonourOverlay } from './roll-of-honour.js';

export class NotebookMemorialFeature {
  constructor(mountEl, audio, { onEntryWritten = null, onMemorialShown = null, onReturnMenu = null, onReplay = null } = {}) {
    this.mountEl = mountEl;
    this.audio = audio;
    this.onEntryWritten = onEntryWritten;
    this.onMemorialShown = onMemorialShown;
    this.onReturnMenu = onReturnMenu;
    this.onReplay = onReplay;

    this.notebookEl = null;
    this.memorialEl = null;
    this.honour = new RollOfHonourOverlay(this.mountEl, this.audio);
    this.step = 0;
    this.isOpen = false;
    this.inMemorial = false;

    this._existingEntries = [ // In Thapa's hand
      { name: 'The crew of the Mi-17', note: 'Four men · Tololing, 28 May' },
      { name: 'Nk R. Negi', note: 'Uttarkashi · Tiger Hill, 4 July · The rope held.' },
      { name: 'Sep H. Rawat', note: 'Pauri, Garhwal · Point 4875, 7 July · He did not leave his place.' },
    ];
    this._newEntries = [
      { name: 'Imran', note: 'Malerkotla, Punjab · Tiger Hill, 4 July · He could see the flag.' },
      { name: 'Havildar Thapa', note: 'Point 4875, 7 July · He was not alone.' },
    ];

    this._onKeyDown = (e) => {
      if (!this.isOpen || this.inMemorial) return;
      if (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        this._advance();
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  openNotebook() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.step = 0;
    document.exitPointerLock?.();

    this.notebookEl = document.createElement('div');
    this.notebookEl.id = 'notebook-overlay';
    this.notebookEl.innerHTML = `
      <div class="nb-book">
        <div class="nb-kicker">Havildar Thapa’s notebook · 26 July 1999</div>
        <div class="nb-title">May to July 1999</div>
        <div class="nb-pages" id="nb-pages"></div>
        <div class="nb-actions">
          <span class="nb-hint" id="nb-hint">[E] Write</span>
          <button type="button" class="nb-btn" id="nb-btn">Write Name</button>
        </div>
      </div>
    `;
    this.mountEl.appendChild(this.notebookEl);
    this._renderPages();

    const btn = this.notebookEl.querySelector('#nb-btn');
    btn.onclick = () => this._advance();
  }

  _renderPages() {
    if (!this.notebookEl) return;
    const pages = this.notebookEl.querySelector('#nb-pages');
    const hint = this.notebookEl.querySelector('#nb-hint');
    const btn = this.notebookEl.querySelector('#nb-btn');

    let html = '';
    for (const e of this._existingEntries) {
      html += `<div class="nb-line is-existing"><span>${e.name}</span><span class="nb-note">${e.note}</span></div>`;
    }
    this._newEntries.forEach((e, idx) => {
      if (idx < this.step) {
        html += `<div class="nb-line is-new"><span>${e.name}</span><span class="nb-note">${e.note}</span></div>`;
      } else {
        html += '<div class="nb-line is-blank"></div>';
      }
    });
    html += '<div class="nb-rupees"><span>10</span> TEN RUPEES</div>'; // Still between the pages
    pages.innerHTML = html;

    if (this.step < this._newEntries.length) {
      hint.textContent = this.step === 0 ? '[E] Thapa could not write this one' : '[E] And his own';
      btn.textContent = this.step === 0 ? 'Write Imran’s name' : 'Write Thapa’s name';
    } else {
      hint.textContent = 'The pages after this one are empty. Let us keep them empty.';
      btn.textContent = 'Close the notebook';
    }
  }

  _advance() {
    if (this.step < this._newEntries.length) {
      const entry = this._newEntries[this.step];
      this.step += 1;
      if (this.audio) this.audio.play('penWrite');
      this._renderPages();
      if (this.onEntryWritten) this.onEntryWritten(entry, this.step);
    } else {
      this.showMemorial();
    }
  }

  showMemorial() {
    if (this.inMemorial) return;
    this.inMemorial = true;
    if (this.notebookEl && this.notebookEl.parentNode) {
      this.notebookEl.parentNode.removeChild(this.notebookEl);
      this.notebookEl = null;
    }

    if (this.audio) {
      this.audio.play('memorialChord');
      this.audio.setEndingMusic?.(true);
    }
    if (this.onMemorialShown) this.onMemorialShown();

    const motesHtml = Array.from({ length: 18 }, (_, i) => {
      const left = (i * 5.7 + 3) % 98;
      const delay = (i * 0.85).toFixed(2);
      const dur = (11 + (i % 5) * 2.4).toFixed(1);
      return `<span class="mem-mote" style="left:${left}%;animation-delay:${delay}s;animation-duration:${dur}s"></span>`;
    }).join('');

    this.memorialEl = document.createElement('div');
    this.memorialEl.id = 'memorial-screen';
    this.memorialEl.innerHTML = `
      <div class="mem-motes">${motesHtml}</div>
      <div class="mem-diya" aria-hidden="true"></div>
      <div class="mem-date">26 July 1999 · Vijay Diwas</div>
      <h1 class="mem-title">In Memory of Kargil</h1>
      <div class="mem-names">
        <span>Naik R. Negi · Tiger Hill</span>
        <span>Imran · Tiger Hill</span>
        <span>Sepoy H. Rawat · Point 4875</span>
        <span>Havildar Thapa · Point 4875</span>
      </div>
      <p class="mem-quote">
        The wedding was over when Arjun reached home, and Priya had kept a plate of sweets for him. Naik Joseph can walk again. Lieutenant Rao took the rope to Uttarkashi and gave it to Negi’s mother. She cuts grass on a cliff there.
      </p>
      <div class="mem-tribute">
        The four names above are invented. These are not: <strong>674 soldiers</strong> of <strong>Operation Vijay (1999)</strong> are listed on the National War Memorial in New Delhi. Another memorial stands in Dras, at the foot of Tololing. Thank you for giving your today for our tomorrow.<br>
        <em>Roll of Honour from nationalwarmemorial.gov.in. Arjun, Thapa, Rao, Joseph, Imran, Negi, Rawat and Priya are fictional.</em><br>
        <span style="opacity:.78;font-size:11px;letter-spacing:.06em;">♪ Vande Mataram — Raag Desh instrumental</span>
      </div>
      <div class="mem-actions">
        <button type="button" class="nb-btn" id="mem-honour-btn">Read the 674 names</button>
        <button type="button" class="ghost-btn" id="mem-menu-btn">Back to the chapters</button>
        <button type="button" class="ghost-btn" id="mem-replay-btn">Play the epilogue again</button>
      </div>
    `;
    this.mountEl.appendChild(this.memorialEl);

    this.memorialEl.querySelector('#mem-honour-btn').onclick = () => this.honour.open();
    this.memorialEl.querySelector('#mem-menu-btn').onclick = () => this.onReturnMenu && this.onReturnMenu();
    this.memorialEl.querySelector('#mem-replay-btn').onclick = () => this.onReplay && this.onReplay();
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    if (this.audio) this.audio.setEndingMusic?.(false);
    if (this.honour) this.honour.dispose();
    if (this.notebookEl && this.notebookEl.parentNode) this.notebookEl.parentNode.removeChild(this.notebookEl);
    if (this.memorialEl && this.memorialEl.parentNode) this.memorialEl.parentNode.removeChild(this.memorialEl);
    this.notebookEl = null;
    this.memorialEl = null;
  }
}

/* Interactive Notebook & Quiet Memorial Screen (Epilogue: 26 July 1999).
   - Opens Thapa's cloth notebook showing earlier entries in his hand.
   - Player writes in Imran & Havildar Thapa's names one line at a time (soft penWrite SFX).
   - Transitions gently into the quiet glowing-diya memorial screen (Vijay Diwas),
     with direct entry into the full 674-name Operation Vijay Roll of Honour credits. */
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

    this._existingEntries = [
      { name: 'Naik R. Negi', note: 'Dras Sector · May 1999' },
      { name: 'Sepoy H. Rawat', note: 'Tololing Spur · June 1999' },
    ];
    this._newEntries = [
      { name: 'Imran', note: 'Radio Operator · Tiger Hill, Early July 1999' },
      { name: 'Havildar Thapa', note: 'Point 4875 · July 1999 — “Keep it going.”' },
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
        <div class="nb-kicker">Havildar Thapa’s Cloth Notebook · 26 July 1999</div>
        <div class="nb-title">Names to Remember</div>
        <div class="nb-pages" id="nb-pages"></div>
        <div class="nb-actions">
          <span class="nb-hint" id="nb-hint">Press [E], Space, or click to write the first name</span>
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
        html += `<div class="nb-line is-blank"><span>— blank line —</span><span class="nb-note"></span></div>`;
      }
    });
    html += `<div class="nb-line is-blank"><span>Lt. Sameer Rao · Naik Joseph</span><span class="nb-note">came home</span></div>`;
    html += `<div class="nb-line is-blank"><span>&amp; every soldier of Operation Vijay</span><span class="nb-note">May–July 1999</span></div>`;
    pages.innerHTML = html;

    if (this.step < this._newEntries.length) {
      hint.textContent = `Press [E], Space, or click to write ${this._newEntries[this.step].name}’s name`;
      btn.textContent = this.step === 0 ? 'Write Imran’s Name' : 'Write Thapa’s Name';
    } else {
      hint.textContent = 'Close the notebook when you are ready';
      btn.textContent = 'Close Notebook';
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
        <span>Imran — Tiger Hill</span>
        <span>Havildar Thapa — Point 4875</span>
      </div>
      <p class="mem-quote">
        The wedding was already over when Arjun reached home. His sister’s plate of sweets sat waiting on the veranda beside an open cloth notebook — and two names inked fresh inside.
      </p>
      <div class="mem-tribute">
        In grateful remembrance of all <strong>674 bravehearts</strong> of <strong>Operation Vijay (1999)</strong> inscribed on the National War Memorial — thank you for giving your today for our tomorrow.<br>
        <em>Roll of Honour sourced from nationalwarmemorial.gov.in. Note: Sepoy Arjun Singh, Havildar Thapa, Lt. Sameer Rao, Naik Joseph, Imran, and Priya are fictional story characters.</em><br>
        <span style="opacity:.78;font-size:11px;letter-spacing:.06em;">♪ Vande Mataram — Raag Desh instrumental</span>
      </div>
      <div class="mem-actions">
        <button type="button" class="nb-btn" id="mem-honour-btn">Roll of Honour · Credits (674)</button>
        <button type="button" class="ghost-btn" id="mem-menu-btn">Return to Chapters</button>
        <button type="button" class="ghost-btn" id="mem-replay-btn">Replay Epilogue</button>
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

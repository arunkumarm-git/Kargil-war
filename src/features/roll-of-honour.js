/* Credits & Roll of Honour Overlay — Operation Vijay (1999)
   Lists all 674 bravehearts from assets/data/operation-vijay-honour.json
   (sourced from https://nationalwarmemorial.gov.in/) with gentle auto-scrolling
   cinema credits, pause/speed controls, instant search by name/unit, and closing tribute. */

let cachedHonourPromise = null;

function loadHonourData() {
  if (!cachedHonourPromise) {
    cachedHonourPromise = fetch('assets/data/operation-vijay-honour.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .catch((err) => {
        cachedHonourPromise = null;
        throw err;
      });
  }
  return cachedHonourPromise;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class RollOfHonourOverlay {
  constructor(mountEl, audio = null, { onClose = null } = {}) {
    this.mountEl = mountEl;
    this.audio = audio;
    this.onClose = onClose;

    this.el = null;
    this.scroller = null;
    this.listEl = null;
    this.countEl = null;
    this.pauseBtn = null;
    this.entries = [];
    this.isOpen = false;
    this.autoScroll = true;
    this.hoverPaused = false;
    this.speed = 42; // px/sec (0.75x slow, 1x gentle, 2x brisk)
    this._raf = null;
    this._lastTs = 0;

    this._onKeyDown = (e) => {
      if (!this.isOpen) return;
      if (e.target && e.target.tagName === 'INPUT') {
        if (e.code === 'Escape') {
          e.preventDefault();
          this.close();
        }
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        this.close();
      } else if (e.code === 'Space') {
        e.preventDefault();
        this.togglePause();
      }
    };
  }

  async open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.autoScroll = true;
    this.hoverPaused = false;
    document.exitPointerLock?.();

    if (this.audio) this.audio.play('memorialChord');

    const motesHtml = Array.from({ length: 16 }, (_, i) => {
      const left = (i * 6.3 + 2) % 98;
      const delay = (i * 0.9).toFixed(2);
      const dur = (12 + (i % 5) * 2.3).toFixed(1);
      return `<span class="mem-mote" style="left:${left}%;animation-delay:${delay}s;animation-duration:${dur}s"></span>`;
    }).join('');

    this.el = document.createElement('div');
    this.el.id = 'honour-overlay';
    this.el.innerHTML = `
      <div class="mem-motes" aria-hidden="true">${motesHtml}</div>
      <div class="honour-topbar">
        <div class="honour-brand">
          <span class="honour-diya-mini" aria-hidden="true"></span>
          <span>OPERATION VIJAY · 1999 · ROLL OF HONOUR</span>
        </div>
        <div class="honour-controls">
          <input type="search" id="honour-search" placeholder="Search name, unit, or service no…" autocomplete="off" />
          <button type="button" class="honour-ctl" id="honour-pause-btn">Pause</button>
          <button type="button" class="honour-ctl" id="honour-speed-btn">1x</button>
          <button type="button" class="honour-ctl is-primary" id="honour-close-btn">Close</button>
        </div>
      </div>

      <div class="honour-scroller" id="honour-scroller">
        <div class="honour-inner">
          <div class="honour-header">
            <div class="mem-diya" aria-hidden="true"></div>
            <div class="mem-date">May – July 1999 · Operation Vijay</div>
            <h1 class="honour-title">Roll of Honour</h1>
            <p class="honour-thanks">
              With deepest gratitude and eternal respect, we thank every braveheart of the Indian Armed Forces listed below who laid down their lives during <strong>Operation Vijay (1999)</strong> so that the nation could live in peace.
            </p>
            <div class="honour-source">
              Source: <a href="https://nationalwarmemorial.gov.in/" target="_blank" rel="noopener noreferrer">National War Memorial — nationalwarmemorial.gov.in</a>
              · <span id="honour-count">Loading…</span>
            </div>
            <div class="honour-scroll-cue">Scroll freely · Hover to pause · Press Space to pause/resume · Esc to close</div>
          </div>

          <div class="honour-grid" id="honour-grid"></div>

          <div class="honour-footer">
            <div class="honour-footer-line">“They gave their today for our tomorrow.”</div>
            <div class="honour-footer-sub">
              Forever remembered · Jai Hind.<br>
              Roll of Honour sourced respectfully from
              <a href="https://nationalwarmemorial.gov.in/" target="_blank" rel="noopener noreferrer">https://nationalwarmemorial.gov.in/</a>.<br>
              <em>Game story characters (Sepoy Arjun Singh, Havildar Thapa, Lt. Sameer Rao, Naik Joseph, Imran, and Priya) are fictional; the names inscribed above are real heroes of Operation Vijay.</em>
            </div>
            <button type="button" class="nb-btn" id="honour-footer-close">Return</button>
          </div>
        </div>
      </div>
    `;
    this.mountEl.appendChild(this.el);

    this.scroller = this.el.querySelector('#honour-scroller');
    this.listEl = this.el.querySelector('#honour-grid');
    this.countEl = this.el.querySelector('#honour-count');
    this.pauseBtn = this.el.querySelector('#honour-pause-btn');
    const speedBtn = this.el.querySelector('#honour-speed-btn');
    const searchEl = this.el.querySelector('#honour-search');

    this.pauseBtn.onclick = () => this.togglePause();
    const speeds = [
      { label: '0.6x', px: 26 },
      { label: '1x', px: 42 },
      { label: '2x', px: 90 },
      { label: '3.5x', px: 165 },
    ];
    let spIdx = 1;
    speedBtn.onclick = () => {
      spIdx = (spIdx + 1) % speeds.length;
      this.speed = speeds[spIdx].px;
      speedBtn.textContent = speeds[spIdx].label;
    };

    this.el.querySelector('#honour-close-btn').onclick = () => this.close();
    this.el.querySelector('#honour-footer-close').onclick = () => this.close();

    // Pause gently while user reads with cursor over cards or manually scrolls
    this.listEl.addEventListener('mouseenter', () => { this.hoverPaused = true; });
    this.listEl.addEventListener('mouseleave', () => { this.hoverPaused = false; });

    searchEl.addEventListener('input', () => {
      this._renderEntries(searchEl.value);
      if (searchEl.value.trim()) {
        this.autoScroll = false;
        this.pauseBtn.textContent = 'Resume';
        this.scroller.scrollTop = 0;
      }
    });

    window.addEventListener('keydown', this._onKeyDown);

    try {
      const data = await loadHonourData();
      if (!this.isOpen) return;
      this.entries = Array.isArray(data.entries) ? data.entries : [];
      this._renderEntries('');
      this._lastTs = performance.now();
      this._raf = requestAnimationFrame((ts) => this._tick(ts));
    } catch {
      if (this.countEl) this.countEl.textContent = 'Could not load Roll of Honour file.';
    }
  }

  _renderEntries(query = '') {
    if (!this.listEl) return;
    const q = query.trim().toLowerCase();
    const filtered = q
      ? this.entries.filter(
          (e) =>
            e.name.toLowerCase().includes(q) ||
            e.unit.toLowerCase().includes(q) ||
            e.serviceNo.toLowerCase().includes(q) ||
            String(e.sr) === q
        )
      : this.entries;

    if (this.countEl) {
      this.countEl.textContent = q
        ? `Showing ${filtered.length} of ${this.entries.length} bravehearts`
        : `${this.entries.length} bravehearts inscribed`;
    }

    if (filtered.length === 0) {
      this.listEl.innerHTML = `<div class="honour-empty">No matching entries found.</div>`;
      return;
    }

    this.listEl.innerHTML = filtered
      .map(
        (e) => `
      <div class="honour-card">
        <div class="honour-card-top">
          <span class="honour-sr">#${e.sr}</span>
          <span class="honour-unit">${escapeHtml(e.unit)}</span>
        </div>
        <div class="honour-name">${escapeHtml(e.name)}</div>
        <div class="honour-meta">${escapeHtml(e.serviceNo)} · Wall ${escapeHtml(e.wall)} · ${escapeHtml(e.row)} · ${escapeHtml(e.col)}</div>
      </div>`
      )
      .join('');
  }

  togglePause() {
    this.autoScroll = !this.autoScroll;
    if (this.pauseBtn) this.pauseBtn.textContent = this.autoScroll ? 'Pause' : 'Resume';
    if (this.autoScroll) this._lastTs = performance.now();
  }

  _tick(ts) {
    if (!this.isOpen || !this.scroller) return;
    const dt = Math.min(0.08, Math.max(0, (ts - this._lastTs) / 1000));
    this._lastTs = ts;
    if (this.autoScroll && !this.hoverPaused) {
      const maxScroll = this.scroller.scrollHeight - this.scroller.clientHeight;
      if (this.scroller.scrollTop < maxScroll - 1) {
        this.scroller.scrollTop += this.speed * dt;
      }
    }
    this._raf = requestAnimationFrame((nextTs) => this._tick(nextTs));
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    window.removeEventListener('keydown', this._onKeyDown);
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
    this.el = null;
    this.scroller = null;
    this.listEl = null;
    if (this.onClose) this.onClose();
  }

  dispose() {
    this.close();
  }
}

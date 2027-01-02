/* Everything on top of the picture: the combat display, subtitles, letterbox, loading screen and menus.
   The combat display is refreshed every frame, so values go through dom.js, which writes only what has
   changed. What can be seen follows from one place, _refresh(): the screen, and whether a cutscene plays. */
import { escapeHtml, say, withKeys, writer } from './dom.js';
import { drawContours, drawFrost } from './screen-art.js';
import { weaponIcon } from './weapon-models.js';

/* Feature panels stacked away from each screen corner, in order. Only visible ones take up space. */
const PANEL_STACKS = [
  { anchor: 'hud-top-left', edge: 'top', panels: ['mission-timer', 'artillery-hud', 'stealth-hud', 'disguise-hud', 'vip-hud', 'cold-hud', 'river-hud', 'wave-hud'] },
  { anchor: 'hud-bottom-left', edge: 'bottom', panels: ['altitude-hud', 'medic-hud', 'squad-orders-hud'] },
  { anchor: 'hud-bottom-right', edge: 'bottom', panels: ['nvg-hud', 'gun-hud', 'arty-call-hud'] },
];
const PANEL_GAP = 14;

/* data-do on a button: the callback it runs */
const ACTIONS = {
  settings: 'onOpenSettings',
  credits: 'onOpenCredits',
  difficulty: 'onToggleDifficulty',
  quality: 'onCycleQuality',
  mute: 'onToggleMute',
  fullscreen: 'onToggleFullscreen',
  resume: 'onResume',
  checkpoint: 'onRestartCheckpoint',
  restart: 'onRestartChapter',
  next: 'onNextChapter',
  menu: 'onOpenMenu',
};

const CONTROLS = [
  ['Move', 'W|A|S|D'], ['Sprint', 'Shift'], ['Jump or vault', 'Space'], ['Crouch', 'C'], ['Lie down', 'Z'],
  ['Fire', 'Left mouse'], ['Aim', 'Right mouse'], ['Lean while aiming', 'Q|E'], ['Swap shoulder', 'J'], ['Camera distance', 'Wheel'],
  ['Reload', 'R'], ['Change weapon', '1|2|3|4'], ['Grenade, hold to cook', 'G'], ['Smoke', 'T'], ['Use or pick up', 'E'],
  ['Binoculars', 'B'], ['Night vision', 'N'], ['Medic kit', 'H'], ['Squad: follow, hold, flank', 'V|X|N'], ['Artillery', 'Y'],
  ['Graphics quality', 'Q'], ['Sound', 'M'], ['Full screen', 'F'], ['Frame rate', 'F3'],
];

const TIPS = [
  'Hold the right mouse button to aim. Shots from the hip go wide, more so on the move.',
  'Crouch [C] or lie down [Z] to hold the rifle steadier.',
  'While aiming, lean around cover with [Q] and [E].',
  'Smoke [T] hides you. They cannot see through it.',
  'Hold [G] to cook a grenade, then let go to throw it.',
  'Fire in short bursts. Long ones climb off the target.',
  'Stop the radio man before he finishes his call.',
  'Move the camera to your other shoulder with [J].',
];

const STANCES = {
  stand: '<svg viewBox="0 0 24 24"><circle cx="12" cy="3.7" r="2.3"/><path d="M8.7 7h6.6l1 7.2h-1.9l-.7 8.3h-3.4l-.7-8.3H7.7z"/></svg>',
  crouch: '<svg viewBox="0 0 24 24"><circle cx="12.6" cy="7.6" r="2.3"/><path d="M8.6 11h6.8l1.5 5h3.3v6.5h-2.7v-4h-4.4l-2.3 4H5.4l3-5.4z"/></svg>',
  prone: '<svg viewBox="0 0 24 24"><circle cx="19.4" cy="14.2" r="2.2"/><path d="M1.8 19.6l.6-2.5 7.4-1.3 4.2-2.4 2.8 3.2h5.4v3z"/></svg>',
};

const FRAG = '<svg viewBox="0 0 24 24"><path d="M9 3h5l5 5-1.6 1.4L14 6.6V8.6a7 7 0 1 1-5 0z"/></svg>';
const SMOKE = '<svg viewBox="0 0 24 24"><path d="M9.5 2.5h5l3.6 4.2-1.5 1.3L14 5.4V7.6h2.6v14H7.4v-14H10V5h-.5z"/></svg>';

const IDS = [
  'heart-edge', 'frost-vignette', 'ai-tags-layer', 'feature-hud', 'cutscene-bars', 'cs-skip-hint', 'gameplay-hud',
  'hud-top-left', 'hud-chapter-tag', 'hud-objective', 'hud-counter',
  'crosshair', 'ch-t', 'ch-b', 'ch-l', 'ch-r', 'hit-marker', 'hit-arcs', 'grenade-marks', 'reload-bar', 'reload-fill', 'ammo-note',
  'hud-prompt', 'lock-hint', 'hud-bottom-left', 'stance', 'status-words', 'hp-fill', 'hp-loss',
  'hud-bottom-right', 'weapon-slots', 'weapon-icon', 'weapon-name', 'ammo-mag', 'ammo-res', 'frags', 'frag-count', 'smokes', 'smoke-count',
  'hud-toast', 'save-note', 'hud-subtitles', 'sub-speaker', 'sub-text', 'intro-card', 'intro-label', 'intro-title', 'intro-date',
  'menu-overlay', 'chapter-grid', 'chapter-about', 'pause-overlay', 'pause-title', 'pause-goal', 'death-overlay',
  'complete-overlay', 'complete-title', 'complete-line', 'complete-stats', 'complete-note', 'btn-next-chapter',
  'loading-screen', 'loading-lines', 'loading-tag', 'loading-title', 'loading-text', 'loading-history', 'loading-tip', 'loading-fill',
];

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const savedOn = (at) => new Date(at ?? 0).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const properLabel = (label) => label.replace(/^CH /, 'Chapter ').replace(/^EXTRA/, 'Extra').replace(/^EPILOGUE/, 'Epilogue');

export class HudSystem {
  constructor(root, callbacks = {}) {
    this.root = root;
    this.cb = callbacks;
    this.screen = 'menu';
    this.inCutscene = false;
    this.grenades = []; // Live grenades, from physics: { x, z, kind, timeLeft }
    this.subtitleQueue = [];
    this.activeSubtitle = null;
    this.subtitleTimer = 0;

    this._icons = {};
    this._layoutTimer = 0;
    this._goalAge = 0;
    this._health = this._loss = 1;
    this._lossHold = 0;
    this._slotsLeft = 0;
    this._gap = 12;
    this._hits = 0;
    this._heading = 0; // Where the player looks, clockwise from north, in radians

    this._buildDom();
    this._measure = () => { this._height = window.innerHeight; };
    this._measure();
    window.addEventListener('resize', this._measure);
    this._refresh();
  }

  _buildDom() {
    this.root.innerHTML = `
      <div id="heart-edge"></div>
      <canvas id="frost-vignette" class="hidden" width="1280" height="720"></canvas>
      <div id="ai-tags-layer"></div>
      <div id="feature-hud"></div>

      <div id="cutscene-bars">
        <div class="cs-bar cs-top"></div>
        <div class="cs-bar cs-bottom"></div>
        <div id="cs-skip-hint"></div>
      </div>

      <div id="gameplay-hud">
        <div id="hud-top-left">
          <div id="hud-chapter-tag"></div>
          <div id="hud-objective"></div>
          <div id="hud-counter"></div>
        </div>

        <div id="aim-point">
          <div id="crosshair"><i id="ch-t"></i><i id="ch-b"></i><i id="ch-l"></i><i id="ch-r"></i><i class="ch-dot"></i></div>
          <svg id="hit-marker" viewBox="-20 -20 40 40"><path d="M-14-14l7.5 7.5M14-14l-7.5 7.5M-14 14l7.5-7.5M14 14l-7.5-7.5"/></svg>
          <div id="hit-arcs"></div>
          <div id="grenade-marks"></div>
          <div id="reload-bar"><i id="reload-fill"></i></div>
          <div id="ammo-note"></div>
        </div>

        <div id="hud-prompt"></div>
        <div id="lock-hint" class="hidden">Click to take control</div>

        <div id="hud-bottom-left">
          <div id="stance"></div>
          <div>
            <div id="status-words"></div>
            <div class="hp-track"><i id="hp-loss"></i><i id="hp-fill"></i></div>
          </div>
        </div>

        <div id="hud-bottom-right">
          <div id="weapon-slots"></div>
          <div id="weapon-icon"></div>
          <div class="ammo-row"><span id="ammo-mag"></span><span id="ammo-res"></span></div>
          <div class="kit-row">
            <span id="weapon-name"></span>
            <span id="frags" title="Grenades">${FRAG}<b id="frag-count"></b></span>
            <span id="smokes" title="Smoke">${SMOKE}<b id="smoke-count"></b></span>
          </div>
        </div>
      </div>

      <div id="hud-subtitles"><span id="sub-speaker"></span><span id="sub-text"></span></div>
      <div id="intro-card"><div id="intro-label"></div><div id="intro-title"></div><div id="intro-date"></div></div>

      <div id="menu-overlay">
        <div class="menu-shade"></div>
        <div class="menu-cover"></div>
        <div class="menu-side">
          <header class="menu-header">
            <div class="kicker">May – July 1999</div>
            <h1>Kargil <span>Ridge &amp; Resolve</span></h1>
          </header>
          <div id="chapter-grid"></div>
          <footer class="menu-foot">
            <button data-do="settings">Settings</button>
            <button data-do="difficulty" data-label="difficulty"></button>
            <button data-do="quality" data-label="quality"></button>
            <button data-do="mute" data-label="sound"></button>
            <button data-do="fullscreen">Full screen</button>
            <button data-do="credits">Roll of Honour (674)</button>
            <a href="scene.html">Visual scene</a>
          </footer>
        </div>
        <div class="menu-main">
          <div id="chapter-about"></div>
          <p class="disclaimer">The squad is invented. The battles, the dates and the soldiers named in the history notes are from the Kargil War of 1999.</p>
        </div>
      </div>

      <div id="pause-overlay" class="overlay-card">
        <div class="card-panel">
          <div class="kicker">Paused</div>
          <h2 id="pause-title"></h2>
          <p id="pause-goal"></p>
          <div class="card-actions">
            <button class="primary-btn" data-do="resume">Resume</button>
            <button class="ghost-btn" data-do="checkpoint">Restart checkpoint</button>
            <button class="ghost-btn" data-do="restart">Restart chapter</button>
            <button class="ghost-btn" data-do="settings">Settings</button>
            <button class="ghost-btn" data-do="quality" data-label="quality"></button>
            <button class="ghost-btn" data-do="mute" data-label="sound"></button>
            <button class="ghost-btn" data-do="fullscreen">Full screen</button>
            <button class="ghost-btn" data-do="menu">Chapter select</button>
          </div>
        </div>
        <dl class="key-list">${CONTROLS.map(([what, keys]) => `<div><dt>${what}</dt><dd>${keys.split('|').map((k) => `<kbd>${k}</kbd>`).join('')}</dd></div>`).join('')}</dl>
      </div>

      <div id="death-overlay" class="overlay-card">
        <div class="card-panel">
          <div class="kicker">You are down</div>
          <h2>Hold fast, sepoy</h2>
          <p>Returning to the last checkpoint.</p>
          <div class="card-actions">
            <button class="primary-btn" data-do="checkpoint">Respawn at checkpoint</button>
            <button class="ghost-btn" data-do="menu">Chapter select</button>
          </div>
        </div>
      </div>

      <div id="complete-overlay" class="overlay-card">
        <div class="card-panel is-wide">
          <div class="kicker">Chapter complete</div>
          <h2 id="complete-title"></h2>
          <p id="complete-line"></p>
          <div id="complete-stats" class="debrief-grid"></div>
          <div id="complete-note" class="historical-note"></div>
          <div class="card-actions is-row">
            <button id="btn-next-chapter" class="primary-btn" data-do="next">Next chapter</button>
            <button class="ghost-btn" data-do="restart">Replay</button>
            <button class="ghost-btn" data-do="menu">Chapter select</button>
          </div>
        </div>
      </div>

      <div id="hud-toast" role="status"></div>
      <div id="save-note">Progress saved</div>

      <div id="loading-screen" class="hidden">
        <canvas id="loading-lines" width="1280" height="720"></canvas>
        <div class="loading-text">
          <div id="loading-tag" class="kicker"></div>
          <h2 id="loading-title"></h2>
          <p id="loading-text"></p>
          <p class="real-history" id="loading-history"></p>
        </div>
        <div class="loading-foot">
          <div id="loading-tip"></div>
          <div class="loading-track"><i id="loading-fill"></i></div>
        </div>
      </div>
    `;
    this.dom = writer(this.root, IDS);
    this.els = this.dom.els;

    const pool = (box, count, html) => Array.from({ length: count }, () => {
      box.insertAdjacentHTML('beforeend', html);
      return { el: box.lastElementChild, left: 0, bearing: 0 };
    });
    this._arcs = pool(this.els['hit-arcs'], 4, '<svg class="hit-arc" viewBox="-60 -60 120 120"><path d="M-32-45A55 55 0 0 1 32-45A74 74 0 0 0-32-45Z"/></svg>');
    this._nades = pool(this.els['grenade-marks'], 3, `<div class="nade-mark"><i></i><span>${FRAG}</span></div>`);

    this.root.addEventListener('click', (e) => {
      const action = ACTIONS[e.target.closest('[data-do]')?.dataset.do];
      if (action) this.cb[action]?.();
    });
  }

  /* ---------------- what can be seen */

  /* mode: 'menu', 'playing', 'pause', 'death' or 'complete' */
  showScreen(mode) {
    this.screen = mode;
    if (mode === 'menu') this.inCutscene = false;
    this._refresh();
    clearTimeout(this._focusLater);
    const card = this.els[`${mode}-overlay`];
    if (!card || mode === 'menu') return;
    // Space and Enter then work the main button. After a fall, not before he has hit the ground
    const focus = () => card.querySelector('.primary-btn:not(.hidden)')?.focus({ preventScroll: true });
    this._focusLater = setTimeout(focus, mode === 'death' ? 1500 : 0);
  }

  /* skipHint: HTML saying how to skip. Left out, the last one stays. */
  setCutsceneMode(active, skipHint = null) {
    this.inCutscene = !!active;
    if (skipHint) this.dom.html('cs-skip-hint', skipHint);
    if (active) this.dom.toggle('intro-card', 'is-on', false);
    this._refresh();
  }

  /* No weapon, no wounds: only prompts, subtitles and the objective. */
  setPeacefulMode(flag) {
    this.root.classList.toggle('is-peaceful', !!flag);
  }

  setCrosshairVisible(visible) {
    this.dom.show('crosshair', visible);
  }

  _refresh() {
    const { dom, screen, inCutscene } = this;
    const fighting = screen === 'playing' && !inCutscene;
    for (const name of ['menu', 'pause', 'death', 'complete']) dom.show(`${name}-overlay`, screen === name);
    dom.show('gameplay-hud', fighting);
    dom.show('ai-tags-layer', fighting);
    dom.show('hud-toast', fighting || screen === 'menu');
    dom.show('save-note', screen === 'playing');
    dom.toggle('cutscene-bars', 'is-on', inCutscene && screen !== 'menu');
    this.root.classList.toggle('show-panels', fighting);
  }

  getFeatureContainer() {
    return this.els['feature-hud'];
  }

  getAiTagsContainer() {
    return this.els['ai-tags-layer'];
  }

  clearFeatureContainer() {
    this.els['feature-hud'].innerHTML = '';
    this.grenades = [];
    for (const arc of this._arcs) this._place(arc, 0, 0);
    this.setSmokeConcealed(false);
    this.setFrostLevel(0);
    this._health = this._loss = 1;
  }

  /* ---------------- menus */

  _label(name, text) {
    for (const el of this.root.querySelectorAll(`[data-label="${name}"]`)) el.textContent = text;
  }

  setQualityLabel(tier) {
    this._label('quality', `Graphics: ${tier.charAt(0).toUpperCase()}${tier.slice(1)}`);
  }

  setMuteLabel(muted) {
    this._label('sound', muted ? 'Sound: Off' : 'Sound: On');
  }

  setDifficultyLabel(mode) {
    this._label('difficulty', mode === 'standard' ? 'Difficulty: Standard' : 'Difficulty: Kargil Hard');
  }

  /* While the scene behind the menu is being prepared, a plain background stands in for it. */
  setBackdropReady(ready) {
    this.dom.toggle('menu-overlay', 'is-bare', !ready);
  }

  renderChapterGrid(chapters, progress) {
    const done = new Set(progress.completed);
    const rows = chapters.map((ch, i) => {
      // Extra chapters never lock the main story: everything waits only for the main chapter before it
      const before = chapters.slice(0, i).reverse().find((c) => !c.extra);
      const open = !!ch.playable && (!before || done.has(before.id));
      return { ch, before, done: done.has(ch.id), open, save: open ? progress.saves[ch.id] : null };
    });
    // The game he left last, otherwise the first chapter still to be played
    const saved = rows.filter((r) => r.save).sort((a, b) => b.save.at - a.save.at);
    const next = saved[0] || rows.find((r) => r.open && !r.done) || rows[0];
    this.els['chapter-grid'].replaceChildren(...rows.map((row) => {
      const el = document.createElement('button');
      el.className = `chapter-row${row.open ? '' : ' is-locked'}${row.done ? ' is-done' : ''}${row === next ? ' is-next' : ''}`;
      if (!row.open) el.setAttribute('aria-disabled', 'true');
      el.innerHTML = `
        <span class="ch-num">${properLabel(row.ch.label)}</span>
        <span class="ch-title">${escapeHtml(row.ch.title)}</span>
        <span class="ch-state">${row.save ? 'Continue' : row.done ? 'Done' : row.open ? '' : 'Locked'}</span>`;
      el.onpointerenter = el.onfocus = () => this._describe(row);
      if (row.open) el.onclick = () => this.cb.onSelectChapter?.(row.ch.id, !!row.save);
      return el;
    }));
    this._describe(next);
  }

  _describe({ ch, before, done, open, save }) {
    const about = this.els['chapter-about'];
    const start = `<button class="primary-btn">${done ? 'Play again' : 'Start'}</button>`;
    const go = `
      <p class="about-feature">Your game is saved at a checkpoint (${savedOn(save?.at)}).</p>
      <button class="primary-btn" data-resume>Continue</button>
      <button class="ghost-btn">Start from the beginning</button>`;
    about.innerHTML = `
      <div class="kicker">${properLabel(ch.label)} · ${escapeHtml(ch.date)}</div>
      <h2>${escapeHtml(ch.title)}</h2>
      <p>${withKeys(ch.synopsis)}</p>
      ${ch.history ? `<p class="real-history">${escapeHtml(ch.history)}</p>` : ''}
      ${ch.feature ? `<p class="about-feature">${escapeHtml(ch.feature)}</p>` : ''}
      ${open ? (save ? go : start) : `<p class="about-locked">Finish ${before ? properLabel(before.label) : 'the chapter before'} first.</p>`}`;
    for (const button of about.querySelectorAll('button')) {
      button.onclick = () => this.cb.onSelectChapter?.(ch.id, 'resume' in button.dataset);
    }
  }

  showPause(title) {
    this.dom.text('pause-title', properLabel(title));
    this.els['pause-goal'].innerHTML = this.inCutscene ? '' : this.els['hud-objective'].innerHTML;
    this.showScreen('pause');
  }

  showComplete(title, endingLine, hasNextPlayable, historicalNote = '', stats = null) {
    const { dom } = this;
    dom.text('complete-title', properLabel(title));
    dom.text('complete-line', endingLine || '');
    dom.html('complete-stats', !stats ? '' : [
      ['Accuracy', stats.accuracy, `${stats.shots} hit`],
      ['Hostiles down', stats.kills],
      ['Headshots', stats.headshots],
      ['Time', stats.time],
      ['Positions marked', stats.spotted],
      ['Backup calls stopped', stats.backupsStopped],
      ['Grenades', stats.fragsUsed],
      ['Smoke', stats.smokeUsed],
    ].map(([name, value, extra]) => `<div><strong>${value}</strong><span>${name}${extra ? ` · ${extra}` : ''}</span></div>`).join(''));
    dom.show('complete-stats', !!stats);
    dom.text('complete-note', historicalNote);
    dom.show('complete-note', !!historicalNote);
    dom.show('btn-next-chapter', hasNextPlayable);
    this.showScreen('complete');
  }

  /* ---------------- loading. The bar moves by itself for seconds at a time, because the page is busy. */

  showLoading({ label, title, date, synopsis, history = '' }) {
    const { dom, els } = this;
    clearTimeout(this._loadingOff);
    if (!this._linesDrawn) {
      this._linesDrawn = true;
      drawContours(els['loading-lines']);
    }
    dom.text('loading-tag', `${properLabel(label)} · ${date}`);
    dom.text('loading-title', title);
    this._say('loading-text', synopsis);
    this._say('loading-history', history);
    this._say('loading-tip', TIPS[Math.floor(Math.random() * TIPS.length)]);
    els['loading-screen'].classList.remove('hidden', 'is-leaving');
    els['loading-fill'].style.transition = 'none';
    this.setLoading(0.02);
    void els['loading-fill'].offsetWidth; // Starts the bar from the left
    els['loading-fill'].style.transition = '';
    this.setLoading(0.35);
  }

  /* share: 0 to 1 */
  setLoading(share) {
    this.els['loading-fill'].style.transform = `scaleX(${share})`;
  }

  hideLoading() {
    const screen = this.els['loading-screen'];
    if (screen.classList.contains('hidden')) return;
    screen.classList.add('is-leaving');
    clearTimeout(this._loadingOff);
    this._loadingOff = setTimeout(() => screen.classList.add('hidden'), 700);
  }

  /* ---------------- words on screen */

  _say(id, text) {
    return say(this.els[id], text);
  }

  showIntro(label, title, date) {
    this.dom.text('intro-label', properLabel(label));
    this.dom.text('intro-title', title);
    this.dom.text('intro-date', date);
    this.dom.toggle('intro-card', 'is-on', false);
    void this.els['intro-card'].offsetWidth; // Runs its animation again
    this.dom.toggle('intro-card', 'is-on', true);
  }

  setChapterMeta(tag, objective = '', counter = '') {
    this.dom.text('hud-chapter-tag', tag);
    this.setObjective(objective, counter);
  }

  setObjective(objective, counter = '') {
    this._say('hud-counter', counter);
    if (!this._say('hud-objective', objective)) return;
    this._goalAge = 0;
    this.els['hud-objective'].animate([{ opacity: 0, transform: 'translateX(-0.8rem)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  setPrompt(text = '') {
    if (text) this._say('hud-prompt', text);
    this.dom.toggle('hud-prompt', 'is-on', !!text);
  }

  showToast(text, seconds = 2.4) {
    this._say('hud-toast', text);
    this.dom.toggle('hud-toast', 'is-on', true);
    clearTimeout(this._toastOff);
    this._toastOff = setTimeout(() => this.dom.toggle('hud-toast', 'is-on', false), seconds * 1000);
  }

  /* A checkpoint has been written to the browser. */
  showSaved() {
    this.dom.toggle('save-note', 'is-on', true);
    clearTimeout(this._savedOff);
    this._savedOff = setTimeout(() => this.dom.toggle('save-note', 'is-on', false), 2400);
  }

  queueSubtitle(speaker, text, duration = 4.0) {
    this.subtitleQueue.push({ speaker, text, duration });
  }

  setImmediateSubtitle(speaker, text, duration = 4.0) {
    this.activeSubtitle = { speaker, text, duration };
    this.subtitleTimer = duration;
    this.dom.text('sub-speaker', speaker);
    this.dom.text('sub-text', text);
    this.dom.toggle('hud-subtitles', 'is-on', true);
    this.cb.onSpeak?.(speaker, text);
  }

  clearSubtitles() {
    this.subtitleQueue = [];
    this._endSubtitle();
    this.subtitleTimer = 0;
    this.cb.onStopVoice?.();
  }

  _endSubtitle() {
    this.activeSubtitle = null;
    this.dom.toggle('hud-subtitles', 'is-on', false);
  }

  /* ---------------- in the fight */

  setSmokeConcealed(flag) {
    this._inSmoke = !!flag;
  }

  /* Ice at the edges of the screen, 0 to 1. */
  setFrostLevel(level = 0) {
    const shown = level > 0.01;
    if (shown && !this._frostDrawn) {
      this._frostDrawn = true;
      drawFrost(this.els['frost-vignette']);
    }
    this.dom.show('frost-vignette', shown);
    if (shown) this.dom.style('frost-vignette', 'opacity', clamp(level * 1.25, 0, 1).toFixed(2));
  }

  onShot() {
    this.els['ammo-mag'].animate([{ transform: 'translateY(-0.14rem)', opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 110 });
  }

  /* A round from this side, in degrees clockwise from where he looks. */
  triggerHitArc(degrees = 0) {
    const arc = this._arcs.reduce((a, b) => (b.left < a.left ? b : a));
    arc.bearing = this._heading + (degrees * Math.PI) / 180;
    arc.left = 1.3;
  }

  _place(mark, turn, opacity) {
    mark.el.style.transform = `rotate(${turn.toFixed(3)}rad)`;
    mark.el.style.opacity = opacity.toFixed(2);
  }

  update(dt, player, pointerLocked) {
    this._layoutTimer -= dt;
    if (this._layoutTimer <= 0) {
      this._layoutTimer = 0.2;
      this._layoutPanels();
    }
    this._updateSubtitles(dt);
    // The edges of the picture darken with each beat of a racing heart
    this.dom.style('heart-edge', 'opacity', this.screen === 'playing' ? (player.heart.beat * player.heart.tremor * 0.6).toFixed(2) : '0');
    if (this.screen !== 'playing' || this.inCutscene) return;
    this._goalAge += dt;
    this.dom.toggle('hud-top-left', 'is-calm', this._goalAge > 10);
    this.dom.show('lock-hint', !pointerLocked);
    this._updateSoldier(dt, player);
    this._updateAim(dt, player);
  }

  _updateSubtitles(dt) {
    if (this.activeSubtitle) {
      this.subtitleTimer -= dt;
      const voiceBusy = this.cb.isSpeaking?.() && this.subtitleTimer > -12;
      if (this.subtitleTimer <= 0 && !voiceBusy) this._endSubtitle();
    }
    if (!this.activeSubtitle && this.subtitleQueue.length > 0) {
      const { speaker, text, duration } = this.subtitleQueue.shift();
      this.setImmediateSubtitle(speaker, text, duration);
    }
  }

  /* Health, stance, weapon and what he carries. */
  _updateSoldier(dt, player) {
    const { dom } = this;
    const health = clamp(player.health / player.maxHealth, 0, 1);
    // What he has just lost stays red for a moment, then drains away
    if (health < this._health) this._lossHold = 0.45;
    this._lossHold -= dt;
    this._loss = this._lossHold > 0 && health < this._loss ? this._loss : Math.max(health, this._loss - dt * 0.9);
    this._health = health;
    dom.style('hp-fill', 'transform', `scaleX(${health.toFixed(3)})`);
    dom.style('hp-loss', 'transform', `scaleX(${this._loss.toFixed(3)})`);
    dom.html('stance', STANCES[player.prone ? 'prone' : player.crouching ? 'crouch' : 'stand']);
    const words = [];
    if (player.carrying) words.push('Carrying');
    if (player.dizzyLevel > 0.2) words.push('Wounded');
    if (player.suppression > 0.35) words.push('Suppressed');
    if (this._inSmoke) words.push('In smoke');
    dom.text('status-words', words.join(' · '));
    dom.toggle('hud-bottom-left', 'is-low', health < 0.3);
    dom.toggle('hud-bottom-left', 'is-calm', health > 0.99 && !words.length);

    const weapon = player.getActiveWeapon();
    let carried = 0;
    for (const slot of player.weapons) if (slot.unlocked !== false) carried += 1;
    if (weapon.id !== this._weaponId || carried !== this._carried) {
      this._slotsLeft = this._weaponId ? 2.6 : 0;
      this._weaponId = weapon.id;
      this._carried = carried;
      dom.text('weapon-name', weapon.name);
      const icon = (this._icons[weapon.id] ||= weaponIcon(weapon.id));
      icon.style.width = `${icon.width / 36}rem`; // One scale for all, so the carbine looks as short as it is
      this.els['weapon-icon'].replaceChildren(icon);
      dom.html('weapon-slots', player.weapons.filter((slot) => slot.unlocked !== false)
        .map(({ def }) => `<span class="${def === weapon ? 'is-active' : ''}">${def.name}<kbd>${def.slot}</kbd></span>`).join(''));
    }
    this._slotsLeft -= dt;
    dom.toggle('weapon-slots', 'is-on', this._slotsLeft > 0);

    dom.text('ammo-mag', String(player.ammo));
    dom.text('ammo-res', String(player.reserve));
    const low = player.ammo <= weapon.magSize * 0.25;
    dom.toggle('hud-bottom-right', 'is-low', low);
    dom.text('frag-count', String(player.grenades));
    dom.toggle('frags', 'is-empty', player.grenades <= 0);
    dom.text('smoke-count', String(player.smokeGrenades ?? 0));
    dom.toggle('smokes', 'is-empty', !player.smokeGrenades);

    dom.toggle('reload-bar', 'is-on', player.reloading);
    if (player.reloading) dom.style('reload-fill', 'transform', `scaleX(${clamp(1 - player.reloadTimer / weapon.reloadTime, 0, 1).toFixed(3)})`);
    this._say('ammo-note', player.reloading || !low ? '' : player.reserve > 0 ? 'Reload [R]' : player.ammo > 0 ? 'Last rounds' : 'No ammunition');
  }

  /* Around the crosshair: how wide he shoots, what he hit, who hit him, and grenades at his feet. */
  _updateAim(dt, player) {
    const { dom } = this;
    const spread = Math.tan(player.spread) / Math.tan((player.camera.fov * Math.PI) / 360);
    const gap = clamp((spread * this._height) / 2, 1, 90) + 3;
    this._gap += (gap - this._gap) * Math.min(1, dt * (gap > this._gap ? 45 : 14));
    const g = this._gap.toFixed(1);
    dom.style('ch-t', 'transform', `translateY(-${g}px)`);
    dom.style('ch-b', 'transform', `translateY(${g}px)`);
    dom.style('ch-l', 'transform', `translateX(-${g}px)`);
    dom.style('ch-r', 'transform', `translateX(${g}px)`);
    dom.toggle('crosshair', 'is-away', player.sprinting || player.carrying || player.swimming);

    const { hits } = player;
    if (hits.count !== this._hits) {
      const fresh = hits.count > this._hits;
      this._hits = hits.count;
      if (fresh) this._showHit(hits);
    }

    this._heading = -player.yaw;
    for (const arc of this._arcs) {
      if (arc.left <= 0) continue;
      arc.left = Math.max(0, arc.left - dt);
      this._place(arc, arc.bearing - this._heading, Math.min(1, arc.left / 0.8));
    }

    let shown = 0;
    for (const { x, z, kind } of this.grenades) {
      const dx = x - player.position.x;
      const dz = z - player.position.z;
      const metres = Math.hypot(dx, dz);
      if (kind === 'smoke' || metres > 9 || shown >= this._nades.length) continue;
      const mark = this._nades[shown++];
      const turn = Math.atan2(dx, -dz) - this._heading;
      this._place(mark, turn, clamp(1.35 - metres / 9, 0, 1));
      mark.el.lastElementChild.style.transform = `rotate(${(-turn).toFixed(3)}rad)`; // Keeps the picture upright
      mark.left = 1;
    }
    for (let i = shown; i < this._nades.length; i++) {
      if (this._nades[i].left) this._place(this._nades[i], 0, (this._nades[i].left = 0));
    }
  }

  _showHit({ head, killed }) {
    const el = this.els['hit-marker'];
    this.dom.toggle('hit-marker', 'is-kill', killed);
    this.dom.toggle('hit-marker', 'is-head', head && !killed);
    this._hitShow?.cancel();
    this._hitShow = el.animate([
      { opacity: 1, transform: `scale(${killed ? 1.55 : 1.3})` },
      { opacity: 1, transform: 'scale(1)', offset: 0.35 },
      { opacity: 0, transform: 'scale(1)' },
    ], { duration: killed ? 480 : 280, easing: 'ease-out' });
  }

  _layoutPanels() {
    if (this.els['gameplay-hud'].classList.contains('hidden')) return;
    for (const { anchor, edge, panels } of PANEL_STACKS) {
      const box = this.els[anchor].getBoundingClientRect();
      if (!box.height) continue;
      let offset = (edge === 'top' ? box.bottom : this._height - box.top) + PANEL_GAP;
      for (const id of panels) {
        const el = this.els['feature-hud'].querySelector(`#${id}`);
        if (!el || !el.offsetHeight) continue;
        const at = `${Math.round(offset)}px`;
        if (el.style[edge] !== at) el.style[edge] = at;
        offset += el.offsetHeight + PANEL_GAP;
      }
    }
  }
}

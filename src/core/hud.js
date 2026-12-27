/* Shared HUD, Chapter Select, Pause, Subtitles, Death/Complete overlays.
   Exposes #feature-hud mount point so later chapter mechanics stay isolated. */
export class HudSystem {
  constructor(root, callbacks = {}) {
    this.root = root;
    this.cb = callbacks;
    this.subtitleQueue = [];
    this.activeSubtitle = null;
    this.subtitleTimer = 0;
    this.toastTimer = 0;
    this.introTimer = 0;

    this._buildDom();
  }

  _buildDom() {
    this.root.innerHTML = `
      <div id="damage-vignette"></div>
      <div id="feature-hud"></div>

      <!-- Gameplay HUD -->
      <div id="gameplay-hud" class="hidden">
        <div id="hud-top-left">
          <div id="hud-chapter-tag"></div>
          <div id="hud-objective"></div>
          <div id="hud-counter"></div>
        </div>

        <div id="hud-top-right">
          <button id="btn-quality" class="pill-btn" title="Cycle Graphics (Q)">GFX: MED</button>
          <button id="btn-mute" class="pill-btn" title="Mute Audio (M)">SFX: ON</button>
          <button id="btn-pause" class="pill-btn" title="Pause (Esc)">PAUSE</button>
          <div id="hud-fps">-- FPS</div>
        </div>

        <div id="crosshair">
          <span class="ch-line ch-t"></span>
          <span class="ch-line ch-b"></span>
          <span class="ch-line ch-l"></span>
          <span class="ch-line ch-r"></span>
          <span class="ch-dot"></span>
          <span id="hit-marker"></span>
        </div>

        <div id="hud-prompt" class="hidden"></div>
        <div id="hud-toast" class="hidden"></div>
        <div id="hud-subtitles" class="hidden">
          <span id="sub-speaker"></span>
          <span id="sub-text"></span>
        </div>

        <div id="hud-bottom-left">
          <div class="stat-label">HEALTH</div>
          <div class="bar-track"><div id="hp-fill"></div></div>
          <div id="stance-badges">
            <span id="badge-crouch" class="hidden">CROUCH</span>
            <span id="badge-reload" class="hidden">RELOADING</span>
          </div>
        </div>

        <div id="hud-bottom-right">
          <div class="weapon-name">INSAS 5.56</div>
          <div id="ammo-display"><span id="ammo-mag">20</span><span class="ammo-sep">/</span><span id="ammo-res">120</span></div>
          <div id="lock-hint">Click to lock aim · Drag to look · Esc pause</div>
        </div>
      </div>

      <!-- Chapter Intro Card -->
      <div id="intro-card" class="hidden">
        <div id="intro-date"></div>
        <div id="intro-title"></div>
        <div id="intro-sub"></div>
      </div>

      <!-- Main Menu / Chapter Select -->
      <div id="menu-overlay">
        <div class="menu-backdrop">
          <header class="menu-header">
            <div class="kicker">MAY – JULY 1999 · HIGH-ALTITUDE THIRD-PERSON</div>
            <h1>KARGIL: RIDGE &amp; RESOLVE</h1>
            <p class="disclaimer">
              A fictional squad's story inspired by the 1999 Kargil conflict. Placeholder 3D models are active until custom GLB assets are added.
            </p>
          </header>

          <div class="menu-toolbar">
            <label class="toggle-wrap">
              <input type="checkbox" id="chk-dev-unlock" checked />
              <span>Unlock all playable chapters (dev mode)</span>
            </label>
            <div class="toolbar-right">
              <button id="menu-gfx-btn" class="pill-btn">Graphics: Medium</button>
              <button id="menu-mute-btn" class="pill-btn">Audio: On</button>
              <a class="pill-btn link-btn" href="index.html">Asset Viewer</a>
              <a class="pill-btn link-btn" href="scene.html">Visual Scene</a>
            </div>
          </div>

          <div id="chapter-grid"></div>

          <footer class="controls-strip">
            <span><kbd>WASD</kbd> Move</span>
            <span><kbd>Shift</kbd> Sprint</span>
            <span><kbd>C</kbd> Crouch</span>
            <span><kbd>Space</kbd> Jump</span>
            <span><kbd>LMB</kbd> Fire</span>
            <span><kbd>RMB / V</kbd> Aim</span>
            <span><kbd>R</kbd> Reload</span>
            <span><kbd>Q</kbd> Graphics</span>
            <span><kbd>Esc</kbd> Pause</span>
          </footer>
        </div>
      </div>

      <!-- Pause Overlay -->
      <div id="pause-overlay" class="overlay-card hidden">
        <div class="card-panel">
          <div class="kicker">PAUSED</div>
          <h2 id="pause-title"></h2>
          <div class="card-actions">
            <button id="btn-resume" class="primary-btn">Resume</button>
            <button id="btn-restart-cp" class="ghost-btn">Restart Checkpoint</button>
            <button id="btn-restart-ch" class="ghost-btn">Restart Chapter</button>
            <button id="btn-pause-menu" class="ghost-btn">Chapter Select</button>
          </div>
          <div class="pause-controls">
            <kbd>WASD</kbd> Move · <kbd>Shift</kbd> Sprint · <kbd>C</kbd> Crouch · <kbd>Space</kbd> Jump ·
            <kbd>LMB</kbd> Fire · <kbd>RMB/V</kbd> Aim · <kbd>R</kbd> Reload · <kbd>Q</kbd> Graphics
          </div>
        </div>
      </div>

      <!-- Death Overlay -->
      <div id="death-overlay" class="overlay-card hidden">
        <div class="card-panel death-panel">
          <div class="kicker">DOWN</div>
          <h2>HOLD FAST, SEPOY</h2>
          <p>Returning to the last checkpoint.</p>
          <div class="card-actions">
            <button id="btn-respawn" class="primary-btn">Respawn at Checkpoint</button>
            <button id="btn-death-menu" class="ghost-btn">Chapter Select</button>
          </div>
        </div>
      </div>

      <!-- Chapter Complete Overlay -->
      <div id="complete-overlay" class="overlay-card hidden">
        <div class="card-panel">
          <div class="kicker">CHAPTER COMPLETE</div>
          <h2 id="complete-title"></h2>
          <p id="complete-line"></p>
          <div class="card-actions">
            <button id="btn-next-chapter" class="primary-btn">Next Chapter</button>
            <button id="btn-replay-chapter" class="ghost-btn">Replay</button>
            <button id="btn-complete-menu" class="ghost-btn">Chapter Select</button>
          </div>
        </div>
      </div>
    `;

    const q = (id) => this.root.querySelector(`#${id}`);
    this.els = {
      damageVignette: q('damage-vignette'),
      featureHud: q('feature-hud'),
      gameplayHud: q('gameplay-hud'),
      chapterTag: q('hud-chapter-tag'),
      objective: q('hud-objective'),
      counter: q('hud-counter'),
      btnQuality: q('btn-quality'),
      btnMute: q('btn-mute'),
      btnPause: q('btn-pause'),
      fps: q('hud-fps'),
      crosshair: q('crosshair'),
      hitMarker: q('hit-marker'),
      prompt: q('hud-prompt'),
      toast: q('hud-toast'),
      subWrap: q('hud-subtitles'),
      subSpeaker: q('sub-speaker'),
      subText: q('sub-text'),
      hpFill: q('hp-fill'),
      badgeCrouch: q('badge-crouch'),
      badgeReload: q('badge-reload'),
      ammoMag: q('ammo-mag'),
      ammoRes: q('ammo-res'),
      lockHint: q('lock-hint'),
      introCard: q('intro-card'),
      introDate: q('intro-date'),
      introTitle: q('intro-title'),
      introSub: q('intro-sub'),
      menuOverlay: q('menu-overlay'),
      chapterGrid: q('chapter-grid'),
      chkDevUnlock: q('chk-dev-unlock'),
      menuGfxBtn: q('menu-gfx-btn'),
      menuMuteBtn: q('menu-mute-btn'),
      pauseOverlay: q('pause-overlay'),
      pauseTitle: q('pause-title'),
      deathOverlay: q('death-overlay'),
      completeOverlay: q('complete-overlay'),
      completeTitle: q('complete-title'),
      completeLine: q('complete-line'),
      btnNextChapter: q('btn-next-chapter'),
    };

    q('btn-quality').onclick = () => this.cb.onCycleQuality && this.cb.onCycleQuality();
    q('menu-gfx-btn').onclick = () => this.cb.onCycleQuality && this.cb.onCycleQuality();
    q('btn-mute').onclick = () => this.cb.onToggleMute && this.cb.onToggleMute();
    q('menu-mute-btn').onclick = () => this.cb.onToggleMute && this.cb.onToggleMute();
    q('btn-pause').onclick = () => this.cb.onPause && this.cb.onPause();
    q('btn-resume').onclick = () => this.cb.onResume && this.cb.onResume();
    q('btn-restart-cp').onclick = () => this.cb.onRestartCheckpoint && this.cb.onRestartCheckpoint();
    q('btn-restart-ch').onclick = () => this.cb.onRestartChapter && this.cb.onRestartChapter();
    q('btn-pause-menu').onclick = () => this.cb.onOpenMenu && this.cb.onOpenMenu();
    q('btn-respawn').onclick = () => this.cb.onRestartCheckpoint && this.cb.onRestartCheckpoint();
    q('btn-death-menu').onclick = () => this.cb.onOpenMenu && this.cb.onOpenMenu();
    q('btn-next-chapter').onclick = () => this.cb.onNextChapter && this.cb.onNextChapter();
    q('btn-replay-chapter').onclick = () => this.cb.onRestartChapter && this.cb.onRestartChapter();
    q('btn-complete-menu').onclick = () => this.cb.onOpenMenu && this.cb.onOpenMenu();
    this.els.chkDevUnlock.onchange = () =>
      this.cb.onToggleDevUnlock && this.cb.onToggleDevUnlock(this.els.chkDevUnlock.checked);
  }

  getFeatureContainer() {
    return this.els.featureHud;
  }

  clearFeatureContainer() {
    this.els.featureHud.innerHTML = '';
  }

  setQualityLabel(tier) {
    const up = tier.toUpperCase();
    const cap = tier.charAt(0).toUpperCase() + tier.slice(1);
    this.els.btnQuality.textContent = `GFX: ${up.slice(0, 3)}`;
    this.els.menuGfxBtn.textContent = `Graphics: ${cap}`;
  }

  setMuteLabel(muted) {
    this.els.btnMute.textContent = muted ? 'SFX: OFF' : 'SFX: ON';
    this.els.menuMuteBtn.textContent = muted ? 'Audio: Off' : 'Audio: On';
  }

  renderChapterGrid(chapters, progress) {
    this.els.chkDevUnlock.checked = !!progress.unlockAllDev;
    this.els.chapterGrid.innerHTML = '';

    chapters.forEach((ch, idx) => {
      const prev = idx === 0 ? null : chapters[idx - 1];
      const completed = progress.completed.includes(ch.id);
      const seqUnlocked = !prev || prev.id === 'ch00-sandbox' || progress.completed.includes(prev.id);
      const playable = !!ch.playable;
      const unlocked = playable && (progress.unlockAllDev || seqUnlocked);

      const card = document.createElement('button');
      card.className = `chapter-card ${playable ? 'is-playable' : 'is-planned'} ${completed ? 'is-done' : ''}`;
      card.disabled = !unlocked;

      const statusLabel = !playable
        ? 'NEXT UP'
        : completed
        ? 'COMPLETED'
        : unlocked
        ? 'PLAYABLE'
        : 'LOCKED';

      card.innerHTML = `
        <div class="ch-meta">
          <span class="ch-num">${ch.label}</span>
          <span class="ch-status">${statusLabel}</span>
        </div>
        <div class="ch-title">${ch.title}</div>
        <div class="ch-date">${ch.date}</div>
        <div class="ch-desc">${ch.synopsis}</div>
        ${ch.feature ? `<div class="ch-feature">Feature: ${ch.feature}</div>` : ''}
      `;
      if (unlocked) {
        card.onclick = () => this.cb.onSelectChapter && this.cb.onSelectChapter(ch.id);
      }
      this.els.chapterGrid.appendChild(card);
    });
  }

  showScreen(mode) {
    this.els.menuOverlay.classList.toggle('hidden', mode !== 'menu');
    this.els.gameplayHud.classList.toggle('hidden', mode === 'menu');
    this.els.pauseOverlay.classList.toggle('hidden', mode !== 'pause');
    this.els.deathOverlay.classList.toggle('hidden', mode !== 'death');
    this.els.completeOverlay.classList.toggle('hidden', mode !== 'complete');
  }

  showIntro(label, title, date) {
    this.els.introDate.textContent = `${label} · ${date}`;
    this.els.introTitle.textContent = title;
    this.els.introSub.textContent = '';
    this.els.introCard.classList.remove('hidden', 'fade-out');
    this.introTimer = 3.2;
  }

  setChapterMeta(tag, objective = '', counter = '') {
    this.els.chapterTag.textContent = tag;
    this.els.objective.textContent = objective;
    this.els.counter.textContent = counter;
  }

  setObjective(objective, counter = '') {
    this.els.objective.textContent = objective;
    this.els.counter.textContent = counter;
  }

  setPrompt(text = '') {
    if (!text) {
      this.els.prompt.classList.add('hidden');
    } else {
      this.els.prompt.textContent = text;
      this.els.prompt.classList.remove('hidden');
    }
  }

  showToast(text, duration = 2.4) {
    this.els.toast.textContent = text;
    this.els.toast.classList.remove('hidden');
    this.toastTimer = duration;
  }

  queueSubtitle(speaker, text, duration = 4.0) {
    this.subtitleQueue.push({ speaker, text, duration });
  }

  clearSubtitles() {
    this.subtitleQueue = [];
    this.activeSubtitle = null;
    this.subtitleTimer = 0;
    this.els.subWrap.classList.add('hidden');
  }

  showPause(title) {
    this.els.pauseTitle.textContent = title;
    this.showScreen('pause');
  }

  showComplete(title, endingLine, hasNextPlayable) {
    this.els.completeTitle.textContent = title;
    this.els.completeLine.textContent = endingLine || '';
    this.els.btnNextChapter.classList.toggle('hidden', !hasNextPlayable);
    this.showScreen('complete');
  }

  update(dt, player, fps, pointerLocked) {
    const pct = Math.max(0, Math.min(100, (player.health / player.maxHealth) * 100));
    this.els.hpFill.style.width = `${pct}%`;
    this.els.hpFill.style.background =
      pct > 50 ? '#7fc97f' : pct > 25 ? '#e6a84c' : '#e2563a';

    this.els.ammoMag.textContent = String(player.ammo);
    this.els.ammoRes.textContent = String(player.reserve);
    this.els.badgeCrouch.classList.toggle('hidden', !player.crouching);
    this.els.badgeReload.classList.toggle('hidden', !player.reloading);
    this.els.fps.textContent = `${fps} FPS`;

    this.els.crosshair.classList.toggle('aiming', player.aiming);
    this.els.crosshair.classList.toggle('moving', player.sprinting);
    this.els.hitMarker.style.opacity = String(player.hitMarker);
    this.els.damageVignette.style.opacity = String(player.damageFlash * 0.7);
    this.els.lockHint.textContent = pointerLocked
      ? 'Aim locked · Esc to release & pause'
      : 'Click to lock aim · Drag to look · Esc pause';

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.els.toast.classList.add('hidden');
    }

    if (this.introTimer > 0) {
      this.introTimer -= dt;
      if (this.introTimer < 0.8) this.els.introCard.classList.add('fade-out');
      if (this.introTimer <= 0) this.els.introCard.classList.add('hidden');
    }

    if (this.activeSubtitle) {
      this.subtitleTimer -= dt;
      if (this.subtitleTimer <= 0) {
        this.activeSubtitle = null;
        this.els.subWrap.classList.add('hidden');
      }
    }
    if (!this.activeSubtitle && this.subtitleQueue.length > 0) {
      this.activeSubtitle = this.subtitleQueue.shift();
      this.subtitleTimer = this.activeSubtitle.duration;
      this.els.subSpeaker.textContent = this.activeSubtitle.speaker;
      this.els.subText.textContent = this.activeSubtitle.text;
      this.els.subWrap.classList.remove('hidden');
    }
  }
}

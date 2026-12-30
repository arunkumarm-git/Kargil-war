/* Shared HUD, Chapter Select, Pause, Subtitles, Suppression, AI World Tags,
   Cutscene Letterbox Bars, Death & Complete overlays. */
/* Feature panels stacked away from each screen corner, in order. Only visible ones take up space. */
const PANEL_STACKS = [
  { anchor: 'hud-top-left', edge: 'top', panels: ['artillery-hud', 'stealth-hud', 'cold-hud', 'river-hud', 'wave-hud'] },
  { anchor: 'hud-bottom-left', edge: 'bottom', panels: ['altitude-hud', 'medic-hud', 'squad-orders-hud'] },
  { anchor: 'hud-bottom-right', edge: 'bottom', panels: ['nvg-hud', 'arty-call-hud'] },
];
const PANEL_GAP = 6;

export class HudSystem {
  constructor(root, callbacks = {}) {
    this.root = root;
    this.cb = callbacks;
    this.subtitleQueue = [];
    this.activeSubtitle = null;
    this.subtitleTimer = 0;
    this.toastTimer = 0;
    this.introTimer = 0;
    this._layoutTimer = 0;
    this.hitArcList = []; // { angleDeg, age, life }

    this._buildDom();
  }

  _buildDom() {
    this.root.innerHTML = `
      <div id="damage-vignette"></div>
      <div id="suppression-vignette"></div>
      <div id="dizzy-vignette"></div>
      <div id="frost-vignette"></div>
      <div id="ai-tags-layer"></div>
      <div id="feature-hud"></div>

      <!-- Cutscene Letterbox Bars -->
      <div id="cutscene-bars" class="hidden">
        <div class="cs-bar cs-top"></div>
        <div class="cs-bar cs-bottom"></div>
        <div id="cs-skip-hint">Press <kbd>Space</kbd> or <kbd>E</kbd> to skip</div>
      </div>

      <!-- Gameplay HUD -->
      <div id="gameplay-hud" class="hidden">
        <div id="hud-top-left">
          <div id="hud-chapter-tag"></div>
          <div id="hud-objective"></div>
          <div id="hud-counter"></div>
        </div>

        <div id="hud-top-right">
          <button id="btn-quality" class="pill-btn" title="Cycle Graphics (Q)">GFX: HIG</button>
          <button id="btn-mute" class="pill-btn" title="Mute Audio (M)">SFX: ON</button>
          <button id="btn-fullscreen" class="pill-btn" title="Fullscreen (F)">FS</button>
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
          <div id="hit-arcs"></div>
        </div>

        <div id="hud-prompt" class="hidden"></div>
        <div id="hud-toast" class="hidden"></div>

        <div id="hud-bottom-left">
          <div class="stat-label">HEALTH</div>
          <div class="bar-track"><div id="hp-fill"></div></div>
          <div id="stance-badges">
            <span id="badge-lowhp" class="hidden">WOUNDED</span>
            <span id="badge-carry" class="hidden">CARRYING</span>
            <span id="badge-prone" class="hidden">PRONE</span>
            <span id="badge-crouch" class="hidden">CROUCH</span>
            <span id="badge-reload" class="hidden">RELOADING</span>
            <span id="badge-supp" class="hidden">SUPPRESSED</span>
            <span id="badge-smoke" class="hidden">IN SMOKE</span>
          </div>
        </div>

        <div id="hud-bottom-right">
          <div id="weapon-card-top">
            <span id="weapon-icon"></span>
            <div>
              <div id="weapon-name" class="weapon-name">INSAS 5.56</div>
              <div id="weapon-meta" class="weapon-meta">ASSAULT · EFF 100m</div>
            </div>
          </div>
          <div id="weapon-slots"></div>
          <div class="ammo-row">
            <div id="ammo-display"><span id="ammo-mag">20</span><span class="ammo-sep">/</span><span id="ammo-res">80</span></div>
            <div id="grenade-count">G: 3</div>
            <div id="smoke-count">T: 2</div>
          </div>
          <div id="lock-hint">Move mouse to aim · LMB fire · RMB aim · Esc pause</div>
        </div>
      </div>

      <!-- Subtitles (visible in both gameplay and cutscenes) -->
      <div id="hud-subtitles" class="hidden">
        <span id="sub-speaker"></span>
        <span id="sub-text"></span>
      </div>

      <!-- Chapter Intro Card -->
      <div id="intro-card" class="hidden">
        <div id="intro-date"></div>
        <div id="intro-title"></div>
      </div>

      <!-- Main Menu / Chapter Select -->
      <div id="menu-overlay">
        <div class="menu-backdrop">
          <header class="menu-header">
            <div class="kicker">MAY – JULY 1999 · HIGH-ALTITUDE THIRD-PERSON</div>
            <h1>KARGIL: RIDGE &amp; RESOLVE</h1>
            <p class="disclaimer">
              A fictional squad's story inspired by the 1999 Kargil conflict. CC0 Poly Haven PBR terrain/HDRI active; character meshes use articulated procedural rigs until GLB swaps.
            </p>
          </header>

          <div class="menu-toolbar">
            <div class="toolbar-right">
              <button id="menu-diff-btn" class="pill-btn">Difficulty: Kargil Hard</button>
              <button id="menu-gfx-btn" class="pill-btn">Graphics: High</button>
              <button id="menu-mute-btn" class="pill-btn">Audio: On</button>
              <button id="menu-settings-btn" class="pill-btn">Settings</button>
              <button id="menu-honour-btn" class="pill-btn">Roll of Honour (674)</button>
              <a class="pill-btn link-btn" href="scene.html">Visual Scene</a>
            </div>
          </div>

          <div id="chapter-grid"></div>

          <footer class="controls-strip">
            <span><kbd>WASD</kbd> Move</span>
            <span><kbd>Shift</kbd> Sprint</span>
            <span><kbd>C</kbd> Crouch</span>
            <span><kbd>Z</kbd> Prone</span>
            <span><kbd>Space</kbd> Jump/Vault</span>
            <span><kbd>RMB</kbd>+<kbd>Q</kbd>/<kbd>E</kbd> Lean</span>
            <span><kbd>J</kbd> Swap Shoulder</span>
            <span><kbd>1-3</kbd> Guns</span>
            <span><kbd>G</kbd> Frag</span>
            <span><kbd>T</kbd> Smoke</span>
            <span><kbd>B</kbd> Binos</span>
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
            <button id="btn-pause-settings" class="ghost-btn">Settings</button>
            <button id="btn-pause-menu" class="ghost-btn">Chapter Select</button>
          </div>
          <div class="pause-controls">
            <kbd>WASD</kbd> Move · <kbd>Shift</kbd> Sprint · <kbd>C</kbd> Crouch · <kbd>Space</kbd> Jump/Vault ·
            <kbd>LMB</kbd> Fire · <kbd>RMB/Tab</kbd> Aim · Aim + <kbd>Q</kbd>/<kbd>E</kbd> Lean · <kbd>J</kbd> Swap Shoulder · <kbd>G</kbd> Grenade · <kbd>B</kbd> Binoculars · <kbd>R</kbd> Reload · <kbd>Q</kbd> Graphics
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
          <div id="complete-stats" class="debrief-grid hidden"></div>
          <div id="complete-note" class="historical-note hidden"></div>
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
      suppressionVignette: q('suppression-vignette'),
      aiTagsLayer: q('ai-tags-layer'),
      featureHud: q('feature-hud'),
      cutsceneBars: q('cutscene-bars'),
      skipHint: q('cs-skip-hint'),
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
      hitArcs: q('hit-arcs'),
      prompt: q('hud-prompt'),
      toast: q('hud-toast'),
      subWrap: q('hud-subtitles'),
      subSpeaker: q('sub-speaker'),
      subText: q('sub-text'),
      hpFill: q('hp-fill'),
      dizzyVignette: q('dizzy-vignette'),
      frostVignette: q('frost-vignette'),
      badgeLowHp: q('badge-lowhp'),
      badgeCarry: q('badge-carry'),
      badgeProne: q('badge-prone'),
      badgeCrouch: q('badge-crouch'),
      badgeReload: q('badge-reload'),
      badgeSupp: q('badge-supp'),
      badgeSmoke: q('badge-smoke'),
      grenadeCount: q('grenade-count'),
      smokeCount: q('smoke-count'),
      weaponIcon: q('weapon-icon'),
      weaponName: q('weapon-name'),
      weaponMeta: q('weapon-meta'),
      weaponSlots: q('weapon-slots'),
      ammoMag: q('ammo-mag'),
      ammoRes: q('ammo-res'),
      lockHint: q('lock-hint'),
      introCard: q('intro-card'),
      introDate: q('intro-date'),
      introTitle: q('intro-title'),
      menuOverlay: q('menu-overlay'),
      chapterGrid: q('chapter-grid'),
      menuGfxBtn: q('menu-gfx-btn'),
      menuMuteBtn: q('menu-mute-btn'),
      menuDiffBtn: q('menu-diff-btn'),
      pauseOverlay: q('pause-overlay'),
      pauseTitle: q('pause-title'),
      deathOverlay: q('death-overlay'),
      completeOverlay: q('complete-overlay'),
      completeTitle: q('complete-title'),
      completeLine: q('complete-line'),
      completeStats: q('complete-stats'),
      completeNote: q('complete-note'),
      btnNextChapter: q('btn-next-chapter'),
    };

    q('menu-diff-btn').onclick = () => this.cb.onToggleDifficulty && this.cb.onToggleDifficulty();
    q('menu-settings-btn').onclick = () => this.cb.onOpenSettings && this.cb.onOpenSettings();
    q('btn-pause-settings').onclick = () => this.cb.onOpenSettings && this.cb.onOpenSettings();
    q('menu-honour-btn').onclick = () => this.cb.onOpenCredits && this.cb.onOpenCredits();

    q('btn-quality').onclick = () => this.cb.onCycleQuality && this.cb.onCycleQuality();
    q('menu-gfx-btn').onclick = () => this.cb.onCycleQuality && this.cb.onCycleQuality();
    q('btn-mute').onclick = () => this.cb.onToggleMute && this.cb.onToggleMute();
    q('menu-mute-btn').onclick = () => this.cb.onToggleMute && this.cb.onToggleMute();
    q('btn-fullscreen').onclick = () => this.cb.onToggleFullscreen && this.cb.onToggleFullscreen();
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
  }

  getFeatureContainer() {
    return this.els.featureHud;
  }

  getAiTagsContainer() {
    return this.els.aiTagsLayer;
  }

  clearFeatureContainer() {
    this.els.featureHud.innerHTML = '';
    this.els.aiTagsLayer.innerHTML = '';
    this.setSmokeConcealed(false);
  }

  setCutsceneMode(active, skipHint = null) {
    if (skipHint) this.els.skipHint.innerHTML = skipHint;
    this.els.cutsceneBars.classList.toggle('hidden', !active);
    this.els.gameplayHud.classList.toggle('hidden', active);
    if (active) this.els.aiTagsLayer.innerHTML = '';
  }

  setPeacefulMode(flag) {
    this.els.gameplayHud.classList.toggle('is-peaceful', !!flag);
    if (flag) {
      this.els.aiTagsLayer.innerHTML = '';
      this.els.crosshair.classList.add('hidden');
    } else {
      this.els.crosshair.classList.remove('hidden');
    }
  }

  setCrosshairVisible(visible) {
    this.els.crosshair.classList.toggle('hidden', !visible);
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

  setDifficultyLabel(mode) {
    this.els.menuDiffBtn.textContent =
      mode === 'standard' ? 'Difficulty: Standard' : 'Difficulty: Kargil Hard';
  }

  renderChapterGrid(chapters, progress) {
    this.els.chapterGrid.innerHTML = '';

    chapters.forEach((ch, idx) => {
      const prev = idx === 0 ? null : chapters[idx - 1];
      const completed = progress.completed.includes(ch.id);
      const seqUnlocked = !prev || progress.completed.includes(prev.id);
      const playable = !!ch.playable;
      const unlocked = playable && seqUnlocked;

      const card = document.createElement('button');
      card.className = `chapter-card ${playable ? 'is-playable' : 'is-planned'} ${completed ? 'is-done' : ''}`;
      card.disabled = !unlocked;

      const statusLabel = !playable ? 'NEXT UP' : completed ? 'COMPLETED' : unlocked ? 'PLAYABLE' : 'LOCKED';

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
      if (unlocked) card.onclick = () => this.cb.onSelectChapter && this.cb.onSelectChapter(ch.id);
      this.els.chapterGrid.appendChild(card);
    });
  }

  showScreen(mode) {
    this.els.menuOverlay.classList.toggle('hidden', mode !== 'menu');
    this.els.gameplayHud.classList.toggle('hidden', mode === 'menu');
    this.els.pauseOverlay.classList.toggle('hidden', mode !== 'pause');
    this.els.deathOverlay.classList.toggle('hidden', mode !== 'death');
    this.els.completeOverlay.classList.toggle('hidden', mode !== 'complete');
    if (mode === 'menu') {
      this.els.cutsceneBars.classList.add('hidden');
      this.els.aiTagsLayer.innerHTML = '';
    }
  }

  showIntro(label, title, date) {
    this.els.introDate.textContent = `${label} · ${date}`;
    this.els.introTitle.textContent = title;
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

  setSmokeConcealed(flag) {
    if (this.els.badgeSmoke) this.els.badgeSmoke.classList.toggle('hidden', !flag);
  }

  setFrostLevel(level = 0) {
    if (this.els.frostVignette) {
      this.els.frostVignette.style.opacity = Math.max(0, Math.min(0.85, level)).toFixed(2);
    }
  }

  setPrompt(text = '') {
    if (!text) this.els.prompt.classList.add('hidden');
    else {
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

  setImmediateSubtitle(speaker, text, duration = 4.0) {
    this.activeSubtitle = { speaker, text, duration };
    this.subtitleTimer = duration;
    this.els.subSpeaker.textContent = speaker;
    this.els.subText.textContent = text;
    this.els.subWrap.classList.remove('hidden');
    if (this.cb.onSpeak) this.cb.onSpeak(speaker, text);
  }

  clearSubtitles() {
    this.subtitleQueue = [];
    this.activeSubtitle = null;
    this.subtitleTimer = 0;
    this.els.subWrap.classList.add('hidden');
    if (this.cb.onStopVoice) this.cb.onStopVoice();
  }

  showPause(title) {
    this.els.pauseTitle.textContent = title;
    this.showScreen('pause');
  }

  showComplete(title, endingLine, hasNextPlayable, historicalNote = '', stats = null) {
    this.els.completeTitle.textContent = title;
    this.els.completeLine.textContent = endingLine || '';
    if (stats) {
      this.els.completeStats.innerHTML = `
        <div><span>ACCURACY</span><strong>${stats.accuracy} (${stats.shots})</strong></div>
        <div><span>HEADSHOTS</span><strong>${stats.headshots}</strong></div>
        <div><span>HOSTILES DOWN</span><strong>${stats.kills}</strong></div>
        <div><span>POSITIONS MARKED</span><strong>${stats.spotted}</strong></div>
        <div><span>SMOKE / FRAGS</span><strong>${stats.smokeUsed} / ${stats.fragsUsed}</strong></div>
        <div><span>BACKUPS STOPPED</span><strong>${stats.backupsStopped}</strong></div>
        <div><span>TIME TAKEN</span><strong>${stats.time}</strong></div>
      `;
      this.els.completeStats.classList.remove('hidden');
    } else {
      this.els.completeStats.classList.add('hidden');
    }
    if (historicalNote) {
      this.els.completeNote.textContent = historicalNote;
      this.els.completeNote.classList.remove('hidden');
    } else {
      this.els.completeNote.classList.add('hidden');
    }
    this.els.btnNextChapter.classList.toggle('hidden', !hasNextPlayable);
    this.showScreen('complete');
  }

  triggerHitArc(angleDeg = 0) {
    this.hitArcList.push({ angleDeg, age: 0, life: 1.15 });
    if (this.hitArcList.length > 4) this.hitArcList.shift();
  }

  _layoutPanels() {
    if (this.els.gameplayHud.classList.contains('hidden')) return;
    for (const { anchor, edge, panels } of PANEL_STACKS) {
      const box = this.root.querySelector(`#${anchor}`).getBoundingClientRect();
      if (!box.height) continue;
      let offset = (edge === 'top' ? box.bottom : window.innerHeight - box.top) + PANEL_GAP;
      for (const id of panels) {
        const el = this.els.featureHud.querySelector(`#${id}`);
        if (!el || !el.offsetHeight) continue;
        el.style[edge] = `${Math.round(offset)}px`;
        offset += el.offsetHeight + PANEL_GAP;
      }
    }
  }

  update(dt, player, fps, pointerLocked) {
    this._layoutTimer -= dt;
    if (this._layoutTimer <= 0) {
      this._layoutTimer = 0.2;
      this._layoutPanels();
    }
    const pct = Math.max(0, Math.min(100, (player.health / player.maxHealth) * 100));
    this.els.hpFill.style.width = `${pct}%`;
    this.els.hpFill.style.background = pct > 50 ? '#7fc97f' : pct > 25 ? '#e6a84c' : '#e2563a';

    this.els.ammoMag.textContent = String(player.ammo);
    this.els.ammoRes.textContent = String(player.reserve);
    this.els.grenadeCount.textContent = `G: ${player.grenades}`;
    if (this.els.smokeCount) this.els.smokeCount.textContent = `T: ${player.smokeGrenades ?? 0}`;
    if (this.els.badgeProne) this.els.badgeProne.classList.toggle('hidden', !player.prone);
    if (this.els.badgeCarry) this.els.badgeCarry.classList.toggle('hidden', !player.carrying);
    if (this.els.badgeLowHp) this.els.badgeLowHp.classList.toggle('hidden', (player.dizzyLevel || 0) < 0.2);
    if (this.els.dizzyVignette) {
      const dz = player.dizzyLevel || 0;
      const pulse = dz > 0.02 ? dz * (0.58 + 0.34 * Math.sin(performance.now() * 0.0062)) : 0;
      this.els.dizzyVignette.style.opacity = pulse.toFixed(2);
    }

    // Update curved directional red hit arcs around crosshair
    if (this.els.hitArcs) {
      let arcHtml = '';
      for (let i = this.hitArcList.length - 1; i >= 0; i--) {
        const a = this.hitArcList[i];
        a.age += dt;
        if (a.age >= a.life) {
          this.hitArcList.splice(i, 1);
          continue;
        }
        const op = Math.max(0, 1 - a.age / a.life).toFixed(2);
        arcHtml += `<svg class="hit-arc" viewBox="0 0 120 120" style="transform:translate(-50%,-50%) rotate(${a.angleDeg.toFixed(1)}deg);opacity:${op}">
          <path d="M 38 16 A 48 48 0 0 1 82 16" fill="none" stroke="#ff3d2e" stroke-width="5" stroke-linecap="round"/>
        </svg>`;
      }
      this.els.hitArcs.innerHTML = arcHtml;
    }
    const activeWep = player.getActiveWeapon ? player.getActiveWeapon() : null;
    if (activeWep) {
      this.els.weaponName.textContent = activeWep.name;
      this.els.weaponMeta.textContent = `${activeWep.role} · EFF ${activeWep.effectiveRange}m`;
      this.els.weaponIcon.innerHTML = activeWep.icon;
      if (player.weapons) {
        this.els.weaponSlots.innerHTML = player.weapons
          .filter((slot) => slot.unlocked !== false)
          .map(
            (slot) =>
              `<span class="wep-slot ${slot.def.id === activeWep.id ? 'is-active' : ''}">${slot.def.slot} ${slot.def.name.split(' ')[0]}</span>`
          )
          .join('');
      }
    }
    this.els.badgeCrouch.classList.toggle('hidden', !player.crouching);
    this.els.badgeReload.classList.toggle('hidden', !player.reloading);
    this.els.badgeSupp.classList.toggle('hidden', player.suppression < 0.35);
    this.els.fps.textContent = `${fps} FPS`;

    this.els.crosshair.style.scale = String(1 + player.bloom * 0.7); // Opens up in long bursts
    this.els.crosshair.classList.toggle('aiming', player.aiming);
    this.els.crosshair.classList.toggle('moving', player.sprinting);
    this.els.hitMarker.style.opacity = String(player.hitMarker);
    this.els.hitMarker.style.borderColor = player.hitMarkerHead ? '#ffcf48' : '#ff6b4a';
    this.els.damageVignette.style.opacity = String(player.damageFlash * 0.72);
    this.els.suppressionVignette.style.opacity = String(player.suppression * 0.62);

    this.els.lockHint.textContent = pointerLocked
      ? '360° look locked · LMB fire · RMB aim · Esc pause'
      : 'Click canvas to lock 360° mouse look · Esc pause';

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
      const voiceBusy = this.cb.isSpeaking && this.cb.isSpeaking() && this.subtitleTimer > -12;
      if (this.subtitleTimer <= 0 && !voiceBusy) {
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
      if (this.cb.onSpeak) this.cb.onSpeak(this.activeSubtitle.speaker, this.activeSubtitle.text);
    }
  }
}

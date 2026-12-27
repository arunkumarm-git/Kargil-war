/* Reusable Tactical Contour Briefing Map overlay (COD-style mission map).
   Shows hand-drawn SVG terrain contours, patrol route, compass rose, and bearings. */
export class BriefingMap {
  constructor(mountEl, input, audio) {
    this.mountEl = mountEl;
    this.input = input;
    this.audio = audio;
    this.open = false;
    this.onClose = null;
    this._cooldown = 0;

    this.el = document.createElement('div');
    this.el.id = 'briefing-map-overlay';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="bmap-card">
        <div class="bmap-header">
          <div>
            <div class="bmap-kicker">SECTOR BATALIK · 1 : 10,000 SKETCH</div>
            <div class="bmap-title" id="bmap-title">OPERATION RECON — JUBBAR SPUR</div>
          </div>
          <button id="bmap-close-btn" class="pill-btn">CLOSE [E]</button>
        </div>
        <div class="bmap-body">
          <svg id="bmap-svg" viewBox="0 0 680 390" aria-label="Tactical patrol map">
            <defs>
              <pattern id="bmap-grid" width="34" height="34" patternUnits="userSpaceOnUse">
                <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(68,54,34,0.16)" stroke-width="0.9"/>
              </pattern>
              <marker id="bmap-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#8f291c"/>
              </marker>
            </defs>
            <rect width="680" height="390" fill="#dccda8"/>
            <rect width="680" height="390" fill="url(#bmap-grid)"/>

            <!-- Elevation contours -->
            <g fill="none" stroke="rgba(96,74,46,0.42)" stroke-width="1.2">
              <path d="M 20 82 Q 180 38, 340 58 T 660 88"/>
              <path d="M 20 112 Q 200 72, 340 92 T 660 118"/>
              <path d="M 40 144 Q 210 112, 355 128 T 650 146"/>
              <path d="M 35 204 Q 175 186, 330 198 T 648 188"/>
              <path d="M 25 270 Q 170 250, 340 264 T 655 256"/>
              <path d="M 20 330 Q 200 315, 340 326 T 660 322"/>
            </g>

            <!-- Gorge shading -->
            <path d="M 0 148 Q 170 130, 340 145 T 680 138 L 680 176 Q 480 162, 340 175 T 0 172 Z" fill="rgba(48,66,76,0.22)"/>
            <text x="530" y="162" font-family="monospace" font-size="11" fill="#324652" font-weight="bold">52m GORGE (NO LOA)</text>

            <!-- Jubbar Stream -->
            <path d="M 0 268 Q 175 248, 340 266 T 680 258" fill="none" stroke="#3c7394" stroke-width="8" stroke-linecap="round" opacity="0.7"/>
            <text x="72" y="253" font-family="monospace" font-size="11" fill="#214f6b" font-weight="bold">JUBBAR STREAM</text>

            <!-- Suspect Fortified Ridge (North) -->
            <g transform="translate(0,0)">
              <circle cx="195" cy="96" r="14" fill="rgba(165,42,30,0.16)" stroke="#8f291c" stroke-width="1.6" stroke-dasharray="4 3"/>
              <text x="160" y="75" font-family="monospace" font-size="10" fill="#7c1f16" font-weight="bold">? SMOKE</text>

              <circle cx="340" cy="86" r="16" fill="rgba(165,42,30,0.18)" stroke="#8f291c" stroke-width="1.8" stroke-dasharray="4 3"/>
              <text x="296" y="63" font-family="monospace" font-size="10" fill="#7c1f16" font-weight="bold">? HQ / RADIO</text>

              <circle cx="486" cy="98" r="14" fill="rgba(165,42,30,0.16)" stroke="#8f291c" stroke-width="1.6" stroke-dasharray="4 3"/>
              <text x="454" y="76" font-family="monospace" font-size="10" fill="#7c1f16" font-weight="bold">? GLINT</text>

              <circle cx="290" cy="48" r="11" fill="rgba(165,42,30,0.14)" stroke="#8f291c" stroke-width="1.4" stroke-dasharray="3 3"/>
              <text x="234" y="34" font-family="monospace" font-size="9.5" fill="#7c1f16">UPPER CREST</text>
            </g>

            <!-- Patrol Route (hand-drawn dashed arrow) -->
            <path d="M 340 342 C 340 315, 340 296, 340 266 C 340 236, 305 224, 345 198 C 362 187, 342 180, 340 176" fill="none" stroke="#8f291c" stroke-width="3" stroke-dasharray="8 6" marker-end="url(#bmap-arrow)"/>

            <!-- Observation bearings from Recon Spur -->
            <line x1="340" y1="184" x2="206" y2="108" stroke="rgba(143,41,28,0.45)" stroke-width="1.3" stroke-dasharray="3 4"/>
            <line x1="340" y1="184" x2="340" y2="102" stroke="rgba(143,41,28,0.45)" stroke-width="1.3" stroke-dasharray="3 4"/>
            <line x1="340" y1="184" x2="474" y2="109" stroke="rgba(143,41,28,0.45)" stroke-width="1.3" stroke-dasharray="3 4"/>

            <!-- Key Landmarks -->
            <rect x="315" y="330" width="50" height="22" rx="3" fill="#3a4c28" stroke="#1e2914" stroke-width="1.4"/>
            <text x="340" y="345" text-anchor="middle" font-family="monospace" font-size="10" fill="#eef1d8" font-weight="bold">OP-1</text>
            <text x="378" y="345" font-family="monospace" font-size="11" fill="#2c2419" font-weight="bold">VALLEY OUTPOST (START)</text>

            <rect x="323" y="256" width="34" height="16" fill="#5e4126" stroke="#2e1e10" stroke-width="1.2"/>
            <text x="366" y="270" font-family="monospace" font-size="10.5" fill="#2c2419" font-weight="bold">TIMBER BRIDGE (EXPOSED)</text>

            <circle cx="340" cy="186" r="7" fill="#3a4c28" stroke="#f0e8c8" stroke-width="2"/>
            <text x="356" y="191" font-family="monospace" font-size="10.5" fill="#233018" font-weight="bold">RECON SPUR — STAY LOW [B]</text>

            <text x="175" y="224" font-family="monospace" font-size="10" fill="#4f3e26">Switchbacks (Clues x2)</text>

            <!-- Compass Rose -->
            <g transform="translate(612, 62)">
              <circle r="30" fill="rgba(220,205,168,0.85)" stroke="#3e3120" stroke-width="1.5"/>
              <path d="M 0 -22 L 5 0 L 0 22 L -5 0 Z" fill="#8f291c"/>
              <path d="M -18 0 L 18 0" stroke="#3e3120" stroke-width="1.2"/>
              <text x="0" y="-25" text-anchor="middle" font-family="monospace" font-size="11" font-weight="bold" fill="#2c2419">N 000°</text>
            </g>

            <!-- Scale bar -->
            <g transform="translate(28, 355)">
              <line x1="0" y1="0" x2="100" y2="0" stroke="#2c2419" stroke-width="2.5"/>
              <line x1="0" y1="-5" x2="0" y2="5" stroke="#2c2419" stroke-width="2"/>
              <line x1="50" y1="-4" x2="50" y2="4" stroke="#2c2419" stroke-width="1.5"/>
              <line x1="100" y1="-5" x2="100" y2="5" stroke="#2c2419" stroke-width="2"/>
              <text x="0" y="16" font-family="monospace" font-size="10" fill="#2c2419">0</text>
              <text x="44" y="16" font-family="monospace" font-size="10" fill="#2c2419">50m</text>
              <text x="88" y="16" font-family="monospace" font-size="10" fill="#2c2419">100m</text>
            </g>
          </svg>
          <div class="bmap-notes">
            <div><strong>MISSION:</strong> Confirm shepherd report above Jubbar Stream (expect 4–6 intruders).</div>
            <div><strong>DOCTRINE:</strong> Do <u>not</u> engage in the open. Crouch (<kbd>C</kbd>) or go prone (<kbd>Z</kbd>) at the spur and log all 4 bearings with binoculars (<kbd>B</kbd>).</div>
            <div><strong>EXFIL:</strong> If compromised, deploy smoke (<kbd>T</kbd>) immediately and fall back across the bridge to OP-1.</div>
          </div>
        </div>
      </div>
    `;
    this.mountEl.appendChild(this.el);
    this.kickerEl = this.el.querySelector('.bmap-kicker');
    this.titleEl = this.el.querySelector('#bmap-title');
    this.svgEl = this.el.querySelector('#bmap-svg');
    this.notesEl = this.el.querySelector('.bmap-notes');
    this._defaultKicker = this.kickerEl.textContent;
    this._defaultTitle = this.titleEl.textContent;
    this._defaultSvg = this.svgEl.innerHTML;
    this._defaultNotes = this.notesEl.innerHTML;
    this.closeBtn = this.el.querySelector('#bmap-close-btn');
    this.closeBtn.onclick = () => this.hide();

    // Non-blocking Call of Duty-style animated mission map shown DURING opening cutscenes!
    this.csCard = document.createElement('div');
    this.csCard.id = 'cutscene-map-card';
    this.csCard.className = 'hidden';
    this.csCard.innerHTML = `
      <div class="csmap-kicker" id="csmap-kicker"></div>
      <div class="csmap-title" id="csmap-title"></div>
      <svg id="csmap-svg" viewBox="0 0 680 390"></svg>
      <div class="csmap-steps" id="csmap-steps"></div>
    `;
    this.mountEl.appendChild(this.csCard);
    this.csKickerEl = this.csCard.querySelector('#csmap-kicker');
    this.csTitleEl = this.csCard.querySelector('#csmap-title');
    this.csSvgEl = this.csCard.querySelector('#csmap-svg');
    this.csStepsEl = this.csCard.querySelector('#csmap-steps');
  }

  showCutsceneOverlay({ kicker = null, title = null, svgInner = null, steps = [] } = {}) {
    this.csKickerEl.textContent = kicker || this._defaultKicker;
    this.csTitleEl.textContent = title || this._defaultTitle;
    this.csSvgEl.innerHTML = svgInner || this._defaultSvg;
    this.csStepsEl.innerHTML = (steps || [])
      .map((st, idx) => `<div class="csmap-step"><span>${idx + 1}</span>${st}</div>`)
      .join('');
    this.csCard.classList.remove('hidden');
  }

  hideCutsceneOverlay() {
    if (this.csCard) this.csCard.classList.add('hidden');
  }

  show({ onClose = null, kicker = null, title = null, svgInner = null, notesHtml = null } = {}) {
    this.kickerEl.textContent = kicker || this._defaultKicker;
    this.titleEl.textContent = title || this._defaultTitle;
    this.svgEl.innerHTML = svgInner || this._defaultSvg;
    this.notesEl.innerHTML = notesHtml || this._defaultNotes;
    this.open = true;
    this.onClose = onClose;
    this._cooldown = 0.25;
    this.el.classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (this.audio) this.audio.play('uiClick');
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.el.classList.add('hidden');
    const cb = this.onClose;
    this.onClose = null;
    this.input.requestPointerLock();
    if (this.audio) this.audio.play('uiClick');
    if (cb) cb();
  }

  update(dt) {
    if (!this.open) return false;
    this._cooldown = Math.max(0, this._cooldown - dt);
    if (
      this._cooldown <= 0 &&
      (this.input.consumeJustPressed('KeyE') ||
        this.input.consumeGlobalJustPressed('Space') ||
        this.input.consumeGlobalJustPressed('Escape'))
    ) {
      this.hide();
    }
    return true;
  }

  dispose() {
    this.open = false;
    this.hideCutsceneOverlay();
    if (this.csCard && this.csCard.parentNode) this.csCard.parentNode.removeChild(this.csCard);
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}

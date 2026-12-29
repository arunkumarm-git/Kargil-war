/* Player settings: mouse look and volume. Defaults reproduce the game's original feel and mix. */
const SLIDERS = [
  { key: 'sens', label: 'Mouse sensitivity', group: 'Controls', min: 0.2, max: 3, step: 0.05 },
  { key: 'aimSens', label: 'Aiming sensitivity', group: 'Controls', min: 0.2, max: 3, step: 0.05 },
  { key: 'master', label: 'Master', group: 'Volume', min: 0, max: 1, step: 0.05 },
  { key: 'sfx', label: 'Effects', group: 'Volume', min: 0, max: 1, step: 0.05 },
  { key: 'music', label: 'Music', group: 'Volume', min: 0, max: 1, step: 0.05 },
  { key: 'voice', label: 'Voices', group: 'Volume', min: 0, max: 1, step: 0.05 },
];

/* Always returns a complete, in-range settings object, whatever was stored. */
export function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = { invertY: src.invertY === true };
  for (const s of SLIDERS) {
    const v = src[s.key];
    out[s.key] = Number.isFinite(v) ? Math.max(s.min, Math.min(s.max, v)) : 1;
  }
  return out;
}

export class SettingsPanel {
  /* settings is edited in place; onChange fires after every edit. */
  constructor(mountEl, settings, onChange) {
    this.settings = settings;
    this.onChange = onChange;
    this.isOpen = false;

    const row = (s) => `
      <label class="set-row"><span>${s.label}</span>
        <input type="range" data-key="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" />
        <output data-out="${s.key}"></output>
      </label>`;
    const rows = (group) => SLIDERS.filter((s) => s.group === group).map(row).join('');

    this.el = document.createElement('div');
    this.el.id = 'settings-overlay';
    this.el.className = 'overlay-card hidden';
    this.el.innerHTML = `
      <div class="card-panel" role="dialog" aria-label="Settings">
        <h2>Settings</h2>
        <div class="set-group">Controls</div>
        ${rows('Controls')}
        <label class="set-row"><span>Invert vertical look</span><input type="checkbox" data-key="invertY" /></label>
        <div class="set-group">Volume</div>
        ${rows('Volume')}
        <div class="card-actions">
          <button type="button" class="primary-btn" data-act="close">Done</button>
          <button type="button" class="ghost-btn" data-act="reset">Reset to defaults</button>
        </div>
      </div>`;
    mountEl.appendChild(this.el);

    this.el.addEventListener('input', (e) => {
      const key = e.target.dataset.key;
      if (!key) return;
      this.settings[key] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
      this._sync();
      this.onChange(this.settings);
    });
    this.el.querySelector('[data-act="close"]').onclick = () => this.close();
    this.el.querySelector('[data-act="reset"]').onclick = () => {
      Object.assign(this.settings, sanitizeSettings(null));
      this._sync();
      this.onChange(this.settings);
    };
  }

  _sync() {
    for (const input of this.el.querySelectorAll('[data-key]')) {
      const v = this.settings[input.dataset.key];
      if (input.type === 'checkbox') input.checked = v;
      else {
        input.value = String(v);
        this.el.querySelector(`[data-out="${input.dataset.key}"]`).textContent = `${Math.round(v * 100)}%`;
      }
    }
  }

  open() {
    this._sync();
    this.isOpen = true;
    this.el.classList.remove('hidden');
  }

  close() {
    this.isOpen = false;
    this.el.classList.add('hidden');
  }
}

/* Player settings: mouse look, field of view and volume. */
const percent = (v) => `${Math.round(v * 100)}%`;
const SLIDERS = [
  { key: 'sens', label: 'Mouse sensitivity', group: 'Controls', min: 0.2, max: 3, step: 0.05 },
  { key: 'aimSens', label: 'Aiming sensitivity', group: 'Controls', min: 0.2, max: 3, step: 0.05 },
  { key: 'fov', label: 'Field of view', group: 'Picture', min: 75, max: 110, step: 1, normal: 90, show: (v) => `${v}°` },
  { key: 'shake', label: 'Camera shake', group: 'Picture', min: 0, max: 1, step: 0.05 },
  { key: 'master', label: 'Master', group: 'Volume', min: 0, max: 1, step: 0.05 },
  { key: 'sfx', label: 'Effects', group: 'Volume', min: 0, max: 1, step: 0.05 },
  { key: 'music', label: 'Music', group: 'Volume', min: 0, max: 1, step: 0.05 },
  { key: 'voice', label: 'Voices', group: 'Volume', min: 0, max: 1, step: 0.05 },
];

/* Always returns a complete, in-range settings object, whatever was stored. */
export function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {
    invertY: src.invertY === true,
    rawMouse: src.rawMouse !== false, // Without the pointer acceleration of Windows
    headphones: src.headphones !== false, // 3D sound through a model of the head. Loudspeakers sound better without it
  };
  for (const s of SLIDERS) {
    const v = src[s.key];
    out[s.key] = Number.isFinite(v) ? Math.max(s.min, Math.min(s.max, v)) : s.normal ?? 1;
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
    const rows = (group) => `<div class="set-group">${group}</div>${SLIDERS.filter((s) => s.group === group).map(row).join('')}`;
    const tick = (key, label) => `<label class="set-row"><span>${label}</span><input type="checkbox" data-key="${key}" /></label>`;

    this.el = document.createElement('div');
    this.el.id = 'settings-overlay';
    this.el.className = 'overlay-card hidden';
    this.el.innerHTML = `
      <div class="card-panel" role="dialog" aria-label="Settings">
        <h2>Settings</h2>
        ${rows('Controls')}
        ${tick('rawMouse', 'Raw mouse input')}
        ${tick('invertY', 'Invert vertical look')}
        ${rows('Picture')}
        ${rows('Volume')}
        ${tick('headphones', '3D sound for headphones')}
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
    for (const input of this.el.querySelectorAll('input[type="checkbox"]')) input.checked = this.settings[input.dataset.key];
    for (const s of SLIDERS) {
      const v = this.settings[s.key];
      const input = this.el.querySelector(`[data-key="${s.key}"]`);
      input.value = String(v);
      input.style.setProperty('--at', percent((v - s.min) / (s.max - s.min)));
      this.el.querySelector(`[data-out="${s.key}"]`).textContent = (s.show || percent)(v);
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

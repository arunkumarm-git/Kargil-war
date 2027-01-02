/* Checkpoint beacons, state snapshots, and localStorage progress persistence. */
import { THREE } from './three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, disposeObject } from './model-loader.js';
import { sanitizeSettings } from './settings.js';

const STORAGE_KEY = 'kargil-war-progress-v1';

const SAVE_VERSION = 1; // Raise it when a change to a chapter makes its old saves useless

/* Saved games that can still be opened: { [chapterId]: { snapshot, activated, stats, at } } */
function readSaves(raw) {
  const ok = (s) => s?.v === SAVE_VERSION && Number.isFinite(s.at) && Array.isArray(s.activated) && s.snapshot?.chapter
    && ['x', 'y', 'z', 'yaw'].every((k) => Number.isFinite(s.snapshot.player?.[k])) && Array.isArray(s.snapshot.combat?.enemies);
  return Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {}).filter(([, s]) => ok(s)));
}

/* Always complete, whatever was stored. */
export function loadProgress() {
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    /* Storage unavailable or damaged */
  }
  const p = stored && typeof stored === 'object' ? stored : {};
  return {
    completed: Array.isArray(p.completed) ? p.completed : [],
    quality: ['low', 'medium', 'high'].includes(p.quality) ? p.quality : 'high',
    muted: !!p.muted,
    difficulty: p.difficulty === 'standard' ? 'standard' : 'kargil',
    settings: sanitizeSettings(p.settings),
    saves: readSaves(p.saves),
  };
}

/* Returns false when the browser would not keep it. */
export function saveProgress(progress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export class CheckpointSystem {
  constructor(worldGroup, audio) {
    this.worldGroup = worldGroup;
    this.audio = audio;
    this.checkpoints = [];
    this.activeSnapshot = null;
    this.activeId = null;
    this.pulseTime = 0;
    this.onCapture = null; // (save) => void, after every checkpoint
  }

  add({ id, label, x, z, y = null, radius = 3.2, yaw = 0, heightAt = () => 0, isStart = false }) {
    const gy = y !== null ? y : heightAt(x, z);
    const beacon = createAsset('checkpoint');
    beacon.position.set(x + 1.2, gy, z);
    this.worldGroup.add(beacon);

    // The marker is draped over the ground so slopes don't cut through it
    const geo = KargilGraphics.markerGeometry(Math.max(1.45, radius * 0.75));
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, heightAt(x + p.getX(i), z - p.getY(i)) - heightAt(x, z));
    const ring = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        map: KargilGraphics.markerTexture(),
        color: isStart ? 0x8be09e : 0xffb000,
        transparent: true,
        opacity: isStart ? 0.18 : 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, gy + 0.08, z);
    this.worldGroup.add(ring);

    const cp = {
      id,
      label: label || id,
      x,
      y: gy,
      z,
      yaw,
      radius,
      activated: isStart,
      beacon,
      ring,
    };
    this.checkpoints.push(cp);
    return cp;
  }

  captureSnapshot(id, player, combat, chapterData = null) {
    this.activeId = id;
    this.activeSnapshot = {
      id,
      player: player.getSnapshot(),
      combat: combat.getSnapshot(),
      chapter: chapterData ? JSON.parse(JSON.stringify(chapterData)) : null,
    };
    this.onCapture?.({
      v: SAVE_VERSION,
      at: Date.now(),
      snapshot: this.activeSnapshot,
      activated: this.checkpoints.filter((cp) => cp.activated).map((cp) => cp.id),
    });
  }

  /* Takes over a saved game. restore() then puts everything where it was. */
  adopt({ snapshot, activated }) {
    this.activeId = snapshot.id;
    this.activeSnapshot = JSON.parse(JSON.stringify(snapshot));
    for (const cp of this.checkpoints) if (activated.includes(cp.id)) this._light(cp);
  }

  _light(cp) {
    cp.activated = true;
    cp.ring.material.color.setHex(0x8be09e);
    cp.ring.material.opacity = 0.16;
  }

  update(dt, player, combat, { getChapterData, onActivated } = {}) {
    this.pulseTime += dt;
    for (const cp of this.checkpoints) {
      if (!cp.activated) {
        const s = 1 + Math.sin(this.pulseTime * 3.5) * 0.08;
        cp.ring.scale.set(s, s, 1);
        const dist = Math.hypot(player.position.x - cp.x, player.position.z - cp.z);
        if (!player.dead && dist <= cp.radius) {
          this._light(cp);
          const data = getChapterData ? getChapterData() : null;
          this.captureSnapshot(cp.id, player, combat, data);
          this.audio.play('checkpoint');
          if (onActivated) onActivated(cp);
        }
      }
    }
  }

  hasSnapshot() {
    return !!this.activeSnapshot;
  }

  restore(player, combat, restoreChapterData) {
    if (!this.activeSnapshot) return false;
    const snap = this.activeSnapshot;
    player.reset({
      x: snap.player.x,
      y: snap.player.y,
      z: snap.player.z,
      yaw: snap.player.yaw,
      health: player.maxHealth,
      ammo: Math.max(snap.player.ammo, player.magSize),
      reserve: Math.max(snap.player.reserve, 40),
    });
    combat.restoreSnapshot(snap.combat);
    if (restoreChapterData && snap.chapter) {
      restoreChapterData(JSON.parse(JSON.stringify(snap.chapter)));
    }
    return true;
  }

  clear() {
    for (const cp of this.checkpoints) {
      this.worldGroup.remove(cp.beacon);
      this.worldGroup.remove(cp.ring);
      disposeObject(cp.beacon);
      disposeObject(cp.ring);
    }
    this.checkpoints = [];
    this.activeSnapshot = null;
    this.activeId = null;
  }
}

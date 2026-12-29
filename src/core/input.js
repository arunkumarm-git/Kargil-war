/* Bulletproof 360° keyboard + mouse input manager:
   - Skips only the first 2 Chromium Pointer Lock transition frames (where warp spikes occur)
     instead of dropping fast flicks!
   - Allows smooth fast turns (up to ±140 per event / ±220 per frame).
   - Gentle controlled edge-look fallback ONLY in the outer 18px strip if unlocked,
     so you are never stuck against your monitor edge! */
export class InputSystem {
  constructor(domElement) {
    this.dom = domElement;
    this.keys = new Set();
    this.justPressed = new Set();
    this.mouseDown = new Set();
    this.pointerLocked = false;
    this.enabled = false;
    this.lookDX = 0;
    this.lookDY = 0;
    this.wheelDelta = 0;
    this.shotQueued = false;
    this.hasPointerPos = false;
    this.lastX = 0;
    this.lastY = 0;
    this.edgeTurnX = 0;
    this.lockDenied = false;
    this._ignoreLockEvents = 0;
    this.onAnyGesture = null;

    this._bindEvents();
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (this.onAnyGesture) this.onAnyGesture();
      const code = e.code;
      if (
        ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(code) &&
        this.enabled
      ) {
        e.preventDefault();
      }
      if (!this.keys.has(code)) this.justPressed.add(code);
      this.keys.add(code);
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.dom;
      this.hasPointerPos = false;
      this.edgeTurnX = 0;
      this.lookDX = 0;
      this.lookDY = 0;
      // Ignore first 2 mousemove events right after lock transition (where Chrome fires warp spikes)
      this._ignoreLockEvents = 2;
      if (!this.pointerLocked) {
        this.mouseDown.delete(0);
      }
    };

    this._onPointerLockError = () => {
      this.lockDenied = true;
    };

    this._onMouseDown = (e) => {
      if (this.onAnyGesture) this.onAnyGesture();
      if (!this.enabled) return;
      this.mouseDown.add(e.button);
      if (e.button === 1) {
        e.preventDefault(); // No browser auto-scroll
        this.justPressed.add('MouseMiddle');
      }
      if (e.button === 0) {
        if (!this.pointerLocked && !this.lockDenied) {
          this.requestPointerLock();
        }
        this.shotQueued = true;
      }
    };

    this._onMouseUp = (e) => {
      this.mouseDown.delete(e.button);
    };

    this._onMouseMove = (e) => {
      if (!this.enabled) return;
      if (this._ignoreLockEvents > 0) {
        this._ignoreLockEvents -= 1;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        return;
      }

      if (this.pointerLocked) {
        const mx = e.movementX || 0;
        const my = e.movementY || 0;
        // Clamp only extreme >400px driver glitches; keep real fast flicks silky smooth!
        if (Math.abs(mx) > 400 || Math.abs(my) > 400) return;
        this.lookDX += Math.max(-140, Math.min(140, mx));
        this.lookDY += Math.max(-140, Math.min(140, my));
        this.edgeTurnX = 0;
      } else {
        if (!this.hasPointerPos) {
          this.lastX = e.clientX;
          this.lastY = e.clientY;
          this.hasPointerPos = true;
          return;
        }
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (Math.abs(dx) <= 280 && Math.abs(dy) <= 280) {
          this.lookDX += Math.max(-110, Math.min(110, dx));
          this.lookDY += Math.max(-110, Math.min(110, dy));
        }

        // Gentle controlled edge-turn ONLY in outer 18px strip when browser isn't pointer-locked
        const w = window.innerWidth || 1280;
        if (e.clientX < 18) this.edgeTurnX = -1;
        else if (e.clientX > w - 18) this.edgeTurnX = 1;
        else this.edgeTurnX = 0;
      }
    };

    this._onMouseLeave = () => {
      this.hasPointerPos = false;
      this.edgeTurnX = 0;
    };

    this._onWheel = (e) => {
      if (!this.enabled) return;
      this.wheelDelta += Math.sign(e.deltaY);
    };

    this._onContextMenu = (e) => {
      if (this.enabled) e.preventDefault();
    };

    this._onBlur = () => {
      this.clearState();
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    document.addEventListener('pointerlockerror', this._onPointerLockError);
    this.dom.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    this.dom.addEventListener('mouseleave', this._onMouseLeave);
    this.dom.addEventListener('wheel', this._onWheel, { passive: true });
    this.dom.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('blur', this._onBlur);
  }

  requestPointerLock() {
    if (document.pointerLockElement !== this.dom && this.dom.requestPointerLock) {
      try {
        const result = this.dom.requestPointerLock();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {
            this.lockDenied = true;
          });
        }
      } catch {
        this.lockDenied = true;
      }
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement === this.dom && document.exitPointerLock) {
      try {
        document.exitPointerLock();
      } catch {
        /* ignore */
      }
    }
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    if (!this.enabled) this.clearState();
  }

  clearState() {
    this.keys.clear();
    this.justPressed.clear();
    this.mouseDown.clear();
    this.lookDX = 0;
    this.lookDY = 0;
    this.wheelDelta = 0;
    this.shotQueued = false;
    this.hasPointerPos = false;
    this.edgeTurnX = 0;
  }

  isDown(code) {
    return this.enabled && this.keys.has(code);
  }

  consumeJustPressed(code) {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
  }

  consumeGlobalJustPressed(code) {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
  }

  isAiming() {
    return this.enabled && (this.mouseDown.has(2) || this.keys.has('Tab'));
  }

  isFiringHeld() {
    return this.enabled && this.mouseDown.has(0);
  }

  consumeShot() {
    if (!this.enabled) return false;
    if (this.shotQueued) {
      this.shotQueued = false;
      return true;
    }
    return false;
  }

  consumeLook() {
    const edge = this.pointerLocked ? 0 : this.edgeTurnX * 7.5;
    const out = {
      dx: Math.max(-220, Math.min(220, this.lookDX + edge)),
      dy: Math.max(-220, Math.min(220, this.lookDY)),
      wheel: this.wheelDelta,
    };
    this.lookDX = 0;
    this.lookDY = 0;
    this.wheelDelta = 0;
    return out;
  }

  endFrame() {
    this.justPressed.clear();
  }

  getMoveAxes() {
    if (!this.enabled) return { x: 0, z: 0 };
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    document.removeEventListener('pointerlockerror', this._onPointerLockError);
    this.dom.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    this.dom.removeEventListener('mouseleave', this._onMouseLeave);
    this.dom.removeEventListener('wheel', this._onWheel, { passive: true });
    this.dom.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('blur', this._onBlur);
  }
}

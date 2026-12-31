/* Keyboard and mouse.
   - The mouse is read raw where the browser allows it: no pointer acceleration, and nothing is cut off a fast turn.
   - Otherwise the first 2 events after the pointer is locked are skipped, and single jumps are cut to ±140
     (±220 a frame), because Chromium can report false ones.
   - While the pointer is not locked, the outer 18px of the window turn the view, so the edge never stops him. */
const RAW_EVENT = 1500; // More than a hand can do between two frames
const RETRY = 1300; // Milliseconds before the browser allows a new lock after the player pressed Esc

export class InputSystem {
  constructor(domElement) {
    this.dom = domElement;
    this.wantRaw = true;
    this.raw = false; // The current lock delivers raw movement
    this.onLockLost = null; // The player or the browser released the pointer, not the game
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
    this._releasing = false;
    this._asking = false;
    this._wanted = false;
    this._lostAt = -Infinity;
    this.onAnyGesture = null;

    this._bindEvents();
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (this.onAnyGesture) this.onAnyGesture();
      const code = e.code;
      if (code === 'Escape' && performance.now() - this._lostAt < 200) return; // The press that released the pointer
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
      const lost = this.pointerLocked && document.pointerLockElement !== this.dom && !this._releasing;
      this.pointerLocked = document.pointerLockElement === this.dom;
      this._releasing = false;
      this.hasPointerPos = false;
      this.edgeTurnX = 0;
      this.lookDX = 0;
      this.lookDY = 0;
      // Ignore first 2 mousemove events right after lock transition (where Chrome fires warp spikes)
      this._ignoreLockEvents = 2;
      if (!this.pointerLocked) {
        this.mouseDown.delete(0);
      }
      if (lost) {
        this._lostAt = performance.now();
        this.onLockLost?.();
      }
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
        if (this.raw) {
          this.lookDX += Math.max(-RAW_EVENT, Math.min(RAW_EVENT, mx));
          this.lookDY += Math.max(-RAW_EVENT, Math.min(RAW_EVENT, my));
          return;
        }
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
      this.wheelDelta += Math.max(-1, Math.min(1, e.deltaY / 100)); // 1 for each notch; touchpads send many small steps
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
    this.dom.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    this.dom.addEventListener('mouseleave', this._onMouseLeave);
    this.dom.addEventListener('wheel', this._onWheel, { passive: true });
    this.dom.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('blur', this._onBlur);
  }

  /* Takes the pointer for looking around, raw if possible. The browser may refuse for a moment after Esc,
     so it asks once more. A click on the picture always asks again. */
  async requestPointerLock(again = true) {
    this._wanted = true;
    if (document.pointerLockElement === this.dom || !this.dom.requestPointerLock || this._asking) return;
    this._asking = true;
    let locked = false;
    for (const raw of this.wantRaw ? [true, false] : [false]) {
      try {
        const asked = this.dom.requestPointerLock(raw ? { unadjustedMovement: true } : undefined);
        await asked;
        this.raw = raw && !!asked; // Older browsers return nothing, and ignore the wish
        locked = true;
        break;
      } catch (err) {
        if (raw && err?.name === 'NotSupportedError') continue; // This system cannot read the mouse raw
        break;
      }
    }
    this._asking = false;
    this.lockDenied = !locked;
    if (!locked && again) {
      setTimeout(() => { if (this._wanted && this.enabled && !this.pointerLocked) this.requestPointerLock(false); }, RETRY);
    }
  }

  exitPointerLock() {
    this._wanted = false;
    if (document.pointerLockElement !== this.dom) return;
    this._releasing = true;
    document.exitPointerLock();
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
    const most = this.pointerLocked && this.raw ? RAW_EVENT * 2 : 220;
    const out = {
      dx: Math.max(-most, Math.min(most, this.lookDX + edge)),
      dy: Math.max(-most, Math.min(most, this.lookDY)),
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
    this.dom.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    this.dom.removeEventListener('mouseleave', this._onMouseLeave);
    this.dom.removeEventListener('wheel', this._onWheel, { passive: true });
    this.dom.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('blur', this._onBlur);
  }
}

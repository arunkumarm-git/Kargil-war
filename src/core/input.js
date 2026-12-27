/* Keyboard + mouse input manager.
   Supports Pointer Lock during play AND drag-to-look fallback if Pointer Lock is unavailable. */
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
    this.isDragging = false;
    this.lastX = 0;
    this.lastY = 0;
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
      if (!this.pointerLocked) this.mouseDown.delete(0);
    };

    this._onMouseDown = (e) => {
      if (this.onAnyGesture) this.onAnyGesture();
      if (!this.enabled) return;
      this.mouseDown.add(e.button);
      if (e.button === 0) {
        this.isDragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (this.pointerLocked) {
          this.shotQueued = true;
        }
      }
    };

    this._onMouseUp = (e) => {
      this.mouseDown.delete(e.button);
      if (e.button === 0) {
        // Click without significant drag also fires when not pointer-locked
        if (!this.pointerLocked && this.enabled && this.isDragging && this._dragDist < 6) {
          this.shotQueued = true;
        }
        this.isDragging = false;
        this._dragDist = 0;
      }
    };

    this._onMouseMove = (e) => {
      if (!this.enabled) return;
      if (this.pointerLocked) {
        this.lookDX += e.movementX || 0;
        this.lookDY += e.movementY || 0;
      } else if (this.isDragging || (e.buttons & 1) || (e.buttons & 2)) {
        const dx = e.movementX || e.clientX - this.lastX;
        const dy = e.movementY || e.clientY - this.lastY;
        this._dragDist = (this._dragDist || 0) + Math.hypot(dx, dy);
        this.lookDX += dx * 1.15;
        this.lookDY += dy * 1.15;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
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
    this.dom.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    this.dom.addEventListener('wheel', this._onWheel, { passive: true });
    this.dom.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('blur', this._onBlur);
  }

  requestPointerLock() {
    if (document.pointerLockElement !== this.dom && this.dom.requestPointerLock) {
      try {
        const result = this.dom.requestPointerLock();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch {
        /* Fallback drag-to-look remains active */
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
    if (!this.enabled) {
      this.clearState();
    }
  }

  clearState() {
    this.keys.clear();
    this.justPressed.clear();
    this.mouseDown.clear();
    this.lookDX = 0;
    this.lookDY = 0;
    this.wheelDelta = 0;
    this.shotQueued = false;
    this.isDragging = false;
    this._dragDist = 0;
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
    return this.enabled && (this.mouseDown.has(2) || this.keys.has('KeyV'));
  }

  isFiringHeld() {
    return this.enabled && this.pointerLocked && this.mouseDown.has(0);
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
    const out = { dx: this.lookDX, dy: this.lookDY, wheel: this.wheelDelta };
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
    this.dom.removeEventListener('wheel', this._onWheel);
    this.dom.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('blur', this._onBlur);
  }
}

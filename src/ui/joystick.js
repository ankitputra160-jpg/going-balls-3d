// joystick.js — Smooth Virtual Joystick (0.12 Deadzone + Nonlinear Curve) + Keyboard Controller
export function applyPrecisionCurve(v, deadzone = 0.12, power = 1.75) {
  const abs = Math.abs(v);
  if (abs <= deadzone) return 0;
  const scaled = (abs - deadzone) / (1 - deadzone);
  return Math.sign(v) * Math.pow(scaled, power);
}

export class InputController {
  constructor(zoneEl, knobEl, onInputChange) {
    this.zoneEl = zoneEl;
    this.knobEl = knobEl;
    this.onInputChange = onInputChange;

    this.pointerId = null;
    this.centerX = 0;
    this.centerY = 0;
    this.maxRadius = 48;
    this.joyVec = { x: 0, y: 0 };
    this.keys = new Set();

    this._bindEvents();
  }

  _bindEvents() {
    this.zoneEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.pointerId = e.pointerId;
      try { this.zoneEl.setPointerCapture(e.pointerId); } catch { /* synthetic/fallback pointer */ }
      const rect = this.zoneEl.getBoundingClientRect();
      this.centerX = rect.left + rect.width / 2;
      this.centerY = rect.top + rect.height / 2;
      this.maxRadius = Math.max(32, rect.width * 0.42);
      this._updatePointer(e.clientX, e.clientY);
    });

    const endPointer = (e) => {
      if (e.pointerId !== this.pointerId) return;
      this.pointerId = null;
      this.joyVec.x = 0;
      this.joyVec.y = 0;
      this.knobEl.style.transform = 'translate(0px, 0px)';
      this._emit();
    };

    this.zoneEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointerId) return;
      e.preventDefault();
      this._updatePointer(e.clientX, e.clientY);
    });

    this.zoneEl.addEventListener('pointerup', endPointer);
    this.zoneEl.addEventListener('pointercancel', endPointer);

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
        this.keys.add(e.code);
        this._emit();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (this.keys.delete(e.code)) {
        this._emit();
      }
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.joyVec.x = 0;
      this.joyVec.y = 0;
      this.knobEl.style.transform = 'translate(0px, 0px)';
      this._emit();
    });
  }

  _updatePointer(px, py) {
    let dx = px - this.centerX;
    let dy = py - this.centerY;
    const dist = Math.hypot(dx, dy);
    if (dist > this.maxRadius) {
      dx = (dx / dist) * this.maxRadius;
      dy = (dy / dist) * this.maxRadius;
    }
    this.knobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    this.joyVec.x = applyPrecisionCurve(dx / this.maxRadius, 0.12, 1.75);
    // Screen up (negative dy) = positive forward throttle
    this.joyVec.y = applyPrecisionCurve(-dy / this.maxRadius, 0.12, 1.5);
    this._emit();
  }

  _emit() {
    let kx = 0;
    let ky = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) kx -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) kx += 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) ky += 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) ky -= 1;

    const x = Math.max(-1, Math.min(1, this.joyVec.x + kx));
    const y = Math.max(-1, Math.min(1, this.joyVec.y + ky));
    this.onInputChange(x, y);
  }
}

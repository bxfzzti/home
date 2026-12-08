// Lightweight WWDC Fluid Interfaces physics primitives (zero external dependencies)

let _reducedMotionMql = null;
let _reducedMotionCached = false;

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  if (_reducedMotionMql === null) {
    _reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
    _reducedMotionCached = _reducedMotionMql.matches;
    const onChange = (e) => {
      _reducedMotionCached = Boolean(e.matches);
    };
    if (typeof _reducedMotionMql.addEventListener === 'function') {
      _reducedMotionMql.addEventListener('change', onChange);
    } else if (typeof _reducedMotionMql.addListener === 'function') {
      _reducedMotionMql.addListener(onChange);
    }
  }
  return _reducedMotionCached;
}

/**
 * Apple official exponential-decay momentum projection.
 * @param {number} initialVelocity px/s
 * @param {number} decelerationRate 0.992 default (snappy sheet feel)
 */
export function project(initialVelocity, decelerationRate = 0.992) {
  return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Apple progressive rubber-band resistance past a boundary.
 * @param {number} overshoot signed distance past boundary
 * @param {number} dimension reference dimension (e.g. sheet height)
 * @param {number} constant 0.55 default
 */
export function rubberband(overshoot, dimension, constant = 0.55) {
  const dim = Math.max(1, dimension);
  return (overshoot * dim * constant) / (dim + constant * Math.abs(overshoot));
}

/**
 * Velocity tracker keeping recent pointer samples (~90ms window).
 */
export class VelocityTracker {
  constructor(windowMs = 90) {
    this.windowMs = windowMs;
    this.samples = [];
  }

  reset(value, time = performance.now()) {
    this.samples = [{ value, time }];
  }

  add(value, time = performance.now()) {
    this.samples.push({ value, time });
    const cutoff = time - this.windowMs;
    while (this.samples.length > 2 && this.samples[0].time < cutoff) {
      this.samples.shift();
    }
  }

  getVelocity(now = performance.now()) {
    if (this.samples.length < 2) return 0;
    const last = this.samples[this.samples.length - 1];
    // If finger paused > 70ms before releasing, velocity is effectively 0
    if (now - last.time > 70) return 0;
    const first = this.samples[0];
    const dt = (last.time - first.time) / 1000;
    if (dt <= 0.001) return 0;
    return (last.value - first.value) / dt;
  }
}

/**
 * AppleSpring parameterized by damping ratio and response (seconds).
 *   w0 = 2 * PI / response
 *   k  = w0 * w0
 *   c  = 2 * damping * w0
 * Interruptible by design: re-targeting continues from live value & velocity.
 */
export class AppleSpring {
  constructor({
    value = 0,
    damping = 1.0,
    response = 0.34,
    precision = 0.25,
    velocityPrecision = 1.5,
    onUpdate = null,
    onComplete = null,
  } = {}) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.damping = damping;
    this.response = response;
    this.precision = precision;
    this.velocityPrecision = velocityPrecision;
    this.onUpdate = onUpdate;
    this.onComplete = onComplete;
    this._raf = 0;
    this._lastTime = 0;
    this.running = false;
  }

  _stepPhysics(dt) {
    const response = Math.max(0.05, this.response);
    const w0 = (2 * Math.PI) / response;
    const k = w0 * w0;
    const c = 2 * this.damping * w0;

    // Sub-step for numerical stability across frame drops
    const maxStep = 1 / 240;
    let remaining = Math.min(dt, 0.05);
    while (remaining > 0) {
      const h = Math.min(remaining, maxStep);
      const disp = this.value - this.target;
      const acc = -k * disp - c * this.velocity;
      this.velocity += acc * h;
      this.value += this.velocity * h;
      remaining -= h;
    }
  }

  setTarget(target, opts = {}) {
    if (opts.damping !== undefined) this.damping = opts.damping;
    if (opts.response !== undefined) this.response = opts.response;
    if (opts.velocity !== undefined) this.velocity = opts.velocity;
    if (opts.onUpdate !== undefined) this.onUpdate = opts.onUpdate;
    if (opts.onComplete !== undefined) this.onComplete = opts.onComplete;

    this.target = target;

    if (opts.immediate) {
      this.jump(target);
      if (this.onUpdate) this.onUpdate(this.value, 0);
      if (this.onComplete) this.onComplete(this.value);
      return;
    }

    if (!this.running) {
      this.running = true;
      this._lastTime = performance.now();
      const tick = (now) => {
        if (!this.running) return;
        const dt = Math.max(0.001, (now - this._lastTime) / 1000);
        this._lastTime = now;

        this._stepPhysics(dt);

        const settled =
          Math.abs(this.target - this.value) <= this.precision &&
          Math.abs(this.velocity) <= this.velocityPrecision;

        if (settled) {
          this.value = this.target;
          this.velocity = 0;
          this.running = false;
          this._raf = 0;
          if (this.onUpdate) this.onUpdate(this.value, 0);
          if (this.onComplete) this.onComplete(this.value);
          return;
        }

        if (this.onUpdate) this.onUpdate(this.value, this.velocity);
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    }
  }

  jump(value) {
    this.stop();
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }

  stop() {
    this.running = false;
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
  }
}

/**
 * Spring-driven sliding pill indicator for segmented controls.
 * Supports rapid mid-flight reversals without snapping or jumping.
 */
export function attachSegmentedIndicator(container, activeSelector = '.active') {
  if (!container) return { sync() {} };
  let pill = container.querySelector(':scope > .seg-indicator');
  if (!pill) {
    pill = document.createElement('span');
    pill.className = 'seg-indicator';
    pill.setAttribute('aria-hidden', 'true');
    container.prepend(pill);
  }

  let initialized = false;
  const xSpring = new AppleSpring({
    damping: 1.0,
    response: 0.3,
    precision: 0.2,
    velocityPrecision: 1,
    onUpdate: (x) => {
      pill.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    },
  });
  const wSpring = new AppleSpring({
    damping: 1.0,
    response: 0.3,
    precision: 0.2,
    velocityPrecision: 1,
    onUpdate: (w) => {
      pill.style.width = `${Math.max(0, w).toFixed(2)}px`;
    },
  });

  function sync(immediate = false) {
    const active = container.querySelector(activeSelector);
    if (!active) {
      pill.style.opacity = '0';
      return;
    }
    const cRect = container.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    if (cRect.width === 0 || aRect.width === 0) return;

    const targetX = aRect.left - cRect.left;
    const targetW = aRect.width;
    pill.style.height = `${aRect.height.toFixed(2)}px`;
    pill.style.top = `${(aRect.top - cRect.top).toFixed(2)}px`;
    pill.style.opacity = '1';

    const snapNow = immediate || !initialized || prefersReducedMotion();
    initialized = true;
    xSpring.setTarget(targetX, { immediate: snapNow });
    wSpring.setTarget(targetW, { immediate: snapNow });
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => sync(true));
    ro.observe(container);
  }
  window.addEventListener('resize', () => sync(true), { passive: true });

  return { sync };
}

import {
  DEFAULT_INPUT,
  formatYuan,
  formatWan,
  estimateExtraCost,
  buildViewModel,
  buildBudgetGuide,
  buildCompareSnapshot,
  buildSummaryText,
  buildAiSkillPrompt,
  encodeShareQuery,
  decodeShareQuery,
} from './ledger-core.mjs';

import {
  AppleSpring,
  VelocityTracker,
  project,
  rubberband,
  prefersReducedMotion,
  attachSegmentedIndicator,
} from './spring.mjs';

const STORAGE_KEY = 'ffp_web_state_v8';
const COMPARE_KEY = 'ffp_web_compare_v8';
const el = (id) => document.getElementById(id);

let state = { ...DEFAULT_INPUT };
let mode = 'stress'; // 'stress' | 'budget'
let savedHouses = [];
let lastVm = null;
let lastBudget = null;

function round2(n) {
  return Math.round(n * 100) / 100;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function loadInitialState() {
  try {
    const rawCompare = window.localStorage.getItem(COMPARE_KEY);
    if (rawCompare) {
      const parsed = JSON.parse(rawCompare);
      if (Array.isArray(parsed)) savedHouses = parsed.slice(0, 3);
    }
  } catch {
    // Ignore storage read errors.
  }

  const fromUrl = decodeShareQuery(window.location.search);
  if (fromUrl) {
    state = { ...DEFAULT_INPUT, ...fromUrl };
    return;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem('ffp_web_state_v7');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state = { ...DEFAULT_INPUT, ...parsed };
      }
    }
  } catch {
    // Ignore storage read errors.
  }
}

function saveState() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors.
  }
}

function saveCompareList() {
  try {
    window.localStorage.setItem(COMPARE_KEY, JSON.stringify(savedHouses));
  } catch {
    // Ignore storage errors.
  }
}

function showToast(msg) {
  const t = el('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove('show'), 2400);
}

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    showToast(okMsg);
  }
}

function setTotalIncome(total) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const curPrimary = Math.max(0, Number(state.primaryInc) || 0);
  const curSpouse = Math.max(0, Number(state.spouseInc) || 0);
  const curSum = curPrimary + curSpouse;
  const ratio = curSum > 0 ? curPrimary / curSum : 0.64;
  state.primaryInc = round2(safeTotal * ratio);
  state.spouseInc = round2(Math.max(0, safeTotal - state.primaryInc));
}

function setTotalExpenses(total) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const curMandatory = Math.max(0, Number(state.mandatory) || 0);
  const curFlex = Math.max(0, Number(state.flex) || 0);
  const curSum = curMandatory + curFlex;
  const ratio = curSum > 0 ? curMandatory / curSum : 0.7;
  state.mandatory = round2(safeTotal * ratio);
  state.flex = round2(Math.max(0, safeTotal - state.mandatory));
}

function updatePrice(newPrice) {
  const oldPrice = Number(state.price) || 300;
  const oldDown = Number(state.down) || 0;
  const ratio = oldPrice > 0 ? oldDown / oldPrice : 0.33;
  const p = Math.max(10, Math.min(5000, Math.round(newPrice)));
  state.price = p;
  if (!state.lockReserveToDown) {
    state.down = Math.min(p, Math.max(0, Math.round((p * ratio) / 5) * 5));
  }
  if (state.autoExtra) {
    state.extra = estimateExtraCost(p, state.extraPreset);
  }
}

/* ============================================================================
 * 1. INTERRUPTIBLE APPLE BOTTOM SHEET CONTROLLER (WWDC Fluid Interfaces)
 * ============================================================================ */
function createSheetController() {
  const backdrop = el('sheetBackdrop');
  const viewport = el('appViewport');
  let activeSheet = null;
  let sheetHeight = 420;
  let currentY = 420;
  let isClosing = false;
  let isDragging = false;
  let activePointerId = null;
  let grabOffset = 0;
  const tracker = new VelocityTracker(90);
  const onOpenCallbacks = new Map();

  const spring = new AppleSpring({
    value: 420,
    damping: 1.0,
    response: 0.34,
    precision: 0.4,
    velocityPrecision: 2.0,
    onUpdate: (y) => {
      currentY = y;
      applySheetVisuals(y);
    },
    onComplete: (y) => {
      currentY = y;
      if (isClosing) {
        finishClose();
      }
    },
  });

  function applySheetVisuals(y) {
    if (!activeSheet) return;
    if (prefersReducedMotion()) {
      const p = isClosing ? 0 : 1;
      backdrop.style.opacity = String(p);
      return;
    }
    activeSheet.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    const p = clamp(1 - y / Math.max(1, sheetHeight), 0, 1);
    backdrop.style.opacity = p.toFixed(3);
    const scale = 1 - p * 0.048;
    const radius = p * 18;
    viewport.style.transform = p > 0.002 ? `scale(${scale.toFixed(4)})` : '';
    viewport.style.borderRadius = p > 0.002 ? `${radius.toFixed(1)}px` : '';
    viewport.style.overflow = p > 0.002 ? 'hidden' : '';
  }

  function finishClose() {
    if (!activeSheet) return;
    activeSheet.classList.remove('is-mounted', 'is-reduced-open');
    activeSheet.setAttribute('aria-hidden', 'true');
    backdrop.classList.remove('is-active');
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.style.opacity = '0';
    viewport.style.transform = '';
    viewport.style.borderRadius = '';
    viewport.style.overflow = '';
    document.body.style.overflow = '';
    activeSheet = null;
    isClosing = false;
    isDragging = false;
    activePointerId = null;
  }

  function open(sheetEl) {
    if (!sheetEl) return;
    if (activeSheet && activeSheet !== sheetEl) {
      spring.stop();
      finishClose();
    }
    const wasSameClosing = activeSheet === sheetEl && isClosing;
    activeSheet = sheetEl;
    isClosing = false;
    activeSheet.classList.add('is-mounted');
    activeSheet.setAttribute('aria-hidden', 'false');
    backdrop.classList.add('is-active');
    backdrop.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    sheetHeight = Math.max(220, activeSheet.getBoundingClientRect().height || 420);

    if (prefersReducedMotion()) {
      activeSheet.style.transform = 'translate3d(0, 0, 0)';
      requestAnimationFrame(() => {
        if (activeSheet === sheetEl && !isClosing) {
          sheetEl.classList.add('is-reduced-open');
          backdrop.style.opacity = '1';
        }
      });
    } else {
      if (!wasSameClosing) {
        currentY = sheetHeight + 24;
        spring.jump(currentY);
        applySheetVisuals(currentY);
      }
      spring.setTarget(0, { damping: 1.0, response: 0.34 });
    }

    const cb = onOpenCallbacks.get(sheetEl.id);
    if (cb) requestAnimationFrame(() => cb());
  }

  function close(velocity = 0) {
    if (!activeSheet) return;
    isClosing = true;
    if (prefersReducedMotion()) {
      activeSheet.classList.remove('is-reduced-open');
      backdrop.style.opacity = '0';
      const closingRef = activeSheet;
      setTimeout(() => {
        if (activeSheet === closingRef && isClosing) finishClose();
      }, 190);
      return;
    }
    // NOTE: Never disable pointer-events while closing so user can grab mid-flight!
    sheetHeight = Math.max(220, activeSheet.getBoundingClientRect().height || sheetHeight);
    spring.setTarget(sheetHeight + 28, {
      damping: 1.0,
      response: 0.32,
      velocity,
    });
  }

  function attachSheetDrag(sheetEl) {
    const bodyEl = sheetEl.querySelector('.sheet-body');

    sheetEl.addEventListener('pointerdown', (e) => {
      if (activeSheet !== sheetEl) return;
      if (prefersReducedMotion()) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      // Do not steal taps on interactive controls inside the sheet header/body
      const interactive = e.target.closest('button, input, a, [role="button"]');
      const dragZone = e.target.closest('[data-sheet-drag]');
      if (interactive && !dragZone) return;
      if (interactive && dragZone) return;
      // Allow dragging from body only when scrolled to top (or if sheet is mid-close!)
      if (!dragZone && !isClosing && bodyEl && bodyEl.scrollTop > 2) return;

      // Interrupt any active open/close spring immediately and keep live currentY
      spring.stop();
      isClosing = false;
      isDragging = true;
      activePointerId = e.pointerId;
      sheetHeight = Math.max(220, sheetEl.getBoundingClientRect().height || sheetHeight);
      grabOffset = e.clientY - currentY;
      tracker.reset(currentY, performance.now());
      try {
        sheetEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic events
      }
    });

    sheetEl.addEventListener('pointermove', (e) => {
      if (!isDragging || activeSheet !== sheetEl || e.pointerId !== activePointerId) return;
      const rawY = e.clientY - grabOffset;
      const nextY = rawY < 0 ? rubberband(rawY, sheetHeight, 0.55) : rawY;
      currentY = nextY;
      spring.jump(nextY);
      tracker.add(nextY, performance.now());
      applySheetVisuals(nextY);
    });

    const endDrag = (e) => {
      if (!isDragging || activeSheet !== sheetEl || e.pointerId !== activePointerId) return;
      isDragging = false;
      activePointerId = null;
      const vy = tracker.getVelocity(performance.now());
      const projectedY = currentY + project(vy, 0.992);
      if (projectedY > sheetHeight * 0.35) {
        close(vy);
      } else {
        isClosing = false;
        const hasMomentum = Math.abs(vy) > 180;
        spring.setTarget(0, {
          damping: hasMomentum ? 0.82 : 1.0,
          response: 0.34,
          velocity: vy,
        });
      }
    };

    sheetEl.addEventListener('pointerup', endDrag);
    sheetEl.addEventListener('pointercancel', endDrag);

    sheetEl.querySelectorAll('[data-sheet-close]').forEach((btn) => {
      btn.addEventListener('click', () => close(0));
    });
  }

  backdrop.addEventListener('click', () => close(0));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeSheet) close(0);
  });

  document.querySelectorAll('.apple-sheet').forEach(attachSheetDrag);

  return {
    open,
    close,
    onOpen(id, fn) {
      onOpenCallbacks.set(id, fn);
    },
    isOpen: () => Boolean(activeSheet && !isClosing),
  };
}

/* ============================================================================
 * 2. ANCHORED POPOVER (Origin-aware scale from ? button)
 * ============================================================================ */
function createAnchoredPopover() {
  const pop = el('helpPopover');
  const popText = el('helpPopoverText');
  let activeTrigger = null;

  const progressSpring = new AppleSpring({
    value: 0,
    damping: 1.0,
    response: 0.26,
    precision: 0.005,
    velocityPrecision: 0.02,
    onUpdate: (p) => {
      const clamped = clamp(p, 0, 1);
      pop.style.opacity = clamped.toFixed(3);
      if (!prefersReducedMotion()) {
        const s = 0.84 + clamped * 0.16;
        pop.style.transform = `scale(${s.toFixed(4)})`;
      }
    },
    onComplete: (p) => {
      if (p <= 0.01) {
        pop.classList.remove('is-open');
        pop.setAttribute('aria-hidden', 'true');
      }
    },
  });

  function close() {
    if (!activeTrigger) return;
    activeTrigger.setAttribute('aria-expanded', 'false');
    activeTrigger = null;
    if (prefersReducedMotion()) {
      pop.style.opacity = '0';
      pop.classList.remove('is-open');
      pop.setAttribute('aria-hidden', 'true');
      return;
    }
    progressSpring.setTarget(0);
  }

  function toggle(triggerBtn, text) {
    if (activeTrigger === triggerBtn) {
      close();
      return;
    }
    if (activeTrigger) activeTrigger.setAttribute('aria-expanded', 'false');
    activeTrigger = triggerBtn;
    triggerBtn.setAttribute('aria-expanded', 'true');

    popText.textContent = text;
    pop.classList.add('is-open');
    pop.setAttribute('aria-hidden', 'false');

    // Measure and anchor to trigger's viewport rect
    const tRect = triggerBtn.getBoundingClientRect();
    const pRect = pop.getBoundingClientRect();
    const pw = pRect.width || 240;
    const ph = pRect.height || 76;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = tRect.left + tRect.width / 2 - pw / 2;
    left = clamp(left, 12, vw - pw - 12);

    const spaceBelow = vh - tRect.bottom;
    const placeAbove = spaceBelow < ph + 16 && tRect.top > ph + 16;
    const top = placeAbove ? tRect.top - ph - 8 : tRect.bottom + 8;

    const originX = clamp(tRect.left + tRect.width / 2 - left, 14, pw - 14);
    const originY = placeAbove ? ph + 6 : -6;

    pop.style.left = `${left.toFixed(1)}px`;
    pop.style.top = `${top.toFixed(1)}px`;
    pop.style.transformOrigin = `${originX.toFixed(1)}px ${originY.toFixed(1)}px`;

    if (prefersReducedMotion()) {
      pop.style.opacity = '1';
      return;
    }
    progressSpring.setTarget(1);
  }

  document.addEventListener('pointerdown', (e) => {
    if (!activeTrigger) return;
    if (e.target === activeTrigger || pop.contains(e.target)) return;
    close();
  });
  window.addEventListener('scroll', close, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return { toggle, close };
}

/* ============================================================================
 * 3. SPRING ACCORDION FOR RISK CARDS (Zero [hidden] hard jumps)
 * ============================================================================ */
function createRiskAccordions() {
  const configs = [
    { key: 'careerOn', cardId: 'cardCareer', wrapId: 'careerBodyWrap', bodyId: 'careerBody' },
    { key: 'eduOn', cardId: 'cardEdu', wrapId: 'eduBodyWrap', bodyId: 'eduBody' },
    { key: 'oneOffOn', cardId: 'cardOneOff', wrapId: 'oneOffBodyWrap', bodyId: 'oneOffBody' },
    { key: 'rateOn', cardId: 'cardRate', wrapId: 'rateBodyWrap', bodyId: 'rateBody' },
  ];

  const items = configs.map((cfg) => {
    const card = el(cfg.cardId);
    const wrap = el(cfg.wrapId);
    const body = el(cfg.bodyId);
    const head = card.querySelector('.risk-head');
    let lastOpen = null;

    const hSpring = new AppleSpring({
      value: 0,
      damping: 1.0,
      response: 0.32,
      precision: 0.5,
      velocityPrecision: 2,
      onUpdate: (h) => {
        const safeH = Math.max(0, h);
        wrap.style.height = `${safeH.toFixed(1)}px`;
        const fullH = Math.max(1, body.scrollHeight);
        wrap.style.opacity = clamp(safeH / fullH, 0, 1).toFixed(3);
      },
      onComplete: (h) => {
        if (lastOpen && h > 1) {
          wrap.style.height = 'auto';
          wrap.style.opacity = '1';
        } else if (!lastOpen) {
          wrap.style.height = '0px';
          wrap.style.opacity = '0';
        }
      },
    });

    function sync(isOpen, immediate = false) {
      card.classList.toggle('on', isOpen);
      head.setAttribute('aria-expanded', String(isOpen));
      if (lastOpen === isOpen && !immediate) return;
      const firstInit = lastOpen === null;
      lastOpen = isOpen;

      const targetH = isOpen ? body.scrollHeight : 0;
      if (immediate || firstInit || prefersReducedMotion()) {
        hSpring.jump(targetH);
        wrap.style.height = isOpen ? 'auto' : '0px';
        wrap.style.opacity = isOpen ? '1' : '0';
        return;
      }
      if (!isOpen && wrap.style.height === 'auto') {
        hSpring.jump(body.scrollHeight);
      }
      hSpring.setTarget(targetH);
    }

    return { key: cfg.key, sync };
  });

  return {
    syncAll(input, immediate = false) {
      items.forEach((it) => it.sync(Boolean(input[it.key]), immediate));
    },
  };
}

/* ============================================================================
 * 4. APPLE STOCKS-STYLE SCRUBBABLE 36-MONTH CHART (Persistent SVG + Morph)
 * ============================================================================ */
function createCashflowChart() {
  const svg = el('stressSvg');
  const touchArea = el('chartTouchArea');
  const scrubBar = el('chartScrubBar');
  const ns = 'http://www.w3.org/2000/svg';

  const W = 460;
  const H = 170;
  const padL = 38;
  const padR = 14;
  const padT = 18;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xAt = (i) => padL + (i / 36) * plotW;

  function make(tag, attrs = {}, parent = svg) {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent.appendChild(n);
    return n;
  }

  // Build persistent SVG layers once
  svg.replaceChildren();
  const gridLines = [];
  const gridLabels = [];
  for (let j = 0; j < 4; j++) {
    gridLines.push(make('line', { x1: padL, x2: W - padR, stroke: 'rgba(255,255,255,0.08)' }));
    gridLabels.push(make('text', { x: padL - 6, 'text-anchor': 'end', fill: '#7a7a7e', 'font-size': 10.5 }));
  }

  const reserveLine = make('line', {
    x1: padL,
    x2: W - padR,
    stroke: 'rgba(255,255,255,0.58)',
    'stroke-width': 1.2,
    'stroke-dasharray': '5 4',
  });
  const reserveLabel = make('text', {
    x: W - padR,
    'text-anchor': 'end',
    fill: '#f5f5f7',
    'font-size': 10.5,
    'font-weight': 600,
  });

  const pathEls = [0, 1, 2].map(() =>
    make('path', {
      fill: 'none',
      'stroke-width': 2.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
  );

  const breachEls = [0, 1, 2].map(() => {
    const g = make('g', { visibility: 'hidden' });
    const halo = make('circle', { r: 6.5, fill: 'rgba(255,69,58,0.28)' }, g);
    const dot = make('circle', { r: 3.4, fill: '#ff453a', stroke: '#ffffff', 'stroke-width': 1.2 }, g);
    return { g, halo, dot };
  });

  [0, 12, 24, 36].forEach((m) => {
    const t = make('text', { x: xAt(m), y: H - 4, 'text-anchor': 'middle', fill: '#7a7a7e', 'font-size': 10.5 });
    t.textContent = m === 0 ? '买后' : `${m}月`;
  });

  // Scrubbing cursor overlay
  const scrubGroup = make('g', { visibility: 'hidden' });
  const scrubLine = make('line', {
    y1: padT - 4,
    y2: H - padB,
    stroke: 'rgba(255,255,255,0.42)',
    'stroke-width': 1.2,
  }, scrubGroup);
  const scrubDots = ['#2997ff', '#ffba71', '#bc82f3'].map((color) =>
    make('circle', { r: 4.5, fill: color, stroke: '#141416', 'stroke-width': 2 }, scrubGroup)
  );

  let latestChart = null;
  let currentYArrays = null;
  let currentReserveY = null;
  let morphRaf = 0;
  let scrubbing = false;
  let scrubMonth = 36;

  function toPathD(ys) {
    let d = '';
    for (let i = 0; i < ys.length; i++) {
      d += (i === 0 ? 'M' : 'L') + xAt(i).toFixed(1) + ',' + ys[i].toFixed(1);
    }
    return d;
  }

  function computeCoords(chart) {
    const { reserve, minVal: lo, span, paths } = chart;
    const yAt = (v) => padT + plotH - ((v - lo) / span) * plotH;
    const yArrays = paths.map((p) => p.values.map((v) => yAt(v)));
    return { yAt, yArrays, reserveY: yAt(reserve) };
  }

  function updateScrubReadout(monthIdx) {
    if (!latestChart) return;
    const m = clamp(Math.round(monthIdx), 0, 36);
    scrubMonth = m;
    el('scrubMonth').textContent = m === 0 ? '买后即刻（第 0 月）' : `第 ${m} 个月`;
    latestChart.paths.forEach((p, idx) => {
      const node = el(`scrubV${idx}`);
      if (node) node.textContent = formatWan(p.values[m]);
    });

    if (scrubbing && currentYArrays) {
      scrubGroup.setAttribute('visibility', 'visible');
      const cx = xAt(m).toFixed(1);
      scrubLine.setAttribute('x1', cx);
      scrubLine.setAttribute('x2', cx);
      scrubDots.forEach((dot, idx) => {
        dot.setAttribute('cx', cx);
        dot.setAttribute('cy', currentYArrays[idx][m].toFixed(1));
      });
    } else {
      scrubGroup.setAttribute('visibility', 'hidden');
    }
  }

  function applyStaticAxes(chart, yAt) {
    const { minVal: lo, span, reserveWan, paths } = chart;
    for (let j = 0; j < 4; j++) {
      const v = lo + (j * span) / 3;
      const py = yAt(v);
      gridLines[j].setAttribute('y1', py.toFixed(1));
      gridLines[j].setAttribute('y2', py.toFixed(1));
      gridLabels[j].setAttribute('y', (py + 3.5).toFixed(1));
      gridLabels[j].textContent = (v / 10000).toFixed(0);
    }
    reserveLabel.textContent = `底线 ${reserveWan}万`;
    paths.forEach((p, idx) => {
      pathEls[idx].setAttribute('stroke', p.color);
      if (p.breach !== null) {
        const bx = xAt(p.breach).toFixed(1);
        const by = yAt(p.values[p.breach]).toFixed(1);
        breachEls[idx].g.setAttribute('visibility', 'visible');
        breachEls[idx].halo.setAttribute('cx', bx);
        breachEls[idx].halo.setAttribute('cy', by);
        breachEls[idx].dot.setAttribute('cx', bx);
        breachEls[idx].dot.setAttribute('cy', by);
      } else {
        breachEls[idx].g.setAttribute('visibility', 'hidden');
      }
    });
  }

  function paintFrame(yArrays, ry) {
    reserveLine.setAttribute('y1', ry.toFixed(1));
    reserveLine.setAttribute('y2', ry.toFixed(1));
    reserveLabel.setAttribute('y', Math.max(12, ry - 5).toFixed(1));
    yArrays.forEach((ys, idx) => {
      pathEls[idx].setAttribute('d', toPathD(ys));
    });
    currentYArrays = yArrays;
    currentReserveY = ry;
    updateScrubReadout(scrubbing ? scrubMonth : 36);
  }

  function update(chart) {
    latestChart = chart;
    const { yAt, yArrays: targetYs, reserveY: targetRy } = computeCoords(chart);
    applyStaticAxes(chart, yAt);

    if (morphRaf) {
      cancelAnimationFrame(morphRaf);
      morphRaf = 0;
    }

    if (!currentYArrays || prefersReducedMotion()) {
      paintFrame(targetYs, targetRy);
      return;
    }

    const fromYs = currentYArrays.map((arr) => arr.slice());
    const fromRy = currentReserveY ?? targetRy;
    const startTime = performance.now();
    const duration = 220;

    const tick = (now) => {
      const t = clamp((now - startTime) / duration, 0, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      const interpYs = targetYs.map((tArr, idx) =>
        tArr.map((ty, i) => fromYs[idx][i] + (ty - fromYs[idx][i]) * ease)
      );
      const interpRy = fromRy + (targetRy - fromRy) * ease;
      paintFrame(interpYs, interpRy);
      if (t < 1) {
        morphRaf = requestAnimationFrame(tick);
      } else {
        morphRaf = 0;
      }
    };
    morphRaf = requestAnimationFrame(tick);
  }

  // Pointer Events scrubbing (1:1 Apple Stocks feel)
  function monthFromClientX(clientX) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return 36;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const ratio = clamp((svgX - padL) / plotW, 0, 1);
    return Math.round(ratio * 36);
  }

  touchArea.addEventListener('pointerdown', (e) => {
    if (!latestChart) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    scrubbing = true;
    scrubBar.classList.add('is-scrubbing');
    try {
      touchArea.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
    updateScrubReadout(monthFromClientX(e.clientX));
  });

  touchArea.addEventListener('pointermove', (e) => {
    if (!scrubbing) return;
    updateScrubReadout(monthFromClientX(e.clientX));
  });

  const endScrub = () => {
    if (!scrubbing) return;
    scrubbing = false;
    scrubBar.classList.remove('is-scrubbing');
    updateScrubReadout(36);
  };
  touchArea.addEventListener('pointerup', endScrub);
  touchArea.addEventListener('pointercancel', endScrub);

  return { update };
}

/* ============================================================================
 * 5. SMOOTH NUMBER SPRINGS (Hero Monthly & Budget Ceiling)
 * ============================================================================ */
function createAnimatedNumber(nodeId, formatter) {
  let initialized = false;
  const spring = new AppleSpring({
    value: 0,
    damping: 1.0,
    response: 0.28,
    precision: 0.5,
    velocityPrecision: 5,
    onUpdate: (val) => {
      const node = el(nodeId);
      if (node) node.textContent = formatter(val);
    },
  });

  return {
    set(val) {
      const num = Number(val) || 0;
      const snap = !initialized || prefersReducedMotion();
      initialized = true;
      spring.setTarget(num, { immediate: snap });
    },
  };
}

/* ============================================================================
 * 6. APP INSTANCES & RENDER LOOP
 * ============================================================================ */
const sheets = createSheetController();
const popover = createAnchoredPopover();
const riskAccordions = createRiskAccordions();
const cashflowChart = createCashflowChart();
const heroMonthlyAnim = createAnimatedNumber('heroMonthly', (v) => formatYuan(Math.round(v)));
const budgetMaxAnim = createAnimatedNumber('budgetMaxPrice', (v) => String(Math.max(0, Math.round(v))));

const segMode = attachSegmentedIndicator(el('modeSwitch'), '.mode-btn.active');
const segType = attachSegmentedIndicator(el('segLoanType'), '.type-btn.active');
const segMethod = attachSegmentedIndicator(el('segRepayMethod'), '.method-btn.active');

sheets.onOpen('sheetLoanPlan', () => {
  segType.sync(true);
  segMethod.sync(true);
});

let heroOutOfView = false;
function syncStickyStrip() {
  const strip = el('stickyStrip');
  const show = heroOutOfView && mode === 'stress';
  strip.classList.toggle('is-visible', show);
  strip.setAttribute('aria-hidden', String(!show));
}

function setupHeroObserver() {
  const anchor = el('heroMonthlyAnchor');
  if (!anchor || typeof IntersectionObserver === 'undefined') return;
  const io = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      heroOutOfView = !entry.isIntersecting;
      syncStickyStrip();
    },
    { threshold: 0.15, rootMargin: '-56px 0px 0px 0px' }
  );
  io.observe(anchor);
}

function stateClass(s) {
  if (s === 'good') return 'is-good';
  if (s === 'warn') return 'is-warn';
  if (s === 'bad') return 'is-bad';
  return '';
}

function levelClass(lvl) {
  if (lvl === '充裕') return 'is-good';
  if (lvl === '一般') return 'is-warn';
  if (lvl === '未开启') return 'small-muted';
  return 'is-bad';
}

function renderCompareSheet() {
  const grid = el('compareGrid');
  const emptyHint = el('compareEmptyHint');
  const openBtn = el('openCompareBtn');

  el('saveCompareBtn').textContent = `+ 暂存对比 (${savedHouses.length}/3)`;
  openBtn.hidden = savedHouses.length === 0;
  openBtn.textContent = `对比 (${savedHouses.length})`;
  emptyHint.hidden = savedHouses.length > 0;

  grid.replaceChildren(
    ...savedHouses.map((item, idx) => {
      const card = document.createElement('div');
      card.className = 'compare-item pressable';
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');

      const riskCls = item.risk === 'high' ? 'is-bad' : item.risk === 'warn' ? 'is-warn' : 'is-good';
      card.innerHTML = `
        <div class="compare-item-head">
          <span class="compare-item-title">方案 ${idx + 1} · ${item.label}</span>
          <button type="button" class="compare-del-btn pressable" data-del-idx="${idx}" aria-label="删除方案">×</button>
        </div>
        <div class="compare-kv"><span>总价/首付</span><strong>${item.priceDownText}</strong></div>
        <div class="compare-kv"><span>月供/实掏</span><strong>${item.monthlyText}</strong></div>
        <div class="compare-kv"><span>买后余钱</span><strong>${item.remainingText}</strong></div>
        <div class="compare-kv"><span>断收可撑</span><strong>${item.runwayText}</strong></div>
        <div class="compare-kv"><span>综合判定</span><strong class="${riskCls}">${item.riskText}</strong></div>
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('.compare-del-btn')) {
          e.stopPropagation();
          savedHouses.splice(idx, 1);
          saveCompareList();
          renderCompareSheet();
          showToast('已移除该对比方案');
          return;
        }
        const restored = decodeShareQuery(item.query);
        if (restored) {
          state = { ...DEFAULT_INPUT, ...restored };
          render();
          sheets.close();
          showToast(`已切回：${item.label}`);
        }
      });
      return card;
    })
  );
}

function renderBudgetMode() {
  const guide = buildBudgetGuide(state);
  lastBudget = guide;

  const setVal = (id, val) => {
    const node = el(id);
    if (node && document.activeElement !== node) node.value = String(val);
  };
  setVal('bgCash', state.cash);
  setVal('bgIncome', round2((Number(state.primaryInc) || 0) + (Number(state.spouseInc) || 0)));
  setVal('bgExpenses', round2((Number(state.mandatory) || 0) + (Number(state.flex) || 0)));

  budgetMaxAnim.set(guide.safeMaxPrice > 0 ? guide.safeMaxPrice : 0);
  el('budgetDownRange').textContent = guide.downRangeText;
  el('budgetMonthlyCap').textContent = `${guide.monthlyCapText} 元 / 月`;

  const applyBtn = el('applyBudgetBtn');
  if (guide.feasible) {
    applyBtn.disabled = false;
    applyBtn.textContent = `用 ${guide.safeMaxPrice} 万切入详细压力测算 →`;
  } else {
    applyBtn.disabled = true;
    applyBtn.textContent = '当前现金留足底线后暂不足 15% 最低首付，可先调低应急底线或提高现金';
  }

  document.querySelectorAll('.bg-reserve-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.bgReserve) === Number(state.reserve));
  });
}

function setMode(nextMode, immediate = false) {
  mode = nextMode === 'budget' ? 'budget' : 'stress';
  el('budgetSection').hidden = mode !== 'budget';
  el('mainModeWrap').hidden = mode !== 'stress';
  el('tabStressMode').classList.toggle('active', mode === 'stress');
  el('tabStressMode').setAttribute('aria-selected', String(mode === 'stress'));
  el('tabBudgetMode').classList.toggle('active', mode === 'budget');
  el('tabBudgetMode').setAttribute('aria-selected', String(mode === 'budget'));
  segMode.sync(immediate);
  syncStickyStrip();
  if (mode === 'budget') renderBudgetMode();
}

function render(immediateAccordions = false) {
  const vm = buildViewModel(state);
  lastVm = vm;

  renderBudgetMode();

  if (!vm.ok) {
    el('errorBanner').hidden = false;
    el('errorBanner').textContent = vm.error;
    return;
  }
  el('errorBanner').hidden = true;

  const { input, display, result, chart } = vm;
  state.down = Number(input.down);

  const setVal = (id, val) => {
    const node = el(id);
    if (node && document.activeElement !== node) node.value = String(val);
  };
  setVal('numPrice', input.price);
  setVal('numDown', input.down);
  setVal('inYears', input.years);
  setVal('inBankRate', input.bankRate);
  setVal('inFundRate', input.fundRate);
  setVal('inFundQuota', input.fund);
  setVal('inCash', input.cash);
  setVal('inTotalIncome', input.income);
  setVal('inTotalExpenses', input.expenses);
  setVal('inReserve', input.reserve);
  setVal('inExtra', input.extra);
  setVal('inPrimaryInc', input.primaryInc);
  setVal('inSpouseInc', input.spouseInc);
  setVal('inFundOffset', input.fundOffset);
  setVal('inMandatory', input.mandatory);
  setVal('inFlex', input.flex);
  setVal('inCurrentRent', input.currentRent);
  setVal('inAnnualBonus', input.annualBonus);

  // Sticky strip
  el('barMonthly').textContent = `${display.monthlyText} 元`;
  el('barDown').textContent = `${input.down} 万`;
  el('barRemain').textContent = display.remainingText;
  el('barRemain').className = stateClass(display.remainingState);

  const riskCls = display.risk === 'high' ? 'is-high' : display.risk === 'warn' ? 'is-warn' : 'is-safe';
  el('barRiskBadge').className = `risk-pill ${riskCls}`;
  el('barRiskBadge').textContent = display.riskText;
  el('verdictPill').className = `risk-pill ${riskCls} nowrap`;
  el('verdictPill').textContent = display.riskText;
  el('bridgeDot').className = `status-dot ${riskCls}`;
  el('bridgeResult').textContent = display.bridgeResult;

  // Sheet live headers
  el('sheetLoanLive').textContent = `当前月供 ${display.monthlyText} 元 · ${display.interestText}`;
  el('sheetSplitLive').textContent = `买后剩 ${display.remainingText} · 断收可撑 ${display.runwayText}`;

  // Module 1
  el('payLabel').textContent = display.payLabel;
  heroMonthlyAnim.set(result.first);
  el('heroSub').textContent = display.heroSub;
  el('lblLoan').textContent = display.totalLoanText;
  el('lblInterest').textContent = display.interestText;
  el('barP').style.width = `${display.principalPct}%`;
  el('barI').style.width = `${display.interestPct}%`;
  el('fiveYearTruth').textContent = display.fiveYearTruth;
  el('downPctText').textContent = `首付 ${display.downPct}%`;
  el('loanSync').innerHTML = `贷款 <strong class="text-white">${Math.max(0, Number(input.price) - Number(input.down))} 万</strong>`;
  el('loanPlanSummaryText').textContent = display.loanPlanSummary;

  el('bankRateBox').classList.toggle('is-dim', input.type === 'fund');
  el('fundRateBox').classList.toggle('is-dim', input.type === 'bank');
  el('fundQuotaRow').hidden = input.type !== 'mixed';

  document.querySelectorAll('.price-preset-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.pricePreset) === Number(input.price));
  });
  document.querySelectorAll('.ratio-btn').forEach((b) => {
    b.classList.toggle('active', Math.abs(display.downPct - Math.round(Number(b.dataset.ratio) * 100)) <= 1);
  });
  document.querySelectorAll('.type-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === input.type));
  document.querySelectorAll('.method-btn').forEach((b) => b.classList.toggle('active', b.dataset.method === input.method));
  segType.sync(false);
  segMethod.sync(false);

  // Module 2
  el('extraValBadge').textContent = `${input.extra} 万`;
  document.querySelectorAll('.extra-preset-btn').forEach((b) => {
    b.classList.toggle('active', Boolean(input.autoExtra) && b.dataset.extraPreset === input.extraPreset);
  });
  document.querySelectorAll('.reserve-preset-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.reservePreset) === Number(input.reserve));
  });

  el('splitSummaryText').textContent = `精确拆分 · 主${input.primaryInc}+伴侣${input.spouseInc}万 · 公积金冲贷${input.fundOffset}万 · 固定${input.mandatory}+浮动${input.flex}万`;

  el('maxDownHint').textContent = display.maxDownHint;
  el('maxDownHint').className = display.belowMinDown ? 'small-muted is-warn' : 'small-muted';
  el('safeBudgetHint').textContent = display.safeBudgetHint;
  el('lockReserveBtn').classList.toggle('active', input.lockReserveToDown);
  el('lockReserveBtn').textContent = input.lockReserveToDown ? '联动首付：开' : '联动首付：关';

  el('alignDownBanner').hidden = !display.showAlignDown;
  if (display.showAlignDown) {
    el('alignDownMsg').textContent = display.alignDownMsg;
    el('alignDownBtn').textContent = display.alignDownBtn;
  }

  el('kpiRemain').textContent = display.remainingText;
  el('kpiRemain').className = `kpi-val ${stateClass(display.remainingState)}`;
  el('kpiRemainFormula').textContent = display.remainingFormula;

  el('kpiRunway').textContent = display.runwayText;
  el('kpiRunway').className = `kpi-val ${stateClass(display.runwayState)}`;
  el('kpiRunwayFormula').textContent = display.runwayFormula;

  el('kpiDep').textContent = display.depText;
  el('kpiDep').className = `kpi-val ${stateClass(display.depState)}`;
  el('kpiDepFormula').textContent = display.depFormula;

  el('kpiSurplus').textContent = display.surplusText;
  el('kpiSurplus').className = `kpi-val ${stateClass(display.surplusState)}`;
  el('kpiSurplusFormula').textContent = display.surplusFormula;

  // Risk cards (spring height + opacity)
  el('careerSub').textContent = display.careerSub;
  el('eduSub').textContent = display.eduSub;
  el('oneOffSub').textContent = display.oneOffSub;
  el('rateSub').textContent = display.rateSub;
  el('spouseZeroBtn').hidden = !display.hasSpouse;
  riskAccordions.syncAll(input, immediateAccordions);

  document.querySelectorAll('.cmode-btn').forEach((b) => b.classList.toggle('amber-active', b.dataset.cmode === input.careerMode));
  document.querySelectorAll('.cmonth-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.cmonth) === Number(input.careerMonth)));
  document.querySelectorAll('.etier-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.etier) === Number(input.eduTier)));
  document.querySelectorAll('.ekids-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.ekids) === Number(input.eduKids)));
  document.querySelectorAll('.emonth-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.emonth) === Number(input.eduMonth)));
  document.querySelectorAll('.oamt-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.oamt) === Number(input.oneOffAmt)));
  document.querySelectorAll('.omonth-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.omonth) === Number(input.oneOffMonth)));
  document.querySelectorAll('.rhike-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.rhike) === Number(input.rateHike)));
  document.querySelectorAll('.rmonth-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.rmonth) === Number(input.rateMonth)));

  // Collision banner
  el('collisionBanner').hidden = !result.hasCollision;
  if (result.hasCollision) {
    el('collisionBanner').textContent = '⚠ ' + display.collisionText;
  }

  // Persistent morphable + scrubbable chart
  cashflowChart.update(chart);
  el('scenarioVerdicts').replaceChildren(
    ...display.scenarioNotes.map((s) => {
      const row = document.createElement('div');
      row.className = 'verdict-row';
      const left = document.createElement('span');
      left.innerHTML = `<span style="color:${s.color}">●</span> ${s.label} · 3年后 <strong class="text-white">${s.endingText}</strong>`;
      const right = document.createElement('span');
      right.className = s.breachBad ? 'is-bad' : 'is-good';
      right.textContent = s.breachText;
      row.append(left, right);
      return row;
    })
  );

  // Checkup
  el('freedomGrid').replaceChildren(
    ...display.checkup.map((item) => {
      const row = document.createElement('div');
      row.className = 'checkup-row';
      const k = document.createElement('span');
      k.className = 'small-muted';
      k.textContent = item.label;
      const v = document.createElement('strong');
      v.className = levelClass(item.level);
      v.textContent = item.level;
      row.append(k, v);
      return row;
    })
  );
  el('replanNote').textContent = display.replanNote;

  renderCompareSheet();
  saveState();
}

function applyStep(field, delta) {
  if (field === 'price') {
    updatePrice((Number(state.price) || 0) + delta);
  } else if (field === 'down') {
    state.lockReserveToDown = false;
    state.down = Math.min(Number(state.price) || 0, Math.max(0, (Number(state.down) || 0) + delta));
  } else if (field === 'reserve') {
    state.reserve = Math.max(0, (Number(state.reserve) || 0) + delta);
  }
  render();
}

function bindHoldToAccelerateSteppers() {
  document.querySelectorAll('.step-btn, .step-mini-btn').forEach((btn) => {
    const field = btn.dataset.stepField;
    const delta = Number(btn.dataset.stepDelta) || 0;
    let holdTimer = 0;
    let repeatTimer = 0;
    let ticks = 0;
    let active = false;

    const stop = () => {
      active = false;
      clearTimeout(holdTimer);
      clearTimeout(repeatTimer);
      holdTimer = 0;
      repeatTimer = 0;
    };

    const scheduleNext = () => {
      if (!active) return;
      ticks += 1;
      applyStep(field, delta);
      // Gradually accelerate from 125ms down to 45ms
      const nextDelay = Math.max(45, 125 - ticks * 8);
      repeatTimer = setTimeout(scheduleNext, nextDelay);
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      stop();
      active = true;
      ticks = 0;
      // Respond IMMEDIATELY on pointerdown (kill latency)
      applyStep(field, delta);
      holdTimer = setTimeout(scheduleNext, 360);
    });

    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);

    // Keyboard accessibility fallback
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        applyStep(field, delta);
      }
    });
  });
}

function bindPressFeedback() {
  let pressedEl = null;
  const clear = () => {
    if (pressedEl) {
      pressedEl.classList.remove('is-pressed');
      pressedEl = null;
    }
  };
  document.addEventListener('pointerdown', (e) => {
    const target = e.target.closest('.pressable');
    if (!target) return;
    clear();
    pressedEl = target;
    pressedEl.classList.add('is-pressed');
  });
  window.addEventListener('pointerup', clear, { passive: true });
  window.addEventListener('pointercancel', clear, { passive: true });
}

function bindEvents() {
  bindPressFeedback();
  bindHoldToAccelerateSteppers();

  // Top mode switch
  el('tabStressMode').addEventListener('click', () => setMode('stress'));
  el('tabBudgetMode').addEventListener('click', () => setMode('budget'));

  // Bottom sheet triggers
  el('openLoanSheetBtn').addEventListener('click', () => sheets.open(el('sheetLoanPlan')));
  el('openSplitSheetBtn').addEventListener('click', () => sheets.open(el('sheetSplit')));
  el('openCompareBtn').addEventListener('click', () => sheets.open(el('sheetCompare')));

  // Mode 2 inputs
  el('bgCash').addEventListener('input', (e) => {
    state.cash = Math.max(0, Number(e.target.value) || 0);
    render();
  });
  el('bgIncome').addEventListener('input', (e) => {
    setTotalIncome(e.target.value);
    render();
  });
  el('bgExpenses').addEventListener('input', (e) => {
    setTotalExpenses(e.target.value);
    render();
  });
  document.querySelectorAll('.bg-reserve-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reserve = Number(btn.dataset.bgReserve);
      render();
    });
  });
  el('applyBudgetBtn').addEventListener('click', () => {
    if (!lastBudget || !lastBudget.feasible) return;
    state.price = lastBudget.safeMaxPrice;
    state.down = lastBudget.maxSafeDown;
    state.autoExtra = true;
    state.extra = lastBudget.estExtra;
    setMode('stress');
    render();
    showToast(`已填入 ${lastBudget.safeMaxPrice} 万预算，继续压力测算`);
  });

  // Price & Down inputs
  el('numPrice').addEventListener('input', (e) => {
    updatePrice(Number(e.target.value) || 0);
    render();
  });
  el('numDown').addEventListener('input', (e) => {
    state.lockReserveToDown = false;
    state.down = Math.min(Number(state.price) || 0, Math.max(0, Number(e.target.value) || 0));
    render();
  });

  document.querySelectorAll('.price-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      updatePrice(Number(btn.dataset.pricePreset));
      render();
    });
  });

  document.querySelectorAll('.ratio-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lockReserveToDown = false;
      const p = Number(state.price) || 0;
      state.down = Math.round(p * Number(btn.dataset.ratio));
      render();
    });
  });

  // Anchored Help Popovers
  const helpCopy = {
    income: '默认按主/伴侣比例联动；若税后月薪不含双边公积金，可点下方「精确拆分」单独填公积金冲还贷。',
    expenses: '不含新房贷；请扣掉买房后不再交的房租，补上新房物业费 / 车位费 / 取暖费。',
  };
  document.querySelectorAll('.help-dot').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      popover.toggle(btn, helpCopy[btn.dataset.help] || '');
    });
  });

  // Save to compare & open compare sheet
  el('saveCompareBtn').addEventListener('click', () => {
    if (!lastVm || !lastVm.ok) return;
    if (savedHouses.length >= 3) {
      sheets.open(el('sheetCompare'));
      showToast('已满 3 套，可在对比弹层中删除旧方案');
      return;
    }
    const snap = buildCompareSnapshot(state, lastVm);
    if (!snap) return;
    savedHouses.push(snap);
    saveCompareList();
    renderCompareSheet();
    showToast(`已暂存「${snap.label}」，点上方「对比」可查看`);
  });

  el('clearCompareBtn').addEventListener('click', () => {
    savedHouses = [];
    saveCompareList();
    renderCompareSheet();
    showToast('已清空对比栏');
  });

  // 3-tier tax/reno presets
  document.querySelectorAll('.extra-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.extraPreset;
      state.autoExtra = true;
      state.extraPreset = preset;
      state.extra = estimateExtraCost(state.price, preset);
      render();
    });
  });

  document.querySelectorAll('.reserve-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reserve = Number(btn.dataset.reservePreset);
      render();
    });
  });

  // Core family inputs
  el('inTotalIncome').addEventListener('input', (e) => {
    setTotalIncome(e.target.value);
    render();
  });
  el('inTotalExpenses').addEventListener('input', (e) => {
    setTotalExpenses(e.target.value);
    render();
  });
  el('inReserve').addEventListener('input', (e) => {
    state.reserve = Math.max(0, Number(e.target.value) || 0);
    render();
  });

  const numBindings = [
    ['inYears', 'years'],
    ['inBankRate', 'bankRate'],
    ['inFundRate', 'fundRate'],
    ['inFundQuota', 'fund'],
    ['inCash', 'cash'],
    ['inExtra', 'extra'],
    ['inPrimaryInc', 'primaryInc'],
    ['inSpouseInc', 'spouseInc'],
    ['inFundOffset', 'fundOffset'],
    ['inMandatory', 'mandatory'],
    ['inFlex', 'flex'],
  ];
  numBindings.forEach(([id, key]) => {
    el(id).addEventListener('input', (e) => {
      const val = e.target.value === '' ? '' : Number(e.target.value);
      state[key] = val;
      if (key === 'extra') {
        state.autoExtra = false;
        state.extraPreset = 'custom';
      }
      render();
    });
  });

  el('inCurrentRent').addEventListener('input', (e) => {
    state.currentRent = e.target.value;
    saveState();
  });
  el('inAnnualBonus').addEventListener('input', (e) => {
    state.annualBonus = e.target.value;
    saveState();
  });

  document.querySelectorAll('.type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.type = btn.dataset.type;
      render();
    });
  });
  document.querySelectorAll('.method-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.method = btn.dataset.method;
      render();
    });
  });

  el('lockReserveBtn').addEventListener('click', () => {
    state.lockReserveToDown = !state.lockReserveToDown;
    render();
  });

  el('alignDownBtn').addEventListener('click', () => {
    if (!lastVm || !lastVm.ok) return;
    if (lastVm.display.belowMinDown) {
      if (lastVm.result.safeMaxPrice > 0) {
        updatePrice(lastVm.result.safeMaxPrice);
        state.down = Math.min(
          state.price,
          Math.max(Math.ceil(state.price * 0.15), Math.round(Number(state.cash) - Number(state.extra) - Number(state.reserve)))
        );
        render();
        showToast(`已将看房总价调整至安全上限 ${state.price} 万`);
      }
      return;
    }
    state.down = lastVm.result.safeMaxDown;
    render();
    showToast(`已将首付调至 ${state.down} 万，守住应急底线`);
  });

  // Risk card toggles (click + keyboard)
  const toggleMap = { career: 'careerOn', edu: 'eduOn', oneOff: 'oneOffOn', rate: 'rateOn' };
  document.querySelectorAll('[data-toggle]').forEach((head) => {
    const flip = () => {
      const k = toggleMap[head.dataset.toggle];
      if (!k) return;
      state[k] = !state[k];
      render();
    };
    head.addEventListener('click', flip);
    head.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        flip();
      }
    });
  });

  const chipBindings = [
    ['.cmode-btn', 'cmode', 'careerMode', false],
    ['.cmonth-btn', 'cmonth', 'careerMonth', true],
    ['.etier-btn', 'etier', 'eduTier', true],
    ['.ekids-btn', 'ekids', 'eduKids', true],
    ['.emonth-btn', 'emonth', 'eduMonth', true],
    ['.oamt-btn', 'oamt', 'oneOffAmt', true],
    ['.omonth-btn', 'omonth', 'oneOffMonth', true],
    ['.rhike-btn', 'rhike', 'rateHike', true],
    ['.rmonth-btn', 'rmonth', 'rateMonth', true],
  ];
  chipBindings.forEach(([sel, dataKey, stateKey, isNum]) => {
    document.querySelectorAll(sel).forEach((btn) => {
      btn.addEventListener('click', () => {
        state[stateKey] = isNum ? Number(btn.dataset[dataKey]) : btn.dataset[dataKey];
        render();
      });
    });
  });

  el('copySummaryBtn').addEventListener('click', () => {
    copyText(buildSummaryText(state, lastVm, { platform: 'web' }), '已复制测算摘要');
  });

  el('shareLinkBtn').addEventListener('click', () => {
    const url = `${window.location.origin}${window.location.pathname}?${encodeShareQuery(state)}`;
    copyText(url, '已复制带参数分享链接');
  });

  document.querySelectorAll('.copy-ai-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      copyText(buildAiSkillPrompt(state, lastVm, { platform: 'web' }), '已复制当前数据 + AI Skill 提示词，粘贴给 AI 即可');
    });
  });

  el('resetBtn').addEventListener('click', () => {
    state = { ...DEFAULT_INPUT };
    render();
    showToast('已恢复默认示例数据');
  });
}

loadInitialState();
bindEvents();
setupHeroObserver();
setMode('stress', true);
render(true);

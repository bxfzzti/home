import {
  DEFAULT_INPUT,
  buildViewModel,
  buildBudgetGuide,
  buildCompareSnapshot,
  buildSummaryText,
  buildAiSkillPrompt,
  encodeShareQuery,
  decodeShareQuery,
} from './ledger-core.mjs?v=20261212';
import {
  AppleSpring,
  VelocityTracker,
  project,
  rubberband,
  attachSegmentedIndicator,
  prefersReducedMotion,
} from './spring.mjs?v=20261212';

const STORAGE_KEY = 'ffp_web_state_v8';
const COMPARE_KEY = 'ffp_web_compare_v8';
const _elCache = new Map();
const el = (id) => {
  let node = _elCache.get(id);
  if (node === undefined) {
    node = document.getElementById(id);
    if (node) _elCache.set(id, node);
  }
  return node;
};

const _btnGroups = {};
function getBtnGroup(selector) {
  let list = _btnGroups[selector];
  if (!list) {
    list = Array.from(document.querySelectorAll(selector));
    _btnGroups[selector] = list;
  }
  return list;
}

const HELP_COPY = {
  income: '默认按主/伴侣比例联动；若税后月薪不含双边公积金，可点下方「精确拆分」单独填公积金冲还贷。',
  expenses: '不含新房贷；请扣掉买房后不再交的房租，补上新房物业费/车位费/取暖费。',
};

let state = { ...DEFAULT_INPUT };
let mode = 'budget'; // 'budget' | 'stress'
let savedHouses = [];
let lastVm = null;
let lastBudget = null;
let stressDirty = true;
let budgetDirty = true;
let _saveTimer = 0;
let _savePending = false;
let _segSyncRaf = 0;

const persistentLists = {
  verdictRows: null,
  checkupRows: null,
};

let modeSeg = null;
let loanTypeSeg = null;
let repayMethodSeg = null;
let sheetController = null;
let stickyObserver = null;
let heroAnchorInView = true;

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

function flushSaveState() {
  if (_saveTimer) {
    clearTimeout(_saveTimer);
    _saveTimer = 0;
  }
  if (!_savePending) return;
  _savePending = false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors.
  }
}

function saveState() {
  _savePending = true;
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(flushSaveState, 250);
}

function ensureLastVm() {
  if (!lastVm || stressDirty) {
    lastVm = buildViewModel(state);
    stressDirty = false;
  }
  return lastVm;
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

// ---------- Number Transitions (Critically Damped AppleSpring) ----------
const numberSprings = {
  heroMonthly: {
    initialized: false,
    exactText: '8,327',
    spring: new AppleSpring({
      damping: 1.0,
      response: 0.34,
      precision: 0.8,
      velocityPrecision: 4,
    }),
  },
  budgetMaxPrice: {
    initialized: false,
    exactText: '300',
    spring: new AppleSpring({
      damping: 1.0,
      response: 0.32,
      precision: 0.4,
      velocityPrecision: 3,
    }),
  },
};

function updateAnimatedNumber(key, nodeId, numericTarget, exactText) {
  const node = el(nodeId);
  if (!node) return;
  const entry = numberSprings[key];
  entry.exactText = exactText;

  const immediate = !entry.initialized || prefersReducedMotion() || !Number.isFinite(numericTarget);
  entry.initialized = true;

  if (immediate) {
    entry.spring.jump(numericTarget);
    node.textContent = exactText;
    return;
  }

  if (Math.abs(entry.spring.target - numericTarget) < 0.5 && !entry.spring.running) {
    node.textContent = exactText;
    return;
  }

  entry.spring.setTarget(numericTarget, {
    damping: 1.0,
    response: 0.34,
    onUpdate: (val) => {
      node.textContent = Math.max(0, Math.round(val)).toLocaleString('zh-CN');
    },
    onComplete: () => {
      node.textContent = entry.exactText;
    },
  });
}

// ---------- Scroll-Aware Sticky Strip ----------
function syncStickyVisibility() {
  const strip = el('stickyStrip');
  if (!strip) return;
  const shouldShow = mode === 'stress' && !heroAnchorInView;
  strip.classList.toggle('is-visible', shouldShow);
  strip.setAttribute('aria-hidden', String(!shouldShow));
}

function initStickyObserver() {
  const anchor = el('heroMonthlyAnchor');
  if (!anchor || typeof IntersectionObserver === 'undefined') return;
  stickyObserver = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      if (!entry) return;
      heroAnchorInView = entry.isIntersecting || entry.boundingClientRect.top > 54;
      syncStickyVisibility();
    },
    { rootMargin: '-54px 0px 0px 0px', threshold: 0 }
  );
  stickyObserver.observe(anchor);
}

// ---------- Persistent Smooth-Morphing & Scrubbable 36-Month Cashflow Chart ----------
const CHART_W = 460;
const CHART_H = 170;
const CHART_PAD_L = 40;
const CHART_PAD_R = 14;
const CHART_PAD_T = 14;
const CHART_PAD_B = 26;
const CHART_PLOT_W = CHART_W - CHART_PAD_L - CHART_PAD_R;
const CHART_PLOT_H = CHART_H - CHART_PAD_T - CHART_PAD_B;

const chartState = {
  domReady: false,
  svg: null,
  gridLines: [],
  gridLabels: [],
  reserveLine: null,
  reserveLabel: null,
  curvePaths: [],
  breachGroups: [],
  scrubGroup: null,
  scrubLine: null,
  scrubDots: [],
  activeMonth: 36,
  isScrubbing: false,
  currentCoords: null,
  targetChart: null,
  morphRaf: 0,
};

function chartX(monthIdx) {
  return CHART_PAD_L + (monthIdx / 36) * CHART_PLOT_W;
}

function chartY(val, minVal, span) {
  return CHART_PAD_T + CHART_PLOT_H - ((val - minVal) / span) * CHART_PLOT_H;
}

function buildPathD(ys) {
  let d = '';
  for (let i = 0; i < ys.length; i++) {
    const px = chartX(i).toFixed(1);
    const py = ys[i].toFixed(1);
    d += i === 0 ? `M${px} ${py}` : ` L${px} ${py}`;
  }
  return d;
}

function initChartDom(svg) {
  const ns = 'http://www.w3.org/2000/svg';
  const create = (tag, attrs = {}, text) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (text !== undefined) node.textContent = text;
    return node;
  };

  svg.replaceChildren();

  const gridGroup = create('g', { class: 'chart-grid' });
  for (let j = 0; j < 4; j++) {
    const line = create('line', {
      x1: CHART_PAD_L,
      x2: CHART_W - CHART_PAD_R,
      y1: 0,
      y2: 0,
      stroke: 'rgba(0,0,0,0.07)',
    });
    const label = create('text', {
      x: CHART_PAD_L - 6,
      y: 0,
      'text-anchor': 'end',
      fill: '#86868b',
      'font-size': '10.5',
    });
    gridGroup.append(line, label);
    chartState.gridLines.push(line);
    chartState.gridLabels.push(label);
  }
  svg.appendChild(gridGroup);

  chartState.reserveLine = create('line', {
    x1: CHART_PAD_L,
    x2: CHART_W - CHART_PAD_R,
    y1: 0,
    y2: 0,
    stroke: 'rgba(29,29,31,0.52)',
    'stroke-width': '1.2',
    'stroke-dasharray': '5 4',
  });
  chartState.reserveLabel = create('text', {
    x: CHART_W - CHART_PAD_R,
    y: 12,
    'text-anchor': 'end',
    fill: '#1d1d1f',
    'font-size': '10.5',
    'font-weight': '600',
  });
  svg.append(chartState.reserveLine, chartState.reserveLabel);

  const colors = ['#2997ff', '#ffba71', '#bc82f3'];
  for (let i = 0; i < 3; i++) {
    const p = create('path', {
      fill: 'none',
      stroke: colors[i],
      'stroke-width': '2.5',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    chartState.curvePaths.push(p);
    svg.appendChild(p);
  }

  for (let i = 0; i < 3; i++) {
    const g = create('g', { display: 'none' });
    const glow = create('circle', { r: '6.5', fill: 'rgba(255,69,58,0.28)' });
    const dot = create('circle', { r: '3.4', fill: '#ff453a', stroke: '#ffffff', 'stroke-width': '1.2' });
    g.append(glow, dot);
    chartState.breachGroups.push({ g, glow, dot });
    svg.appendChild(g);
  }

  const xAxisGroup = create('g', { class: 'chart-x-labels' });
  [0, 12, 24, 36].forEach((m) => {
    const t = create(
      'text',
      {
        x: chartX(m).toFixed(1),
        y: CHART_H - 6,
        'text-anchor': 'middle',
        fill: '#7a7a7e',
        'font-size': '10.5',
      },
      m === 0 ? '买后' : `${m}月`
    );
    xAxisGroup.appendChild(t);
  });
  svg.appendChild(xAxisGroup);

  const scrubGroup = create('g', { class: 'chart-scrub-layer' });
  const scrubLine = create('line', {
    x1: chartX(36),
    x2: chartX(36),
    y1: CHART_PAD_T,
    y2: CHART_PAD_T + CHART_PLOT_H,
    stroke: 'rgba(255,255,255,0.34)',
    'stroke-width': '1.2',
  });
  scrubGroup.appendChild(scrubLine);
  chartState.scrubLine = scrubLine;

  for (let i = 0; i < 3; i++) {
    const dot = create('circle', {
      cx: chartX(36),
      cy: CHART_PAD_T,
      r: '4.4',
      fill: colors[i],
      stroke: '#141416',
      'stroke-width': '2',
    });
    scrubGroup.appendChild(dot);
    chartState.scrubDots.push(dot);
  }
  chartState.scrubGroup = scrubGroup;
  svg.appendChild(scrubGroup);

  chartState.svg = svg;
  chartState.domReady = true;
}

function formatWanExact(yuan) {
  return `${(yuan / 10000).toFixed(1)} 万`;
}

function updateScrubOverlay(coords = chartState.currentCoords) {
  if (!coords || !chartState.targetChart) return;
  const m = clamp(Math.round(chartState.activeMonth), 0, 36);
  const px = chartX(m).toFixed(1);

  chartState.scrubLine.setAttribute('x1', px);
  chartState.scrubLine.setAttribute('x2', px);
  chartState.scrubLine.setAttribute(
    'stroke',
    chartState.isScrubbing ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.28)'
  );

  for (let i = 0; i < 3; i++) {
    const dot = chartState.scrubDots[i];
    const py = coords.ys[i][m];
    dot.setAttribute('cx', px);
    dot.setAttribute('cy', py.toFixed(1));
    dot.setAttribute('r', chartState.isScrubbing ? '5.2' : '3.8');
  }

  el('scrubMonth').textContent = `买后第 ${m} 月`;
  const paths = chartState.targetChart.paths;
  el('scrubV0').textContent = paths[0] ? formatWanExact(paths[0].values[m]) : '--';
  el('scrubV1').textContent = paths[1] ? formatWanExact(paths[1].values[m]) : '--';
  el('scrubV2').textContent = paths[2] ? formatWanExact(paths[2].values[m]) : '--';
}

function applyChartCoords(coords, chart) {
  chartState.currentCoords = coords;

  for (let j = 0; j < 4; j++) {
    const yPos = coords.gridYs[j].toFixed(1);
    chartState.gridLines[j].setAttribute('y1', yPos);
    chartState.gridLines[j].setAttribute('y2', yPos);
    chartState.gridLabels[j].setAttribute('y', (coords.gridYs[j] + 3.5).toFixed(1));
    const tickVal = chart.minVal + (j * chart.span) / 3;
    chartState.gridLabels[j].textContent = (tickVal / 10000).toFixed(0);
  }

  const ry = coords.reserveY.toFixed(1);
  chartState.reserveLine.setAttribute('y1', ry);
  chartState.reserveLine.setAttribute('y2', ry);
  chartState.reserveLabel.setAttribute('y', Math.max(12, coords.reserveY - 5).toFixed(1));
  chartState.reserveLabel.textContent = `底线 ${chart.reserveWan}万`;

  for (let i = 0; i < 3; i++) {
    const p = chart.paths[i];
    if (!p) continue;
    chartState.curvePaths[i].setAttribute('stroke', p.color);
    chartState.curvePaths[i].setAttribute('d', buildPathD(coords.ys[i]));

    const bg = chartState.breachGroups[i];
    if (p.breach !== null) {
      const bx = chartX(p.breach).toFixed(1);
      const by = coords.ys[i][p.breach].toFixed(1);
      bg.g.setAttribute('display', 'inline');
      bg.glow.setAttribute('cx', bx);
      bg.glow.setAttribute('cy', by);
      bg.dot.setAttribute('cx', bx);
      bg.dot.setAttribute('cy', by);
    } else {
      bg.g.setAttribute('display', 'none');
    }
  }

  updateScrubOverlay(coords);
}

function buildTargetCoords(chart) {
  const { reserve, minVal: lo, span, paths } = chart;
  const gridYs = [];
  for (let j = 0; j < 4; j++) {
    gridYs.push(chartY(lo + (j * span) / 3, lo, span));
  }
  return {
    gridYs,
    reserveY: chartY(reserve, lo, span),
    ys: paths.map((p) => p.values.map((v) => chartY(v, lo, span))),
  };
}

function renderChart(chart) {
  const svg = el('stressSvg');
  if (!svg || !chart) return;
  if (!chartState.domReady) initChartDom(svg);

  chartState.targetChart = chart;
  const targetCoords = buildTargetCoords(chart);

  if (chartState.morphRaf) {
    cancelAnimationFrame(chartState.morphRaf);
    chartState.morphRaf = 0;
  }

  if (!chartState.currentCoords || prefersReducedMotion()) {
    applyChartCoords(targetCoords, chart);
    return;
  }

  const fromCoords = {
    gridYs: [...chartState.currentCoords.gridYs],
    reserveY: chartState.currentCoords.reserveY,
    ys: chartState.currentCoords.ys.map((arr) => [...arr]),
  };

  const duration = 220;
  const start = performance.now();

  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const ease = 1 - Math.pow(1 - t, 3);
    const interp = {
      gridYs: fromCoords.gridYs.map((a, j) => a + (targetCoords.gridYs[j] - a) * ease),
      reserveY: fromCoords.reserveY + (targetCoords.reserveY - fromCoords.reserveY) * ease,
      ys: fromCoords.ys.map((arr, idx) =>
        arr.map((a, m) => a + (targetCoords.ys[idx][m] - a) * ease)
      ),
    };
    applyChartCoords(interp, chart);
    if (t < 1) {
      chartState.morphRaf = requestAnimationFrame(step);
    } else {
      chartState.morphRaf = 0;
      applyChartCoords(targetCoords, chart);
    }
  };
  chartState.morphRaf = requestAnimationFrame(step);
}

function bindChartScrubbing() {
  const touchArea = el('chartTouchArea');
  const svg = el('stressSvg');
  const scrubBar = el('chartScrubBar');
  if (!touchArea || !svg) return;

  let activePointerId = null;
  let cachedSvgRect = null;

  const scrubFromClientX = (clientX) => {
    const rect = cachedSvgRect || svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * CHART_W;
    const ratio = clamp((svgX - CHART_PAD_L) / CHART_PLOT_W, 0, 1);
    const nextMonth = Math.round(ratio * 36);
    if (nextMonth !== chartState.activeMonth || !chartState.isScrubbing) {
      chartState.activeMonth = nextMonth;
      updateScrubOverlay();
    }
  };

  touchArea.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    activePointerId = e.pointerId;
    cachedSvgRect = svg.getBoundingClientRect();
    chartState.isScrubbing = true;
    scrubBar?.classList.add('is-scrubbing');
    try {
      touchArea.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture edge cases.
    }
    scrubFromClientX(e.clientX);
  });

  touchArea.addEventListener('pointermove', (e) => {
    if (activePointerId !== e.pointerId) return;
    scrubFromClientX(e.clientX);
  });

  const endScrub = (e) => {
    if (activePointerId !== null && e.pointerId !== undefined && activePointerId !== e.pointerId) return;
    activePointerId = null;
    cachedSvgRect = null;
    chartState.isScrubbing = false;
    scrubBar?.classList.remove('is-scrubbing');
    updateScrubOverlay();
  };

  touchArea.addEventListener('pointerup', endScrub);
  touchArea.addEventListener('pointercancel', endScrub);
  touchArea.addEventListener('lostpointercapture', endScrub);
}

// ---------- Spring-Animated Risk Cards ----------
const riskAnimators = {};

function initRiskAnimators() {
  const defs = [
    ['career', 'careerBodyWrap', 'careerBody'],
    ['edu', 'eduBodyWrap', 'eduBody'],
    ['oneOff', 'oneOffBodyWrap', 'oneOffBody'],
    ['rate', 'rateBodyWrap', 'rateBody'],
  ];
  defs.forEach(([key, wrapId, bodyId]) => {
    const wrap = el(wrapId);
    const body = el(bodyId);
    if (!wrap || !body) return;
    riskAnimators[key] = {
      wrap,
      body,
      initialized: false,
      isOpen: false,
      spring: new AppleSpring({
        damping: 1.0,
        response: 0.34,
        precision: 0.5,
        velocityPrecision: 3,
      }),
    };
  });
}

function setRiskCardOpen(key, nextOpen) {
  const anim = riskAnimators[key];
  if (!anim) return;
  const { wrap, body, spring } = anim;
  const head = document.querySelector(`[data-toggle="${key}"]`);
  if (head) head.setAttribute('aria-expanded', String(nextOpen));
  wrap.setAttribute('aria-hidden', String(!nextOpen));

  if (!anim.initialized) {
    anim.initialized = true;
    anim.isOpen = nextOpen;
    if (nextOpen) {
      wrap.style.height = 'auto';
      wrap.style.opacity = '1';
      spring.jump(body.scrollHeight || 96);
    } else {
      wrap.style.height = '0px';
      wrap.style.opacity = '0';
      spring.jump(0);
    }
    return;
  }

  if (anim.isOpen === nextOpen) return;
  anim.isOpen = nextOpen;

  if (prefersReducedMotion()) {
    spring.stop();
    wrap.style.transition = 'opacity 180ms ease';
    if (nextOpen) {
      wrap.style.height = 'auto';
      wrap.style.opacity = '1';
    } else {
      wrap.style.height = '0px';
      wrap.style.opacity = '0';
    }
    return;
  }

  wrap.style.transition = '';
  const measured = Math.max(1, body.scrollHeight);

  if (nextOpen) {
    const startH = wrap.offsetHeight || 0;
    if (!spring.running) spring.jump(startH);
    spring.setTarget(measured, {
      damping: 1.0,
      response: 0.34,
      onUpdate: (h) => {
        const clamped = Math.max(0, h);
        wrap.style.height = `${clamped.toFixed(1)}px`;
        wrap.style.opacity = Math.min(1, clamped / measured).toFixed(3);
      },
      onComplete: () => {
        if (anim.isOpen) {
          wrap.style.height = 'auto';
          wrap.style.opacity = '1';
        }
      },
    });
  } else {
    const startH = wrap.offsetHeight || measured;
    const denom = Math.max(startH, measured, 1);
    if (!spring.running) spring.jump(startH);
    spring.setTarget(0, {
      damping: 1.0,
      response: 0.32,
      onUpdate: (h) => {
        const clamped = Math.max(0, h);
        wrap.style.height = `${clamped.toFixed(1)}px`;
        wrap.style.opacity = Math.min(1, clamped / denom).toFixed(3);
      },
      onComplete: () => {
        if (!anim.isOpen) {
          wrap.style.height = '0px';
          wrap.style.opacity = '0';
        }
      },
    });
  }
}

// ---------- Origin-Anchored Help Popover ----------
function createPopoverController() {
  const pop = el('helpPopover');
  const textEl = el('helpPopoverText');
  let activeTrigger = null;
  let isOpen = false;
  const spring = new AppleSpring({
    damping: 1.0,
    response: 0.25,
    precision: 0.01,
    velocityPrecision: 0.05,
  });

  function close() {
    if (!isOpen && !pop.classList.contains('is-open')) return;
    isOpen = false;
    if (activeTrigger) {
      activeTrigger.setAttribute('aria-expanded', 'false');
      activeTrigger = null;
    }
    pop.classList.remove('is-open');
    pop.setAttribute('aria-hidden', 'true');

    if (prefersReducedMotion()) {
      spring.stop();
      pop.style.opacity = '0';
      pop.style.transform = '';
      return;
    }

    spring.setTarget(0, {
      damping: 1.0,
      response: 0.2,
      onUpdate: (p) => {
        const s = 0.84 + 0.16 * p;
        pop.style.opacity = Math.max(0, Math.min(1, p)).toFixed(3);
        pop.style.transform = `scale(${s.toFixed(3)})`;
      },
    });
  }

  function open(btn) {
    const key = btn.dataset.help;
    const copy = HELP_COPY[key];
    if (!copy) return;

    if (isOpen && activeTrigger === btn) {
      close();
      return;
    }

    if (activeTrigger && activeTrigger !== btn) {
      activeTrigger.setAttribute('aria-expanded', 'false');
    }

    activeTrigger = btn;
    btn.setAttribute('aria-expanded', 'true');
    textEl.textContent = copy;

    // Position relative to trigger center inside viewport
    pop.style.visibility = 'hidden';
    pop.classList.add('is-open');
    pop.setAttribute('aria-hidden', 'false');
    pop.style.transform = 'scale(1)';

    const btnRect = btn.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;

    const btnCenterX = btnRect.left + btnRect.width / 2;
    const left = clamp(btnCenterX - popRect.width / 2, margin, Math.max(margin, vw - popRect.width - margin));
    const fitsBelow = btnRect.bottom + 8 + popRect.height <= vh - margin;
    const top = fitsBelow
      ? btnRect.bottom + 8
      : Math.max(margin, btnRect.top - popRect.height - 8);

    const originX = clamp(btnCenterX - left, 14, Math.max(14, popRect.width - 14));
    const originY = fitsBelow ? 0 : popRect.height;

    pop.style.left = `${left.toFixed(1)}px`;
    pop.style.top = `${top.toFixed(1)}px`;
    pop.style.transformOrigin = `${originX.toFixed(1)}px ${originY.toFixed(1)}px`;
    pop.style.visibility = 'visible';

    isOpen = true;
    if (prefersReducedMotion()) {
      spring.jump(1);
      pop.style.transform = '';
      pop.style.opacity = '1';
      return;
    }

    spring.jump(0);
    pop.style.opacity = '0';
    pop.style.transform = 'scale(0.84)';
    spring.setTarget(1, {
      damping: 1.0,
      response: 0.25,
      onUpdate: (p) => {
        const s = 0.84 + 0.16 * p;
        pop.style.opacity = Math.max(0, Math.min(1, p)).toFixed(3);
        pop.style.transform = `scale(${s.toFixed(3)})`;
      },
    });
  }

  document.addEventListener('pointerdown', (e) => {
    if (!isOpen) return;
    if (pop.contains(e.target) || e.target.closest('.help-dot')) return;
    close();
  });

  window.addEventListener('resize', () => {
    if (isOpen) close();
  }, { passive: true });

  window.addEventListener('scroll', () => {
    if (isOpen) close();
  }, { passive: true });

  return { open, close, isOpen: () => isOpen };
}

// ---------- Interruptible Draggable Apple Bottom Sheets ----------
function createBottomSheetController(onOpened) {
  const backdrop = el('sheetBackdrop');
  const appViewport = el('appViewport');
  const sheetIds = ['sheetLoanPlan', 'sheetSplit', 'sheetCompare'];
  const ctrls = new Map();
  let activeCtrl = null;
  let dragSession = null;
  let depthActive = false;
  let cachedScrollY = 0;

  function setDepth(p) {
    if (!appViewport) return;
    if (prefersReducedMotion() || p <= 0.001) {
      if (depthActive) {
        depthActive = false;
        appViewport.style.transform = '';
        appViewport.style.transformOrigin = '';
        appViewport.style.borderRadius = '';
        appViewport.style.overflow = '';
        appViewport.style.willChange = '';
      }
      return;
    }
    const scale = 1 - p * 0.048;
    if (!depthActive) {
      depthActive = true;
      cachedScrollY = Math.round(window.scrollY);
      appViewport.style.willChange = 'transform';
      appViewport.style.transformOrigin = `50% ${cachedScrollY}px`;
      appViewport.style.borderRadius = '18px';
      appViewport.style.overflow = 'hidden';
    }
    appViewport.style.transform = `scale(${scale.toFixed(4)})`;
  }

  function applyProgress(ctrl, y) {
    const h = ctrl.cachedH || 420;
    const p = clamp(1 - y / h, 0, 1);
    ctrl.el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    if (backdrop) backdrop.style.opacity = p.toFixed(3);
    setDepth(p);
  }

  function finalizeClose(ctrl) {
    ctrl.state = 'closed';
    ctrl.el.classList.remove('is-mounted', 'is-reduced-open');
    ctrl.el.style.transform = '';
    if (activeCtrl === ctrl) {
      activeCtrl = null;
      if (backdrop) {
        backdrop.classList.remove('is-active');
        backdrop.style.opacity = '0';
      }
      setDepth(0);
    }
  }

  function close(targetIdOrEl, velocity = 0) {
    const ctrl = typeof targetIdOrEl === 'string' ? ctrls.get(targetIdOrEl) : [...ctrls.values()].find((c) => c.el === targetIdOrEl);
    if (!ctrl || ctrl.state === 'closed') return;

    ctrl.state = 'closing';
    ctrl.el.setAttribute('aria-hidden', 'true');
    clearTimeout(ctrl.reducedTimer);

    if (prefersReducedMotion()) {
      ctrl.spring.stop();
      ctrl.el.classList.remove('is-reduced-open');
      if (backdrop) backdrop.style.opacity = '0';
      setDepth(0);
      ctrl.reducedTimer = setTimeout(() => {
        if (ctrl.state === 'closing') finalizeClose(ctrl);
      }, 190);
      return;
    }

    const h = Math.max(260, ctrl.el.offsetHeight || ctrl.cachedH || 420);
    ctrl.cachedH = h;
    const damping = Math.abs(velocity) > 350 ? 0.82 : 1.0;
    ctrl.spring.setTarget(h, {
      velocity,
      damping,
      response: 0.34,
      onUpdate: (y) => applyProgress(ctrl, y),
      onComplete: () => {
        if (ctrl.state === 'closing') finalizeClose(ctrl);
      },
    });
  }

  function open(sheetId) {
    const ctrl = ctrls.get(sheetId);
    if (!ctrl) return;

    if (activeCtrl && activeCtrl !== ctrl) {
      activeCtrl.spring.stop();
      clearTimeout(activeCtrl.reducedTimer);
      activeCtrl.el.setAttribute('aria-hidden', 'true');
      finalizeClose(activeCtrl);
    }

    clearTimeout(ctrl.reducedTimer);
    activeCtrl = ctrl;
    ctrl.el.classList.add('is-mounted');
    ctrl.el.setAttribute('aria-hidden', 'false');
    if (backdrop) backdrop.classList.add('is-active');

    if (prefersReducedMotion()) {
      ctrl.spring.jump(0);
      ctrl.el.style.transform = '';
      setDepth(0);
      ctrl.state = 'open';
      requestAnimationFrame(() => {
        if (activeCtrl === ctrl && ctrl.state === 'open') {
          ctrl.el.classList.add('is-reduced-open');
          if (backdrop) backdrop.style.opacity = '1';
        }
      });
      if (onOpened) onOpened(sheetId);
      return;
    }

    ctrl.el.classList.remove('is-reduced-open');
    const h = Math.max(260, ctrl.el.offsetHeight || 420);
    ctrl.cachedH = h;
    if (ctrl.state === 'closed') {
      ctrl.spring.jump(h);
      applyProgress(ctrl, h);
    }
    ctrl.state = 'opening';
    ctrl.spring.setTarget(0, {
      damping: 1.0,
      response: 0.34,
      onUpdate: (y) => applyProgress(ctrl, y),
      onComplete: () => {
        if (ctrl.state === 'opening') {
          ctrl.state = 'open';
          applyProgress(ctrl, 0);
        }
      },
    });

    if (onOpened) onOpened(sheetId);
  }

  sheetIds.forEach((id) => {
    const sheetEl = el(id);
    if (!sheetEl) return;
    const ctrl = {
      id,
      el: sheetEl,
      state: 'closed',
      reducedTimer: 0,
      tracker: new VelocityTracker(90),
      spring: new AppleSpring({
        damping: 1.0,
        response: 0.34,
        precision: 0.4,
        velocityPrecision: 2,
      }),
    };
    ctrls.set(id, ctrl);

    const sheetBody = sheetEl.querySelector('.sheet-body');

    // Close button handlers inside sheet
    sheetEl.querySelectorAll('[data-sheet-close]').forEach((btn) => {
      btn.addEventListener('click', () => close(id, 0));
    });

    const beginDrag = (e, startY) => {
      ctrl.spring.stop();
      clearTimeout(ctrl.reducedTimer);
      ctrl.cachedH = Math.max(260, sheetEl.offsetHeight || ctrl.cachedH || 420);
      ctrl.state = 'dragging';
      ctrl.el.setAttribute('aria-hidden', 'false');
      ctrl.tracker.reset(startY);
      dragSession = {
        ctrl,
        pointerId: e.pointerId,
        startPointerY: e.clientY,
        startY,
        pending: false,
      };
      try {
        sheetEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture edge cases.
      }
    };

    // Use capture phase so grabbing a closing sheet anywhere interrupts immediately
    sheetEl.addEventListener(
      'pointerdown',
      (e) => {
        if (prefersReducedMotion()) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.target.closest('[data-sheet-close]')) return;
        if (e.target.closest('input, textarea, select')) return;

        // If closing or opening mid-flight: grab anywhere stops motion and tracks 1:1
        if (ctrl.state === 'closing' || ctrl.state === 'opening') {
          e.preventDefault();
          beginDrag(e, ctrl.spring.value);
          return;
        }

        if (ctrl.state !== 'open') return;

        // Grab handle / header area: immediate 1:1 drag
        if (e.target.closest('[data-sheet-drag]')) {
          if (e.target.closest('button')) return;
          beginDrag(e, ctrl.spring.value);
          return;
        }

        // Top-of-scroll pull-to-dismiss inside .sheet-body
        if (sheetBody && sheetBody.contains(e.target) && sheetBody.scrollTop <= 0 && !e.target.closest('button')) {
          dragSession = {
            ctrl,
            pointerId: e.pointerId,
            startPointerY: e.clientY,
            startY: ctrl.spring.value,
            pending: true,
          };
        }
      },
      { capture: true }
    );

    sheetEl.addEventListener('pointermove', (e) => {
      if (!dragSession || dragSession.ctrl !== ctrl || dragSession.pointerId !== e.pointerId) return;

      if (dragSession.pending) {
        const dy = e.clientY - dragSession.startPointerY;
        if (dy < -6) {
          dragSession = null;
          return;
        }
        if (dy > 6 && (!sheetBody || sheetBody.scrollTop <= 0)) {
          dragSession.pending = false;
          ctrl.spring.stop();
          ctrl.state = 'dragging';
          dragSession.startPointerY = e.clientY;
          dragSession.startY = ctrl.spring.value;
          ctrl.tracker.reset(dragSession.startY);
          try {
            sheetEl.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture edge cases.
          }
        } else {
          return;
        }
      }

      const h = ctrl.cachedH || Math.max(260, sheetEl.offsetHeight || 420);
      const rawY = dragSession.startY + (e.clientY - dragSession.startPointerY);
      const y = rawY < 0 ? rubberband(rawY, h, 0.55) : rawY;
      ctrl.tracker.add(y);
      ctrl.spring.value = y;
      applyProgress(ctrl, y);
    });

    const finishDrag = (e) => {
      if (!dragSession || dragSession.ctrl !== ctrl || dragSession.pointerId !== e.pointerId) return;
      const wasPending = dragSession.pending;
      dragSession = null;
      if (wasPending || ctrl.state !== 'dragging') return;

      const h = Math.max(260, sheetEl.offsetHeight || 420);
      const vy = ctrl.tracker.getVelocity();
      const currentY = ctrl.spring.value;
      const projectedY = currentY + project(vy, 0.992);
      const shouldDismiss = projectedY > h * 0.42 || (currentY > h * 0.55 && vy >= -120);

      if (shouldDismiss) {
        close(id, vy);
      } else {
        ctrl.state = 'opening';
        ctrl.spring.setTarget(0, {
          velocity: vy,
          damping: Math.abs(vy) > 350 ? 0.82 : 1.0,
          response: 0.34,
          onUpdate: (y) => applyProgress(ctrl, y),
          onComplete: () => {
            if (ctrl.state === 'opening') {
              ctrl.state = 'open';
              applyProgress(ctrl, 0);
            }
          },
        });
      }
    };

    sheetEl.addEventListener('pointerup', finishDrag);
    sheetEl.addEventListener('pointercancel', finishDrag);
  });

  if (backdrop) {
    backdrop.addEventListener('click', () => {
      if (activeCtrl) close(activeCtrl.id, 0);
    });
  }

  return {
    open,
    close,
    closeActive: () => {
      if (activeCtrl) close(activeCtrl.id, 0);
    },
    isOpen: (sheetId) => {
      if (sheetId) {
        const c = ctrls.get(sheetId);
        return Boolean(c && c.state !== 'closed');
      }
      return Boolean(activeCtrl && activeCtrl.state !== 'closed');
    },
  };
}

// ---------- UI Rendering ----------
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

function renderCompareStrip() {
  const openBtn = el('openCompareBtn');
  const saveBtn = el('saveCompareBtn');
  const grid = el('compareGrid');
  const emptyHint = el('compareEmptyHint');

  if (saveBtn) saveBtn.textContent = `+ 暂存对比 (${savedHouses.length}/3)`;
  if (openBtn) {
    openBtn.hidden = savedHouses.length === 0;
    openBtn.textContent = `对比 (${savedHouses.length})`;
  }
  if (emptyHint) emptyHint.hidden = savedHouses.length > 0;
  if (!grid) return;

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
          <button type="button" class="compare-del-btn" data-del-idx="${idx}" aria-label="删除方案">×</button>
        </div>
        <div class="compare-kv"><span>总价/首付</span><strong>${item.priceDownText}</strong></div>
        <div class="compare-kv"><span>月供/实掏</span><strong>${item.monthlyText}</strong></div>
        <div class="compare-kv"><span>买后余钱</span><strong>${item.remainingText}</strong></div>
        <div class="compare-kv"><span>断收可撑</span><strong>${item.runwayText}</strong></div>
        <div class="compare-kv"><span>综合判定</span><strong class="${riskCls}">${item.riskText}</strong></div>
      `;

      const selectOrDelete = (e) => {
        if (e.target && e.target.closest('.compare-del-btn')) {
          e.stopPropagation();
          savedHouses.splice(idx, 1);
          saveCompareList();
          renderCompareStrip();
          showToast('已移除该对比方案');
          return;
        }
        const restored = decodeShareQuery(item.query);
        if (restored) {
          state = { ...DEFAULT_INPUT, ...restored };
          render();
          sheetController?.close('sheetCompare');
          showToast(`已切回：${item.label}`);
        }
      };

      card.addEventListener('click', selectOrDelete);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectOrDelete(e);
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
  setVal('bgExtra', state.extra);
  setVal('bgIncome', round2((Number(state.primaryInc) || 0) + (Number(state.spouseInc) || 0)));
  setVal('bgExpenses', round2((Number(state.mandatory) || 0) + (Number(state.flex) || 0)));

  const targetBudget = guide.safeMaxPrice > 0 ? guide.safeMaxPrice : 0;
  updateAnimatedNumber('budgetMaxPrice', 'budgetMaxPrice', targetBudget, String(targetBudget));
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

  getBtnGroup('.bg-reserve-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.bgReserve) === Number(state.reserve));
  });
  budgetDirty = false;
}

function setMode(nextMode) {
  mode = nextMode === 'budget' ? 'budget' : 'stress';
  el('budgetSection').hidden = mode !== 'budget';
  el('mainModeWrap').hidden = mode !== 'stress';
  el('tabStressMode').classList.toggle('active', mode === 'stress');
  el('tabStressMode').setAttribute('aria-selected', String(mode === 'stress'));
  el('tabBudgetMode').classList.toggle('active', mode === 'budget');
  el('tabBudgetMode').setAttribute('aria-selected', String(mode === 'budget'));
  modeSeg?.sync(false);
  syncStickyVisibility();
  if (mode === 'budget') {
    if (budgetDirty) renderBudgetMode();
  } else if (stressDirty) {
    renderStressMode();
  }
}

function updateVerdictRows(scenarioNotes) {
  const container = el('scenarioVerdicts');
  if (!container) return;
  if (!persistentLists.verdictRows || persistentLists.verdictRows.length !== scenarioNotes.length) {
    const rows = scenarioNotes.map((s) => {
      const row = document.createElement('div');
      row.className = 'verdict-row';
      const left = document.createElement('span');
      const dot = document.createElement('span');
      dot.textContent = '●';
      const labelNode = document.createTextNode('');
      const endingEl = document.createElement('strong');
      endingEl.className = 'text-white';
      left.append(dot, labelNode, endingEl);
      const right = document.createElement('span');
      row.append(left, right);
      return { row, dot, labelNode, endingEl, right };
    });
    container.replaceChildren(...rows.map((r) => r.row));
    persistentLists.verdictRows = rows;
  }
  for (let i = 0; i < scenarioNotes.length; i++) {
    const s = scenarioNotes[i];
    const r = persistentLists.verdictRows[i];
    r.dot.style.color = s.color;
    r.labelNode.nodeValue = ` ${s.label} · 3年后 `;
    r.endingEl.textContent = s.endingText;
    r.right.className = s.breachBad ? 'is-bad' : 'is-good';
    r.right.textContent = s.breachText;
  }
}

function updateCheckupRows(checkup) {
  const container = el('freedomGrid');
  if (!container) return;
  if (!persistentLists.checkupRows || persistentLists.checkupRows.length !== checkup.length) {
    const rows = checkup.map(() => {
      const row = document.createElement('div');
      row.className = 'checkup-row';
      const k = document.createElement('span');
      k.className = 'small-muted';
      const v = document.createElement('strong');
      row.append(k, v);
      return { row, k, v };
    });
    container.replaceChildren(...rows.map((r) => r.row));
    persistentLists.checkupRows = rows;
  }
  for (let i = 0; i < checkup.length; i++) {
    const item = checkup[i];
    const r = persistentLists.checkupRows[i];
    r.k.textContent = item.label;
    r.v.className = levelClass(item.level);
    r.v.textContent = item.level;
  }
}

function renderStressMode() {
  const vm = buildViewModel(state);
  lastVm = vm;
  stressDirty = false;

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

  // Module 1
  el('payLabel').textContent = display.payLabel;
  updateAnimatedNumber('heroMonthly', 'heroMonthly', result.first, display.monthlyText);
  el('heroSub').textContent = display.heroSub;
  el('lblLoan').textContent = display.totalLoanText;
  el('lblInterest').textContent = display.interestText;
  el('barP').style.width = `${display.principalPct}%`;
  el('barI').style.width = `${display.interestPct}%`;
  el('fiveYearTruth').textContent = display.fiveYearTruth;
  el('downPctText').textContent = `首付 ${display.downPct}%`;
  const loanSyncEl = el('loanSync');
  let loanStrong = loanSyncEl._strong;
  if (!loanStrong) {
    loanStrong = loanSyncEl.querySelector('strong');
    loanSyncEl._strong = loanStrong;
  }
  const loanWanVal = `${Math.max(0, Number(input.price) - Number(input.down))} 万`;
  if (loanStrong) loanStrong.textContent = loanWanVal;
  else loanSyncEl.textContent = `贷款 ${loanWanVal}`;
  el('loanPlanSummaryText').textContent = display.loanPlanSummary;

  // Sheet live summaries
  const loanLive = el('sheetLoanLive');
  if (loanLive) {
    loanLive.textContent = `当前月供 ${display.monthlyText} 元 · ${display.interestText}`;
  }
  const splitLive = el('sheetSplitLive');
  if (splitLive) {
    splitLive.textContent = `买后剩 ${display.remainingText} · 断收可撑 ${display.runwayText}`;
  }

  el('bankRateBox').classList.toggle('is-dim', input.type === 'fund');
  el('fundRateBox').classList.toggle('is-dim', input.type === 'bank');
  el('fundQuotaRow').hidden = input.type !== 'mixed';

  getBtnGroup('.price-preset-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.pricePreset) === Number(input.price));
  });
  getBtnGroup('.ratio-btn').forEach((b) => {
    b.classList.toggle('active', Math.abs(display.downPct - Math.round(Number(b.dataset.ratio) * 100)) <= 1);
  });
  getBtnGroup('.type-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === input.type));
  getBtnGroup('.method-btn').forEach((b) => b.classList.toggle('active', b.dataset.method === input.method));

  if (sheetController?.isOpen('sheetLoanPlan')) {
    if (_segSyncRaf) cancelAnimationFrame(_segSyncRaf);
    _segSyncRaf = requestAnimationFrame(() => {
      _segSyncRaf = 0;
      loanTypeSeg?.sync(false);
      repayMethodSeg?.sync(false);
    });
  }

  // Module 2
  getBtnGroup('.reserve-preset-btn').forEach((b) => {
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
  el('cardCareer').classList.toggle('on', Boolean(input.careerOn));
  el('careerSub').textContent = display.careerSub;
  setRiskCardOpen('career', Boolean(input.careerOn));

  el('cardEdu').classList.toggle('on', Boolean(input.eduOn));
  el('eduSub').textContent = display.eduSub;
  setRiskCardOpen('edu', Boolean(input.eduOn));

  el('cardOneOff').classList.toggle('on', Boolean(input.oneOffOn));
  el('oneOffSub').textContent = display.oneOffSub;
  setRiskCardOpen('oneOff', Boolean(input.oneOffOn));

  el('cardRate').classList.toggle('on', Boolean(input.rateOn));
  el('rateSub').textContent = display.rateSub;
  setRiskCardOpen('rate', Boolean(input.rateOn));

  el('spouseZeroBtn').hidden = !display.hasSpouse;
  getBtnGroup('.cmode-btn').forEach((b) => b.classList.toggle('amber-active', b.dataset.cmode === input.careerMode));
  getBtnGroup('.cmonth-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.cmonth) === Number(input.careerMonth)));
  getBtnGroup('.etier-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.etier) === Number(input.eduTier)));
  getBtnGroup('.ekids-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.ekids) === Number(input.eduKids)));
  getBtnGroup('.emonth-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.emonth) === Number(input.eduMonth)));
  getBtnGroup('.oamt-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.oamt) === Number(input.oneOffAmt)));
  getBtnGroup('.omonth-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.omonth) === Number(input.oneOffMonth)));
  getBtnGroup('.rhike-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.rhike) === Number(input.rateHike)));
  getBtnGroup('.rmonth-btn').forEach((b) => b.classList.toggle('amber-active', Number(b.dataset.rmonth) === Number(input.rateMonth)));

  // Collision banner
  el('collisionBanner').hidden = !result.hasCollision;
  if (result.hasCollision) {
    el('collisionBanner').textContent = '⚠ ' + display.collisionText;
  }

  // Persistent morphing chart & verdicts (zero DOM churn)
  renderChart(chart);
  updateVerdictRows(display.scenarioNotes);
  updateCheckupRows(display.checkup);
  el('replanNote').textContent = display.replanNote;
}

function render() {
  if (mode === 'budget') {
    stressDirty = true;
    renderBudgetMode();
  } else {
    budgetDirty = true;
    renderStressMode();
  }
  saveState();
}

// ---------- Delegated Instant Press Feedback ----------
function bindPressFeedback() {
  let pressedEl = null;
  const clearPressed = () => {
    if (pressedEl) {
      pressedEl.classList.remove('is-pressed');
      pressedEl = null;
    }
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target.closest('.pressable, .mode-btn, .m-seg-btn');
    if (!target || target.disabled) return;
    if (pressedEl && pressedEl !== target) pressedEl.classList.remove('is-pressed');
    pressedEl = target;
    target.classList.add('is-pressed');
  });

  document.addEventListener('pointerup', clearPressed, { passive: true });
  document.addEventListener('pointercancel', clearPressed, { passive: true });
  window.addEventListener('blur', clearPressed, { passive: true });
}

// ---------- Hold-to-Accelerate Steppers ----------
function bindHoldSteppers() {
  document.querySelectorAll('.step-btn, .step-mini-btn').forEach((btn) => {
    const field = btn.dataset.stepField;
    const delta = Number(btn.dataset.stepDelta) || 0;
    let holdTimer = 0;
    let repeatTimer = 0;
    let activePointerId = null;

    const stopRepeat = () => {
      clearTimeout(holdTimer);
      clearTimeout(repeatTimer);
      holdTimer = 0;
      repeatTimer = 0;
      activePointerId = null;
    };

    const startRepeatLoop = (delayMs, stepCount) => {
      repeatTimer = setTimeout(() => {
        if (activePointerId === null) return;
        applyStep(field, delta);
        const nextDelay = stepCount < 3 ? 130 : stepCount < 8 ? 85 : 55;
        startRepeatLoop(nextDelay, stepCount + 1);
      }, delayMs);
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      stopRepeat();
      activePointerId = e.pointerId;
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture edge cases.
      }
      applyStep(field, delta);
      holdTimer = setTimeout(() => {
        if (activePointerId !== null) {
          startRepeatLoop(150, 0);
        }
      }, 360);
    });

    btn.addEventListener('pointerup', stopRepeat);
    btn.addEventListener('pointercancel', stopRepeat);
    btn.addEventListener('lostpointercapture', stopRepeat);
    btn.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') stopRepeat();
    });

    // Keyboard accessibility (Enter / Space)
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        applyStep(field, delta);
      }
    });
  });
}

function bindEvents() {
  bindPressFeedback();
  bindHoldSteppers();
  bindChartScrubbing();

  // Segmented controls
  modeSeg = attachSegmentedIndicator(el('modeSwitch'), '.mode-btn.active');
  loanTypeSeg = attachSegmentedIndicator(el('segLoanType'), '.type-btn.active');
  repayMethodSeg = attachSegmentedIndicator(el('segRepayMethod'), '.method-btn.active');

  // Bottom sheets
  sheetController = createBottomSheetController((sheetId) => {
    if (sheetId === 'sheetLoanPlan') {
      requestAnimationFrame(() => {
        loanTypeSeg?.sync(true);
        repayMethodSeg?.sync(true);
      });
    }
  });

  el('openLoanSheetBtn').addEventListener('click', () => sheetController.open('sheetLoanPlan'));
  el('openSplitSheetBtn').addEventListener('click', () => sheetController.open('sheetSplit'));
  el('openCompareBtn').addEventListener('click', () => sheetController.open('sheetCompare'));

  // Anchored help popover
  const popover = createPopoverController();
  document.querySelectorAll('.help-dot').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      popover.open(btn);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (popover.isOpen()) {
      popover.close();
      return;
    }
    if (sheetController.isOpen()) {
      sheetController.closeActive();
    }
  });

  // Top mode switch
  el('tabStressMode').addEventListener('click', () => setMode('stress'));
  el('tabBudgetMode').addEventListener('click', () => setMode('budget'));

  // Mode 2 inputs
  el('bgCash').addEventListener('input', (e) => {
    state.cash = e.target.value === '' ? '' : Math.max(0, Number(e.target.value));
    render();
  });
  el('bgExtra').addEventListener('input', (e) => {
    state.extra = e.target.value === '' ? '' : Math.max(0, Number(e.target.value));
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
    stressDirty = true;
    setMode('stress');
    saveState();
    showToast(`已填入 ${lastBudget.safeMaxPrice} 万预算，继续压力测算`);
  });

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

  // Save to compare
  el('saveCompareBtn').addEventListener('click', () => {
    const vm = ensureLastVm();
    if (!vm || !vm.ok) return;
    if (savedHouses.length >= 3) {
      showToast('最多暂存 3 套对比，可先在对比面板移除一套');
      sheetController.open('sheetCompare');
      return;
    }
    const snap = buildCompareSnapshot(state, vm);
    if (!snap) return;
    savedHouses.push(snap);
    saveCompareList();
    renderCompareStrip();
    showToast(`已暂存「${snap.label}」至对比 (${savedHouses.length}/3)`);
  });

  el('clearCompareBtn').addEventListener('click', () => {
    savedHouses = [];
    saveCompareList();
    renderCompareStrip();
    showToast('已清空对比栏');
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

  // Risk card toggles
  const toggleMap = { career: 'careerOn', edu: 'eduOn', oneOff: 'oneOffOn', rate: 'rateOn' };
  document.querySelectorAll('[data-toggle]').forEach((head) => {
    const toggle = () => {
      const k = toggleMap[head.dataset.toggle];
      if (!k) return;
      state[k] = !state[k];
      render();
    };
    head.addEventListener('click', toggle);
    head.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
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
    copyText(buildSummaryText(state, ensureLastVm(), { platform: 'web' }), '已复制测算摘要');
  });

  el('shareLinkBtn').addEventListener('click', () => {
    const url = `${window.location.origin}${window.location.pathname}?${encodeShareQuery(state)}`;
    copyText(url, '已复制带参数分享链接');
  });

  document.querySelectorAll('.copy-ai-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      copyText(buildAiSkillPrompt(state, ensureLastVm(), { platform: 'web' }), '已复制当前数据 + AI Skill 提示词，粘贴给 AI 即可');
    });
  });

  el('resetBtn').addEventListener('click', () => {
    state = { ...DEFAULT_INPUT };
    render();
    showToast('已恢复默认示例数据');
  });

  window.addEventListener('pagehide', flushSaveState);
  window.addEventListener('beforeunload', flushSaveState);
}

loadInitialState();
initRiskAnimators();
bindEvents();
initStickyObserver();
renderCompareStrip();
setMode(window.location.search ? 'stress' : 'budget');
requestAnimationFrame(() => modeSeg?.sync(true));

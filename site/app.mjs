import {
  DEFAULT_INPUT,
  estimateExtraCost,
  buildViewModel,
  buildBudgetGuide,
  buildCompareSnapshot,
  buildSummaryText,
  buildAiSkillPrompt,
  encodeShareQuery,
  decodeShareQuery,
} from './ledger-core.mjs';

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

function renderChart(chart) {
  const svg = el('stressSvg');
  const ns = 'http://www.w3.org/2000/svg';
  svg.replaceChildren();

  const w = 460;
  const h = 165;
  const padL = 38;
  const padR = 14;
  const padT = 18;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const { reserve, reserveWan, minVal: lo, span, paths } = chart;
  const x = (i) => padL + (i / 36) * plotW;
  const y = (v) => padT + plotH - ((v - lo) / span) * plotH;

  function node(tag, attrs, text) {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text !== undefined) n.textContent = text;
    svg.appendChild(n);
  }

  for (let j = 0; j < 4; j++) {
    const v = lo + (j * span) / 3;
    node('line', { x1: padL, x2: w - padR, y1: y(v), y2: y(v), stroke: 'rgba(255,255,255,0.08)' });
    node('text', { x: padL - 6, y: y(v) + 3.5, 'text-anchor': 'end', fill: '#7a7a7e', 'font-size': 10.5 }, (v / 10000).toFixed(0));
  }

  const ry = y(reserve);
  node('line', { x1: padL, x2: w - padR, y1: ry, y2: ry, stroke: 'rgba(255,255,255,0.58)', 'stroke-width': 1.2, 'stroke-dasharray': '5 4' });
  node('text', { x: w - padR, y: Math.max(12, ry - 5), 'text-anchor': 'end', fill: '#f5f5f7', 'font-size': 10.5, 'font-weight': 600 }, `底线 ${reserveWan}万`);

  paths.forEach((p) => {
    node('polyline', {
      points: p.values.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' '),
      fill: 'none',
      stroke: p.color,
      'stroke-width': 2.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    if (p.breach !== null) {
      const bx = x(p.breach);
      const by = y(p.values[p.breach]);
      node('circle', { cx: bx, cy: by, r: 6.5, fill: 'rgba(255,69,58,0.28)' });
      node('circle', { cx: bx, cy: by, r: 3.4, fill: '#ff453a', stroke: '#ffffff', 'stroke-width': 1.2 });
    }
  });

  [0, 12, 24, 36].forEach((m) => {
    node('text', { x: x(m), y: h - 4, 'text-anchor': 'middle', fill: '#7a7a7e', 'font-size': 10.5 }, m === 0 ? '买后' : m + '月');
  });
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

function renderCompareStrip() {
  const strip = el('compareStrip');
  const grid = el('compareGrid');
  el('saveCompareBtn').textContent = `+ 暂存对比 (${savedHouses.length}/3)`;

  if (!savedHouses.length) {
    strip.hidden = true;
    return;
  }
  strip.hidden = false;

  grid.replaceChildren(
    ...savedHouses.map((item, idx) => {
      const card = document.createElement('div');
      card.className = 'compare-item';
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
      card.addEventListener('click', (e) => {
        if (e.target.closest('.compare-del-btn')) {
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

  el('budgetMaxPrice').textContent = guide.safeMaxPrice > 0 ? String(guide.safeMaxPrice) : '0';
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

function setMode(nextMode) {
  mode = nextMode === 'budget' ? 'budget' : 'stress';
  el('budgetSection').hidden = mode !== 'budget';
  el('mainModeWrap').hidden = mode !== 'stress';
  el('tabStressMode').classList.toggle('active', mode === 'stress');
  el('tabStressMode').setAttribute('aria-selected', String(mode === 'stress'));
  el('tabBudgetMode').classList.toggle('active', mode === 'budget');
  el('tabBudgetMode').setAttribute('aria-selected', String(mode === 'budget'));
  if (mode === 'budget') renderBudgetMode();
}

function render() {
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
  el('verdictPill').className = `risk-pill ${riskCls}`;
  el('verdictPill').textContent = display.riskText;
  el('bridgeDot').className = `status-dot ${riskCls}`;
  el('bridgeResult').textContent = display.bridgeResult;

  // Module 1
  el('payLabel').textContent = display.payLabel;
  el('heroMonthly').textContent = display.monthlyText;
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

  // Risk cards
  el('cardCareer').classList.toggle('on', input.careerOn);
  el('careerBody').hidden = !input.careerOn;
  el('careerSub').textContent = display.careerSub;

  el('cardEdu').classList.toggle('on', input.eduOn);
  el('eduBody').hidden = !input.eduOn;
  el('eduSub').textContent = display.eduSub;

  el('cardOneOff').classList.toggle('on', input.oneOffOn);
  el('oneOffBody').hidden = !input.oneOffOn;
  el('oneOffSub').textContent = display.oneOffSub;

  el('cardRate').classList.toggle('on', input.rateOn);
  el('rateBody').hidden = !input.rateOn;
  el('rateSub').textContent = display.rateSub;

  el('spouseZeroBtn').hidden = !display.hasSpouse;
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

  // Chart & verdicts
  renderChart(chart);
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

  renderCompareStrip();
  saveState();
}

function bindEvents() {
  // Top mode switch
  el('tabStressMode').addEventListener('click', () => setMode('stress'));
  el('tabBudgetMode').addEventListener('click', () => setMode('budget'));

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

  // Steppers
  document.querySelectorAll('.step-btn, .step-mini-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const field = btn.dataset.stepField;
      const delta = Number(btn.dataset.stepDelta) || 0;
      if (field === 'price') {
        updatePrice((Number(state.price) || 0) + delta);
      } else if (field === 'down') {
        state.lockReserveToDown = false;
        state.down = Math.min(Number(state.price) || 0, Math.max(0, (Number(state.down) || 0) + delta));
      } else if (field === 'reserve') {
        state.reserve = Math.max(0, (Number(state.reserve) || 0) + delta);
      }
      render();
    });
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

  // Collapsible drawers
  el('toggleLoanPlanBtn').addEventListener('click', () => {
    const drawer = el('loanPlanDrawer');
    const open = drawer.hidden;
    drawer.hidden = !open;
    el('toggleLoanPlanBtn').setAttribute('aria-expanded', String(open));
    el('loanPlanCaret').textContent = open ? '收起 ▴' : '修改利率/年限 ▾';
  });

  el('toggleSplitBtn').addEventListener('click', () => {
    const drawer = el('splitDrawer');
    const open = drawer.hidden;
    drawer.hidden = !open;
    el('toggleSplitBtn').setAttribute('aria-expanded', String(open));
    el('splitCaret').textContent = open ? '收起 ▴' : '展开 ▾';
  });

  // Help micro-tips
  document.querySelectorAll('.help-dot').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.help === 'income' ? 'helpIncome' : 'helpExpenses';
      const tip = el(targetId);
      if (tip) tip.hidden = !tip.hidden;
    });
  });

  // Save to compare
  el('saveCompareBtn').addEventListener('click', () => {
    if (!lastVm || !lastVm.ok) return;
    if (savedHouses.length >= 3) {
      showToast('最多暂存 3 套对比，可先删除其中一套');
      return;
    }
    const snap = buildCompareSnapshot(state, lastVm);
    if (!snap) return;
    savedHouses.push(snap);
    saveCompareList();
    renderCompareStrip();
    showToast(`已暂存「${snap.label}」至对比栏`);
  });

  el('clearCompareBtn').addEventListener('click', () => {
    savedHouses = [];
    saveCompareList();
    renderCompareStrip();
    showToast('已清空对比栏');
  });

  // 3-tier tax/reno presets (shared by Mode 1 & Mode 2)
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
        state.down = Math.min(state.price, Math.max(Math.ceil(state.price * 0.15), Math.round(Number(state.cash) - Number(state.extra) - Number(state.reserve))));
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
    head.addEventListener('click', () => {
      const k = toggleMap[head.dataset.toggle];
      if (!k) return;
      state[k] = !state[k];
      render();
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
setMode('stress');
render();

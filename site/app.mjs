import {
  DEFAULT_INPUT,
  estimateExtraCost,
  buildViewModel,
  buildSummaryText,
  buildAiSkillPrompt,
  encodeShareQuery,
  decodeShareQuery,
} from './ledger-core.mjs';

const STORAGE_KEY = 'ffp_web_state_v7';
const el = (id) => document.getElementById(id);

let state = { ...DEFAULT_INPUT };
let lastVm = null;

function loadInitialState() {
  const fromUrl = decodeShareQuery(window.location.search);
  if (fromUrl) {
    state = { ...DEFAULT_INPUT, ...fromUrl };
    return;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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

function updateTrack(input) {
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const val = Number(input.value) || 0;
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--pct', Math.max(0, Math.min(100, pct)).toFixed(1) + '%');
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

function render() {
  const vm = buildViewModel(state);
  lastVm = vm;

  if (!vm.ok) {
    el('errorBanner').hidden = false;
    el('errorBanner').textContent = vm.error;
    return;
  }
  el('errorBanner').hidden = true;

  const { input, display, result, chart } = vm;
  // Sync locked down payment back to state
  state.down = Number(input.down);

  // Sync form controls without clobbering active focused input unnecessarily
  const setVal = (id, val) => {
    const node = el(id);
    if (node && document.activeElement !== node) node.value = String(val);
  };
  setVal('numPrice', input.price);
  el('slPrice').value = Math.min(800, Math.max(80, Number(input.price)));
  setVal('numDown', input.down);
  el('slDown').max = Math.max(10, Number(input.price));
  el('slDown').value = Number(input.down);
  setVal('inYears', input.years);
  setVal('inBankRate', input.bankRate);
  setVal('inFundRate', input.fundRate);
  setVal('inFundQuota', input.fund);
  setVal('inCash', input.cash);
  setVal('inExtra', input.extra);
  setVal('inPrimaryInc', input.primaryInc);
  setVal('inSpouseInc', input.spouseInc);
  setVal('inFundOffset', input.fundOffset);
  setVal('inMandatory', input.mandatory);
  setVal('inFlex', input.flex);
  setVal('inCurrentRent', input.currentRent);
  setVal('inAnnualBonus', input.annualBonus);
  el('slReserve').value = Math.min(120, Math.max(0, Number(input.reserve)));
  [el('slPrice'), el('slDown'), el('slReserve')].forEach(updateTrack);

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
  el('downPctText').textContent = `万 (${display.downPct}%)`;
  el('loanSync').innerHTML = `贷款 <strong class="text-white">${Math.max(0, Number(input.price) - Number(input.down))} 万</strong>`;

  el('bankRateBox').classList.toggle('is-dim', input.type === 'fund');
  el('fundRateBox').classList.toggle('is-dim', input.type === 'bank');
  el('fundQuotaRow').hidden = input.type !== 'mixed';

  document.querySelectorAll('.ratio-btn').forEach((b) => {
    b.classList.toggle('active', Math.abs(display.downPct - Math.round(Number(b.dataset.ratio) * 100)) <= 1);
  });
  document.querySelectorAll('.type-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === input.type));
  document.querySelectorAll('.method-btn').forEach((b) => b.classList.toggle('active', b.dataset.method === input.method));

  // Module 2
  const autoChip = el('autoExtraChip');
  autoChip.classList.toggle('active', Boolean(input.autoExtra));
  autoChip.textContent = input.autoExtra ? `随总价${display.extraPctText}` : `手动 ${display.extraPctText}`;
  el('valReserve').textContent = `${input.reserve} 万`;
  el('maxDownHint').textContent = display.maxDownHint;
  el('maxDownHint').className = display.belowMinDown ? 'small-muted is-warn' : 'small-muted';
  el('safeBudgetHint').textContent = display.safeBudgetHint;
  el('lockReserveBtn').classList.toggle('green-active', input.lockReserveToDown);
  el('lockReserveBtn').textContent = input.lockReserveToDown ? '联动首付：已开启' : '联动首付：关';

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
      const l = document.createElement('span');
      l.className = 'small-muted';
      l.textContent = item.label;
      const r = document.createElement('strong');
      r.className = levelClass(item.level);
      r.textContent = item.level === '未开启' ? '未开启' : `${item.level} · ${item.detail}`;
      row.append(l, r);
      return row;
    })
  );
  el('replanNote').textContent = display.replanNote;

  saveState();
}

// Event bindings
el('slPrice').addEventListener('input', (e) => {
  const np = Number(e.target.value);
  if (!state.lockReserveToDown) {
    const ratio = state.price > 0 ? state.down / state.price : 0.33;
    state.down = Math.round((np * ratio) / 5) * 5;
  }
  state.price = np;
  if (state.autoExtra) state.extra = estimateExtraCost(np);
  render();
});

el('numPrice').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  if (!Number.isFinite(v) || v <= 0) return;
  if (!state.lockReserveToDown) {
    const ratio = state.price > 0 ? state.down / state.price : 0.33;
    state.down = Math.round(v * ratio);
  }
  state.price = v;
  if (state.autoExtra) state.extra = estimateExtraCost(v);
  render();
});

el('autoExtraChip').addEventListener('click', () => {
  state.autoExtra = !state.autoExtra;
  if (state.autoExtra) {
    state.extra = estimateExtraCost(state.price);
    showToast(`已开启税费装修随总价估算（当前 ${state.extra} 万）`);
  } else {
    showToast('已切换为手动填写税费与装修');
  }
  render();
});

el('slDown').addEventListener('input', (e) => {
  state.lockReserveToDown = false;
  state.down = Number(e.target.value);
  render();
});

el('numDown').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  if (!Number.isFinite(v) || v < 0) return;
  state.lockReserveToDown = false;
  state.down = Math.min(state.price, v);
  render();
});

document.querySelectorAll('.ratio-btn').forEach((b) =>
  b.addEventListener('click', () => {
    state.lockReserveToDown = false;
    state.down = Math.round((state.price * Number(b.dataset.ratio)) / 5) * 5;
    render();
  })
);
document.querySelectorAll('.type-btn').forEach((b) => b.addEventListener('click', () => { state.type = b.dataset.type; render(); }));
document.querySelectorAll('.method-btn').forEach((b) => b.addEventListener('click', () => { state.method = b.dataset.method; render(); }));

el('lockReserveBtn').addEventListener('click', () => {
  state.lockReserveToDown = !state.lockReserveToDown;
  render();
  showToast(state.lockReserveToDown ? '已开启：拖动应急底线将自动联动首付' : '已关闭底线联动首付');
});

el('alignDownBtn').addEventListener('click', () => {
  if (!lastVm || !lastVm.ok) return;
  state.down = lastVm.result.safeMaxDown;
  render();
  showToast(`已将首付调至 ${state.down} 万，守住 ${state.reserve} 万应急底线`);
});

document.querySelectorAll('.risk-head').forEach((h) => {
  h.addEventListener('click', () => {
    const k = h.dataset.toggle;
    if (k === 'career') state.careerOn = !state.careerOn;
    if (k === 'edu') state.eduOn = !state.eduOn;
    if (k === 'oneOff') state.oneOffOn = !state.oneOffOn;
    if (k === 'rate') state.rateOn = !state.rateOn;
    render();
  });
});

document.querySelectorAll('.cmode-btn').forEach((b) => b.addEventListener('click', () => { state.careerMode = b.dataset.cmode; render(); }));
document.querySelectorAll('.cmonth-btn').forEach((b) => b.addEventListener('click', () => { state.careerMonth = Number(b.dataset.cmonth); render(); }));
document.querySelectorAll('.etier-btn').forEach((b) => b.addEventListener('click', () => { state.eduTier = Number(b.dataset.etier); render(); }));
document.querySelectorAll('.ekids-btn').forEach((b) => b.addEventListener('click', () => { state.eduKids = Number(b.dataset.ekids); render(); }));
document.querySelectorAll('.emonth-btn').forEach((b) => b.addEventListener('click', () => { state.eduMonth = Number(b.dataset.emonth); render(); }));
document.querySelectorAll('.oamt-btn').forEach((b) => b.addEventListener('click', () => { state.oneOffAmt = Number(b.dataset.oamt); render(); }));
document.querySelectorAll('.omonth-btn').forEach((b) => b.addEventListener('click', () => { state.oneOffMonth = Number(b.dataset.omonth); render(); }));
document.querySelectorAll('.rhike-btn').forEach((b) => b.addEventListener('click', () => { state.rateHike = Number(b.dataset.rhike); render(); }));
document.querySelectorAll('.rmonth-btn').forEach((b) => b.addEventListener('click', () => { state.rateMonth = Number(b.dataset.rmonth); render(); }));

[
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
].forEach(([id, key]) => {
  el(id).addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (!Number.isFinite(v) || v < 0) return;
    if (key === 'extra') state.autoExtra = false;
    state[key] = key === 'years' ? Math.max(1, Math.min(50, Math.round(v))) : v;
    render();
  });
});

['inCurrentRent', 'inAnnualBonus'].forEach((id) => {
  const key = id === 'inCurrentRent' ? 'currentRent' : 'annualBonus';
  el(id).addEventListener('input', (e) => {
    state[key] = e.target.value.trim();
    saveState();
  });
});

el('slReserve').addEventListener('input', (e) => {
  state.reserve = Number(e.target.value);
  render();
});

el('resetBtn').addEventListener('click', () => {
  state = { ...DEFAULT_INPUT };
  try { window.localStorage.removeItem(STORAGE_KEY); } catch {}
  render();
  showToast('已恢复示例数字');
});

el('copySummaryBtn').addEventListener('click', () => {
  if (!lastVm || !lastVm.ok) return;
  copyText(buildSummaryText(state, lastVm, { platform: 'web' }), '已复制测算摘要，可直接发给家人');
});

el('shareLinkBtn').addEventListener('click', () => {
  if (!lastVm || !lastVm.ok) return;
  const qs = encodeShareQuery(state);
  const url = `${window.location.origin}${window.location.pathname}?${qs}`;
  copyText(url, '已复制带当前参数的分享链接');
});

document.querySelectorAll('.copy-ai-trigger').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!lastVm || !lastVm.ok) return;
    copyText(
      buildAiSkillPrompt(state, lastVm, { platform: 'web' }),
      '已复制「当前测算数据 + AI Skill 提示词」，粘贴给 AI 即可深度分析'
    );
  });
});

loadInitialState();
render();

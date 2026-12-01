import {
  DEFAULT_INPUT,
  buildViewModel,
  buildSummaryText,
  buildAiPromptText,
  estimateTaxesAndFees,
  estimateMaxBudget,
  encodeShareQuery,
  decodeShareQuery,
  formatWan,
  formatYuan,
} from './ledger-core.mjs';
import { renderDiscussionCardPng } from './card-export.mjs';

const DRAFT_KEY = 'ffp_home_ledger_web_draft_v2';
const PK_KEY = 'ffp_home_ledger_web_pk_v2';
const $ = (id) => document.getElementById(id);

const form = $('form');
const budgetForm = $('budget-form');
let currentVm = null;
let lastBudget = null;
let pkPlans = [];

const BOOL_IDS = ['tradeInEnabled', 'eventEnabled', 'prepayEnabled'];
const FIELD_IDS = Object.keys(DEFAULT_INPUT);

function readForm() {
  const p = {};
  for (const id of FIELD_IDS) {
    const el = $(id);
    if (!el) continue;
    p[id] = BOOL_IDS.includes(id) ? el.checked : el.value;
  }
  return p;
}

function applyInput(values) {
  for (const [k, v] of Object.entries(values)) {
    const el = $(k);
    if (!el) continue;
    if (BOOL_IDS.includes(k)) {
      el.checked = v === true || v === 'true' || v === '1' || v === 1;
    } else {
      el.value = String(v);
    }
  }
  // Auto-open advanced cards if active
  if (Number(values.fundMonthlyOffset) > 0 || Number(values.pendingFundWithdraw) > 0) {
    $('adv-fund-card').open = true;
  }
  if (values.tradeInEnabled) $('adv-tradein-card').open = true;
  if (values.eventEnabled) $('adv-event-card').open = true;
  if (values.prepayEnabled) $('adv-prepay-card').open = true;
}

function saveDraft(input) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(input));
  } catch {
    // Ignore storage quota errors
  }
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? { ...DEFAULT_INPUT, ...obj } : null;
  } catch {
    return null;
  }
}

function loadPkPlans() {
  try {
    const raw = localStorage.getItem(PK_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    pkPlans = Array.isArray(arr) ? arr.slice(0, 3) : [];
  } catch {
    pkPlans = [];
  }
}

function savePkPlans() {
  try {
    localStorage.setItem(PK_KEY, JSON.stringify(pkPlans.slice(0, 3)));
  } catch {
    // Ignore storage errors
  }
}

function renderChart(chartData) {
  const svg = $('chart');
  const ns = 'http://www.w3.org/2000/svg';
  svg.replaceChildren();
  const { reserve, minVal: lo, span, paths, eventWindow } = chartData;
  const x = (i) => 48 + (i / 36) * 515;
  const y = (v) => 172 - ((v - lo) / span) * 144;

  function el(tag, attrs, text) {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    svg.append(node);
    return node;
  }

  for (let j = 0; j < 4; j++) {
    const v = lo + (j * span) / 3;
    el('line', { x1: 48, x2: 563, y1: y(v), y2: y(v), stroke: '#e8e8ee' });
    el('text', { x: 40, y: y(v) + 4, 'text-anchor': 'end', fill: '#86868b', 'font-size': 11 }, (v / 10000).toFixed(0));
  }

  if (eventWindow) {
    const ex1 = x(Math.max(0, eventWindow.start - 1));
    const ex2 = x(eventWindow.end);
    el('rect', {
      x: ex1,
      y: 26,
      width: Math.max(4, ex2 - ex1),
      height: 148,
      fill: 'rgba(245, 158, 11, 0.12)',
      rx: 4,
    });
  }

  el('line', { x1: 48, x2: 563, y1: y(reserve), y2: y(reserve), stroke: '#777', 'stroke-dasharray': '4 4' });
  el('text', { x: 50, y: 14, fill: '#777', 'font-size': 10 }, '虚线：你设定的现金底线');

  paths.forEach((s) =>
    el('polyline', {
      points: s.values.map((v, j) => x(j) + ',' + y(v)).join(' '),
      fill: 'none',
      stroke: s.color,
      'stroke-width': 2.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
  );

  for (const n of [0, 12, 24, 36]) {
    el('text', { x: x(n), y: 202, 'text-anchor': 'middle', fill: '#86868b', 'font-size': 11 }, n === 0 ? '买后' : n + '个月');
  }

  const cursorLine = el('line', {
    x1: x(0),
    x2: x(0),
    y1: 24,
    y2: 174,
    stroke: '#1d1d1f',
    'stroke-width': 1,
    'stroke-dasharray': '2 2',
    opacity: '0',
  });
  const dots = paths.map((s) =>
    el('circle', { cx: x(0), cy: y(s.values[0]), r: 4, fill: s.color, stroke: '#fff', 'stroke-width': 1.5, opacity: '0' })
  );

  const probeAtClientX = (clientX) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const viewX = ((clientX - rect.left) / rect.width) * 580;
    const idx = Math.max(0, Math.min(36, Math.round(((viewX - 48) / 515) * 36)));
    const px = x(idx);
    cursorLine.setAttribute('x1', px);
    cursorLine.setAttribute('x2', px);
    cursorLine.setAttribute('opacity', '0.45');
    paths.forEach((s, i) => {
      dots[i].setAttribute('cx', px);
      dots[i].setAttribute('cy', y(s.values[idx]));
      dots[i].setAttribute('opacity', '1');
    });
    const label = idx === 0 ? '买后初期' : `第 ${idx} 个月`;
    $('chart-probe').textContent = `${label}：正常 ${formatWan(paths[0].values[idx])} ｜ 降幅 ${formatWan(paths[1].values[idx])} ｜ 零收 ${formatWan(paths[2].values[idx])}`;
  };

  svg.onmousemove = (e) => probeAtClientX(e.clientX);
  svg.ontouchmove = (e) => {
    if (e.touches && e.touches[0]) probeAtClientX(e.touches[0].clientX);
  };
  svg.onmouseleave = () => {
    cursorLine.setAttribute('opacity', '0');
    dots.forEach((d) => d.setAttribute('opacity', '0'));
    $('chart-probe').textContent = '移动鼠标或点击曲线查看某月余额（万元）';
  };
}

function updateBadges(raw) {
  const fundOn = Number(raw.fundMonthlyOffset) > 0 || Number(raw.pendingFundWithdraw) > 0;
  $('adv-fund-badge').textContent = fundOn ? '已启用' : '未启用';
  $('adv-fund-badge').className = fundOn ? 'on' : '';

  $('adv-tradein-badge').textContent = raw.tradeInEnabled ? '已启用' : '未启用';
  $('adv-tradein-badge').className = raw.tradeInEnabled ? 'on' : '';

  $('adv-event-badge').textContent = raw.eventEnabled ? '已启用' : '未启用';
  $('adv-event-badge').className = raw.eventEnabled ? 'on' : '';

  $('adv-prepay-badge').textContent = raw.prepayEnabled ? '已启用' : '未启用';
  $('adv-prepay-badge').className = raw.prepayEnabled ? 'on' : '';
}

function updateTaxPreview() {
  const price = Number($('price').value) || 0;
  const est = estimateTaxesAndFees({
    price,
    isFirstHome: $('taxFirstHome').value === 'true',
    isOver140: $('taxOver140').value === 'true',
    agentPct: $('taxAgentPct').value,
    miscWan: $('taxMiscWan').value,
  });
  $('tax-preview-text').textContent = `契税 ${est.deedTaxWan}万(${est.deedTaxRatePct}%) + 中介 ${est.agentFeeWan}万 + 杂费 ${est.miscWan}万 ≈ ${est.totalWan} 万`;
  return est;
}

function renderPkBoard() {
  const empty = $('pk-empty');
  const grid = $('pk-grid');
  if (!pkPlans.length) {
    empty.hidden = false;
    grid.hidden = true;
    grid.replaceChildren();
    return;
  }
  empty.hidden = true;
  grid.hidden = false;
  grid.replaceChildren(
    ...pkPlans.map((plan, idx) => {
      const vm = buildViewModel(plan.input);
      const card = document.createElement('article');
      card.className = 'compare-card' + (idx === 0 ? ' current' : '');

      const eb = document.createElement('p');
      eb.className = 'eyebrow';
      eb.textContent = `方案 ${String.fromCharCode(65 + idx)}`;
      const h = document.createElement('h3');
      h.textContent = plan.name;
      card.append(eb, h);

      if (vm.ok) {
        const r = vm.result;
        const dropBreach = r.paths[1].breach;
        const rows = [
          ['总价 / 首付', `${vm.input.price} 万 / ${vm.input.down} 万`],
          ['银行月供', `${formatYuan(r.first)} 元`],
          ['实际自掏', `${formatYuan(r.outOfPocketFirst)} 元`],
          ['买后剩余现金', formatWan(r.remaining)],
          [
            `降薪 ${vm.input.drop}% 触线`,
            dropBreach === null ? '36个月稳住' : dropBreach === 0 ? '买后即低于底线' : `第 ${dropBreach} 个月`,
          ],
          ['全期利息', formatWan(r.interest)],
        ];
        rows.forEach(([k, v]) => {
          const p = document.createElement('p');
          p.textContent = k;
          const b = document.createElement('b');
          b.textContent = v;
          p.append(b);
          card.append(p);
        });
      }

      const act = document.createElement('div');
      act.className = 'pk-actions';
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'text-button';
      loadBtn.textContent = '载入编辑';
      loadBtn.onclick = () => {
        applyInput(plan.input);
        update();
        $('calculator').scrollIntoView({ behavior: 'smooth' });
      };
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'text-button pk-del';
      delBtn.textContent = '移除';
      delBtn.onclick = () => {
        pkPlans.splice(idx, 1);
        savePkPlans();
        renderPkBoard();
      };
      act.append(loadBtn, delBtn);
      card.append(act);
      return card;
    })
  );
}

function update() {
  const typeVal = $('type').value;
  $('fund-label').hidden = typeVal !== 'mixed';
  $('bank-rate-label').hidden = typeVal === 'fund';
  $('fund-rate-label').hidden = typeVal === 'bank';

  const raw = readForm();
  updateBadges(raw);
  updateTaxPreview();
  saveDraft(raw);

  const vm = buildViewModel(raw);
  currentVm = vm;

  const isLedgerMode = !$('panel-ledger').hidden;
  $('mobile-bar').hidden = !isLedgerMode || !vm.ok;

  if (!vm.ok) {
    $('output').hidden = true;
    $('error').hidden = false;
    $('error').textContent = vm.error;
    $('compare').replaceChildren();
    return;
  }

  $('error').hidden = true;
  $('output').hidden = false;

  const adv = vm.advanced;
  $('payment-title').textContent = vm.display.paymentTitle;
  $('monthly').textContent = vm.display.monthlyText;
  $('loan-detail').textContent = vm.display.loanDetail;

  if (adv.hasOffset) {
    $('offset-pill').hidden = false;
    $('offset-pill').textContent = `公积金冲还 ${adv.offsetUsedText} 元 → 工资卡实掏 ${adv.outOfPocketText} 元 / 月`;
  } else {
    $('offset-pill').hidden = true;
  }

  $('remaining-label').textContent = adv.hasPending ? '提取前剩余现金' : '买后剩余现金';
  $('remaining').textContent = vm.display.remainingText;
  if (adv.hasPending) {
    $('remaining-sub').hidden = false;
    $('remaining-sub').textContent = `计划提取到账后：${adv.remainingAfterPendingText}`;
  } else {
    $('remaining-sub').hidden = true;
  }

  $('surplus').textContent = vm.display.surplusText;
  $('total').textContent = vm.display.totalText;
  $('interest').textContent = vm.display.interestText;
  $('cash-note').className = 'notice' + (vm.display.cashNoteWarning ? ' warning' : '');
  $('cash-note').textContent = vm.display.cashNote;
  $('drop-label').textContent = vm.display.dropLabel;
  $('legend-event').hidden = !adv.hasEvent;

  // Mobile sticky bar
  $('mb-monthly').textContent = `${vm.display.monthlyText}元`;
  $('mb-out').textContent = `${adv.outOfPocketText}元`;
  $('mb-rem').textContent = vm.display.remainingText;

  // Trade-in stress table
  if (adv.hasTradeIn && adv.tradeInStress.length) {
    $('trade-in-box').hidden = false;
    $('trade-in-net-badge').textContent = `当前按 ${vm.input.oldHomeDiscount}% 净得 ${adv.tradeInNetText}`;
    $('trade-in-rows').replaceChildren(
      ...adv.tradeInStress.map((row) => {
        const tr = document.createElement('tr');
        const td1 = document.createElement('td');
        td1.textContent = row.discount === 0 ? '按原估值' : `降价 ${row.discount}%`;
        const td2 = document.createElement('td');
        td2.textContent = `${row.sellPriceWan} 万`;
        const td3 = document.createElement('td');
        td3.textContent = formatWan(row.netProceeds);
        const td4 = document.createElement('td');
        td4.textContent = formatWan(row.remaining);
        if (row.shortCash) td4.className = 'warn';
        tr.append(td1, td2, td3, td4);
        return tr;
      })
    );
  } else {
    $('trade-in-box').hidden = true;
  }

  // Prepayment card
  if (adv.hasPrepay && adv.prepay) {
    $('prepay-box').hidden = false;
    const pp = adv.prepay;
    if (!pp.ok) {
      $('prepay-error').hidden = false;
      $('prepay-error').textContent = pp.error;
      $('prepay-grid').replaceChildren();
      $('prepay-sub-badge').textContent = '参数待调整';
      $('prepay-cash-note').textContent = '';
    } else {
      $('prepay-error').hidden = true;
      $('prepay-sub-badge').textContent = `第 ${pp.prepayMonth} 个月还 ${formatWan(pp.actualPrepayYuan)}`;
      const makeCard = (title, big, lines) => {
        const div = document.createElement('div');
        div.className = 'prepay-card';
        const st = document.createElement('strong');
        st.textContent = title;
        const b = document.createElement('div');
        b.className = 'pp-big';
        b.textContent = big;
        div.append(st, b);
        lines.forEach((l) => {
          const p = document.createElement('p');
          p.textContent = l;
          div.append(p);
        });
        return div;
      };
      $('prepay-grid').replaceChildren(
        makeCard('方式 A · 缩短年限', `省息 ${formatWan(pp.shortenTerm.savedInterest)}`, [
          pp.shortenTerm.bankOnlyShortened
            ? `商贷少还 ${pp.shortenTerm.monthsReduced} 个月（商贷共 ${pp.shortenTerm.newTotalMonths} 期）`
            : `少还 ${pp.shortenTerm.monthsReduced} 个月（共 ${pp.shortenTerm.newTotalMonths} 期）`,
          `月供维持约 ${formatYuan(pp.shortenTerm.newMonthlyPayment)} 元`,
        ]),
        makeCard('方式 B · 减少月供', `省息 ${formatWan(pp.reducePayment.savedInterest)}`, [
          `月供降至 ${formatYuan(pp.reducePayment.newMonthlyPayment)} 元`,
          `每月少还 ${formatYuan(pp.reducePayment.monthlyReduction)} 元`,
        ])
      );
      $('prepay-cash-note').textContent =
        pp.cashAfterPrepay !== null
          ? `正常收入下，第 ${pp.prepayMonth} 个月提前还完后现金约 ${formatWan(pp.cashAfterPrepay)}${pp.breachesReserve ? '（⚠️ 将低于你的现金底线）' : '（仍在安全底线之上）'}`
          : '';
    }
  } else {
    $('prepay-box').hidden = true;
  }

  $('scenario-notes').replaceChildren(
    ...vm.display.scenarioNotes.map((item) => {
      const el = document.createElement('p');
      el.textContent = item.text;
      return el;
    })
  );

  renderChart(vm.chart);

  $('compare').replaceChildren(
    ...vm.comparisons.map((item) => {
      const card = document.createElement('article');
      card.className = 'compare-card' + (item.isCurrent ? ' current' : '');
      const title = document.createElement('p');
      title.className = 'eyebrow';
      title.textContent = item.eyebrow;
      const h = document.createElement('h3');
      h.textContent = item.title;
      card.append(title, h);

      if (item.ok) {
        for (const row of item.rows) {
          const line = document.createElement('p');
          const b = document.createElement('b');
          line.textContent = row.label;
          b.textContent = row.value;
          line.append(b);
          card.append(line);
        }
        if (item.warning) {
          const warning = document.createElement('p');
          warning.textContent = item.warning;
          card.append(warning);
        }
      } else {
        const err = document.createElement('p');
        err.textContent = item.error;
        card.append(err);
      }
      return card;
    })
  );
}

function updateBudget() {
  const params = {
    cash: $('b-cash').value,
    renovation: $('b-renovation').value,
    reserve: $('b-reserve').value,
    maxMonthlyOutOfPocket: $('b-maxOut').value,
    fundMonthlyOffset: $('b-offset').value,
    type: $('b-type').value,
    method: $('b-method').value,
    fund: $('b-fund').value,
    years: $('b-years').value,
    bankRate: $('b-bankRate').value,
    fundRate: $('b-fundRate').value,
    minDownRatioPct: $('b-minDown').value,
    feesRatePct: $('b-feesPct').value,
  };
  const res = estimateMaxBudget(params);
  lastBudget = { params, res };
  if (!res.ok) {
    $('budget-output').hidden = true;
    $('budget-error').hidden = false;
    $('budget-error').textContent = res.error;
    return;
  }
  $('budget-error').hidden = true;
  $('budget-output').hidden = false;
  $('budget-max-price').textContent = String(res.maxPrice);
  $('budget-limit-badge').textContent = '瓶颈分析';
  $('budget-limit-text').textContent = `当前主要卡点：${res.limitingFactor}（预计交易税费约 ${res.estimatedFees} 万元）`;
  $('budget-down').textContent = `${res.recommendedDown} 万`;
  $('budget-loan').textContent = `${res.maxLoan} 万`;
  $('budget-pay').textContent = `${formatYuan(res.firstPayment)} 元`;
  $('budget-rem').textContent = formatWan(res.remainingCash);

  $('budget-tiers').replaceChildren(
    ...res.tiers.map((t, idx) => {
      const card = document.createElement('div');
      card.className = 'tier-card' + (idx === 1 ? ' best' : '');
      const sm = document.createElement('small');
      sm.textContent = t.label;
      const st = document.createElement('strong');
      st.textContent = `${t.price} 万`;
      const p1 = document.createElement('p');
      p1.textContent = `首付 ${t.down}万 · 贷款 ${t.totalLoan}万`;
      const p2 = document.createElement('p');
      p2.textContent = `月供 ${formatYuan(t.firstPayment)}元 · 自掏 ${formatYuan(t.outOfPocketFirst)}元`;
      const p3 = document.createElement('p');
      p3.textContent = `买后现金 ${formatWan(t.remainingCash)}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '带入这套去细算 →';
      btn.onclick = () => {
        applyInput({
          price: t.price,
          down: t.down,
          cash: params.cash,
          fees: Math.round(t.price * (Number(params.feesRatePct) / 100) * 10) / 10,
          renovation: params.renovation,
          reserve: params.reserve,
          type: params.type,
          method: params.method,
          fund: params.type === 'bank' ? 0 : params.type === 'fund' ? t.totalLoan : Math.min(Number(params.fund), t.totalLoan),
          years: params.years,
          bankRate: params.bankRate,
          fundRate: params.fundRate,
          fundMonthlyOffset: params.fundMonthlyOffset,
        });
        switchMode('ledger');
        update();
      };
      card.append(sm, st, p1, p2, p3, btn);
      return card;
    })
  );
}

function switchMode(mode) {
  const isLedger = mode === 'ledger';
  $('panel-ledger').hidden = !isLedger;
  $('panel-budget').hidden = isLedger;
  $('mode-ledger-btn').classList.toggle('active', isLedger);
  $('mode-budget-btn').classList.toggle('active', !isLedger);
  $('mode-ledger-btn').setAttribute('aria-selected', String(isLedger));
  $('mode-budget-btn').setAttribute('aria-selected', String(!isLedger));
  $('mobile-bar').hidden = !isLedger || !currentVm || !currentVm.ok;
  if (!isLedger) updateBudget();
}

// Initial hydration: URL share -> localStorage draft -> defaults
const fromUrl = decodeShareQuery(window.location.search);
if (fromUrl) {
  applyInput(fromUrl);
} else {
  const draft = loadDraft();
  if (draft) applyInput(draft);
}
loadPkPlans();
renderPkBoard();

form.addEventListener('input', update);
form.addEventListener('change', update);
form.addEventListener('submit', (e) => e.preventDefault());
budgetForm.addEventListener('input', updateBudget);
budgetForm.addEventListener('change', updateBudget);
budgetForm.addEventListener('submit', (e) => e.preventDefault());

$('mode-ledger-btn').addEventListener('click', () => switchMode('ledger'));
$('mode-budget-btn').addEventListener('click', () => switchMode('budget'));
$('hero-to-budget').addEventListener('click', () => {
  switchMode('budget');
  $('calculator').scrollIntoView({ behavior: 'smooth' });
});

$('apply-tax').addEventListener('click', () => {
  const est = updateTaxPreview();
  $('fees').value = String(est.totalWan);
  update();
  $('action-status').textContent = `已填入估算交易税费 ${est.totalWan} 万元。`;
});

$('reset').addEventListener('click', () => {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore
  }
  applyInput(DEFAULT_INPUT);
  update();
  $('action-status').textContent = '已恢复默认示例数字并清除本地草稿。';
});

$('save-pk').addEventListener('click', () => {
  if (!currentVm || !currentVm.ok) return;
  const rawName = $('pk-name').value.trim();
  const name = rawName || `${currentVm.input.price}万 · 首付${currentVm.input.down}万`;
  if (pkPlans.length >= 3) {
    pkPlans.shift();
  }
  pkPlans.push({ name, input: readForm() });
  savePkPlans();
  renderPkBoard();
  $('pk-name').value = '';
  $('action-status').textContent = `已保存「${name}」到下方多套房 PK 台。`;
});

$('pk-demo').addEventListener('click', () => {
  pkPlans = [
    {
      name: '小户型学区 · 260万',
      input: { ...DEFAULT_INPUT, price: 260, down: 80, fees: 5, renovation: 12, fund: 80, fundMonthlyOffset: 2000 },
    },
    {
      name: '均衡通勤房 · 320万',
      input: { ...DEFAULT_INPUT, price: 320, down: 100, fees: 6.5, renovation: 20, fund: 80, fundMonthlyOffset: 2000 },
    },
    {
      name: '改善大三居 · 400万',
      input: { ...DEFAULT_INPUT, price: 400, down: 120, fees: 8.5, renovation: 25, fund: 80, fundMonthlyOffset: 2000 },
    },
  ];
  savePkPlans();
  renderPkBoard();
});

$('pk-clear').addEventListener('click', () => {
  pkPlans = [];
  savePkPlans();
  renderPkBoard();
});

$('export-card').addEventListener('click', () => {
  if (!currentVm || !currentVm.ok) return;
  const dataUrl = renderDiscussionCardPng(currentVm, $('pk-name').value.trim());
  if (!dataUrl) return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = '买房小账本-家庭讨论卡.png';
  a.click();
  $('action-status').textContent = '已生成高清家庭讨论卡片 PNG（纯本地绘制，未上传数据）。';
});

$('copy-share').addEventListener('click', async () => {
  const qs = encodeShareQuery(readForm());
  const url = `${window.location.origin}${window.location.pathname}?${qs}`;
  try {
    await navigator.clipboard.writeText(url);
    $('action-status').textContent = '已复制带参数分享链接，发给伴侣点开即可看到同一组数字。';
  } catch {
    $('action-status').textContent = url;
  }
});

$('copy-ai').addEventListener('click', async () => {
  if (!currentVm || !currentVm.ok) return;
  const prompt = buildAiPromptText(readForm(), currentVm);
  try {
    await navigator.clipboard.writeText(prompt);
    $('action-status').textContent = '已复制当前测算数据与分析提示词，直接粘贴给豆包 / DeepSeek / ChatGPT 即可。';
  } catch {
    $('action-status').textContent = prompt;
  }
});

$('export').addEventListener('click', () => {
  if (!currentVm || !currentVm.ok) return;
  const text = buildSummaryText(currentVm.input, currentVm.result, { platform: 'web' });
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = '买房小账本-测算.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('copy').addEventListener('click', async () => {
  const text =
    '请安装或加载买房小账本配套的 family-freedom-planner Skill。仓库：https://github.com/bxfzzti/family-freedom-planner ，路径：skills/family-freedom-planner。请完整读取 SKILL.md，说明是否持久安装、是否能执行脚本；复用我提供的已知信息，每轮最多问三个关键项，帮我分析首付、买后现金和收入变化。';
  try {
    await navigator.clipboard.writeText(text);
    $('copy-status').textContent = '已复制。粘贴给支持读取仓库和执行脚本的 Agent。';
  } catch {
    $('copy-status').textContent = text;
  }
});

update();

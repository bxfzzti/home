const {
  DEFAULT_INPUT,
  LOAN_TYPES,
  REPAY_METHODS,
  SCENARIO_COLORS,
  buildViewModel,
  buildSummaryText,
  estimateTaxesAndFees,
  estimateMaxBudget,
  encodeShareQuery,
  decodeShareQuery,
  formatWan,
  formatYuan,
} = require('../../utils/ledger-core.js');

const DRAFT_STORAGE_KEY = 'ffp_home_ledger_draft_v2';
const PK_STORAGE_KEY = 'ffp_home_ledger_pk_v2';
const BOOL_KEYS = ['tradeInEnabled', 'eventEnabled', 'prepayEnabled'];

function parseBool(v) {
  return v === true || v === 'true' || v === '1' || v === 1;
}

function stringifyForm(input) {
  const out = {};
  for (const k of Object.keys(DEFAULT_INPUT)) {
    const val = input[k] !== undefined ? input[k] : DEFAULT_INPUT[k];
    out[k] = BOOL_KEYS.includes(k) ? parseBool(val) : String(val);
  }
  return out;
}

function formatZeroBreach(breach) {
  if (breach === null || breach === undefined) return '全程不穿';
  if (breach === 0) return '买后即低于底线';
  return `第 ${breach} 个月`;
}

function decorateVm(rawVm) {
  if (!rawVm || !rawVm.ok) return rawVm;
  const r = rawVm.result;
  const inp = rawVm.input;
  const reserveYuan = Number(inp.reserve) * 10000;
  const zeroPath = r.paths && r.paths[2] ? r.paths[2] : null;
  const zeroBreachText = formatZeroBreach(zeroPath ? zeroPath.breach : null);
  const downNeedYuan = (Number(inp.down) + Number(inp.fees) + Number(inp.renovation)) * 10000;

  const uiTradeInStress = (rawVm.advanced.tradeInStress || []).map((row) => ({
    ...row,
    label: row.discount === 0 ? '按估价售出' : `降价 ${row.discount}% (${row.sellPriceWan}万)`,
    netProceedsText: formatWan(row.netProceeds),
    remainingText: formatWan(row.remaining),
    isDanger: row.remaining < reserveYuan,
  }));

  let uiPrepay = null;
  if (rawVm.advanced.prepay && rawVm.advanced.prepay.ok) {
    const pp = rawVm.advanced.prepay;
    uiPrepay = {
      ...pp,
      actualPrepayText: formatWan(pp.actualPrepayYuan),
      shortenTerm: {
        ...pp.shortenTerm,
        savedInterestText: formatWan(pp.shortenTerm.savedInterest),
        newMonthlyText: `${formatYuan(pp.shortenTerm.newMonthlyPayment)} 元`,
      },
      reducePayment: {
        ...pp.reducePayment,
        savedInterestText: formatWan(pp.reducePayment.savedInterest),
        monthlyReductionText: `${formatYuan(pp.reducePayment.monthlyReduction)} 元`,
        newMonthlyText: `${formatYuan(pp.reducePayment.newMonthlyPayment)} 元`,
      },
    };
  }

  return {
    ...rawVm,
    ui: {
      downNeedText: formatWan(downNeedYuan),
      firstPayText: `${formatYuan(r.first)} 元`,
      outOfPocketText: `${rawVm.advanced.outOfPocketText} 元`,
      offsetUsedText: `${rawVm.advanced.offsetUsedText} 元`,
      remainingText: rawVm.display.remainingText,
      remainingSafe: r.remaining >= reserveYuan,
      surplusText: rawVm.display.surplusText,
      totalText: rawVm.display.totalText,
      interestText: rawVm.display.interestText,
      zeroBreachText,
      zeroSafe: !zeroPath || zeroPath.breach === null,
      tradeInStress: uiTradeInStress,
      prepay: uiPrepay,
    },
  };
}

function getDemoPkPlans() {
  const presets = [
    {
      name: '市区刚需两居（300万）',
      input: {
        ...DEFAULT_INPUT,
        price: 300,
        down: 55,
        fees: 6,
        renovation: 15,
        cash: 120,
        reserve: 25,
        fund: 80,
        income: 2.2,
        expenses: 0.7,
        fundMonthlyOffset: 2600,
      },
    },
    {
      name: '近郊次新三居（350万）',
      input: {
        ...DEFAULT_INPUT,
        price: 350,
        down: 70,
        fees: 7,
        renovation: 20,
        cash: 150,
        reserve: 30,
        fund: 80,
        income: 2.5,
        expenses: 0.8,
        fundMonthlyOffset: 3200,
      },
    },
    {
      name: '置换改善四居（480万）',
      input: {
        ...DEFAULT_INPUT,
        price: 480,
        down: 180,
        fees: 11,
        renovation: 28,
        cash: 90,
        reserve: 35,
        fund: 100,
        income: 3.4,
        expenses: 1.05,
        fundMonthlyOffset: 4200,
        tradeInEnabled: true,
        oldHomeValue: 240,
        oldHomeLoan: 70,
        oldHomeSellFee: 5,
        oldHomeDiscount: 0,
      },
    },
  ];
  return presets.map((p) => {
    const vm = decorateVm(buildViewModel(p.input));
    return {
      id: p.name,
      name: p.name,
      input: p.input,
      priceText: `${p.input.price}万`,
      downNeedText: vm.ui.downNeedText,
      outPayText: vm.advanced.hasOffset ? vm.ui.outOfPocketText : vm.ui.firstPayText,
      remainText: vm.ui.remainingText,
      zeroText: vm.ui.zeroBreachText,
      okStatus: vm.ui.zeroSafe && vm.ui.remainingSafe,
    };
  });
}

Page({
  data: {
    mode: 'ledger',
    form: stringifyForm(DEFAULT_INPUT),
    loanTypes: LOAN_TYPES,
    repayMethods: REPAY_METHODS,
    sections: {
      tax: false,
      fund: false,
      tradeIn: false,
      event: false,
      prepay: false,
    },
    taxForm: {
      isFirstHome: true,
      isOver140: false,
      agentPct: '1',
      miscWan: '0.5',
    },
    taxPreview: {
      deedTaxRatePct: 1,
      deedTaxWan: 3.0,
      agentFeeWan: 3.0,
      miscWan: 0.5,
      totalWan: 6.5,
    },
    budgetForm: {
      cash: '150',
      renovation: '20',
      reserve: '30',
      maxMonthlyOutOfPocket: '9000',
      fundMonthlyOffset: '3200',
      type: 'mixed',
      method: 'annuity',
      fund: '80',
      years: '30',
      bankRate: '3.1',
      fundRate: '2.6',
      feesRatePct: '2',
      minDownRatioPct: '15',
    },
    budgetResult: null,
    pkPlans: [],
    pkName: '',
    hasSavedDraft: false,
    shareBanner: false,
    vm: null,
    chartLegend: [
      { key: 'normal', label: '收入正常', color: SCENARIO_COLORS[0] },
      { key: 'drop', label: '收入下降', color: SCENARIO_COLORS[1] },
      { key: 'zero', label: '零收入过渡', color: SCENARIO_COLORS[2] },
    ],
  },

  onLoad(options) {
    let initial = { ...DEFAULT_INPUT };
    let shareBanner = false;
    let hasSavedDraft = false;

    const fromQuery = decodeShareQuery(options || {});
    if (fromQuery) {
      initial = { ...DEFAULT_INPUT, ...fromQuery };
      shareBanner = true;
    } else {
      try {
        const draft = wx.getStorageSync(DRAFT_STORAGE_KEY);
        if (draft && typeof draft === 'object') {
          initial = { ...DEFAULT_INPUT, ...draft };
          hasSavedDraft = true;
        }
      } catch (e) {
        // ignore storage error
      }
    }

    let pkPlans = [];
    try {
      const savedPk = wx.getStorageSync(PK_STORAGE_KEY);
      if (Array.isArray(savedPk)) {
        pkPlans = savedPk.slice(0, 3);
      }
    } catch (e) {
      // ignore storage error
    }

    this.setData(
      {
        form: stringifyForm(initial),
        shareBanner,
        hasSavedDraft,
        pkPlans,
        sections: {
          tax: false,
          fund: Number(initial.fundMonthlyOffset) > 0 || Number(initial.pendingFundWithdraw) > 0,
          tradeIn: parseBool(initial.tradeInEnabled),
          event: parseBool(initial.eventEnabled),
          prepay: parseBool(initial.prepayEnabled),
        },
      },
      () => {
        this.recompute();
        this.recomputeTax();
        this.recomputeBudget();
      }
    );
  },

  onReady() {
    if (this.data.vm && this.data.vm.ok && this.data.mode === 'ledger') {
      this.initCanvasAndDraw();
    }
  },

  persistDraft(rawForm) {
    try {
      wx.setStorageSync(DRAFT_STORAGE_KEY, rawForm);
    } catch (e) {
      // ignore
    }
  },

  recompute() {
    const vm = decorateVm(buildViewModel(this.data.form));
    const dropPct = vm && vm.ok ? vm.input.drop : this.data.form.drop || 50;
    this.setData(
      {
        vm,
        'chartLegend[1].label': `降薪${dropPct}%`,
      },
      () => {
        if (vm && vm.ok && this.data.mode === 'ledger') {
          this.initCanvasAndDraw();
        }
      }
    );
  },

  recomputeTax() {
    const { form, taxForm } = this.data;
    const price = Number(form.price);
    if (!Number.isFinite(price) || price < 0) return;
    try {
      const est = estimateTaxesAndFees({
        price,
        isFirstHome: taxForm.isFirstHome,
        isOver140: taxForm.isOver140,
        agentPct: taxForm.agentPct === '' ? 1 : Number(taxForm.agentPct),
        miscWan: taxForm.miscWan === '' ? 0.5 : Number(taxForm.miscWan),
      });
      this.setData({ taxPreview: est });
    } catch (e) {
      // ignore transient invalid input
    }
  },

  recomputeBudget() {
    const res = estimateMaxBudget(this.data.budgetForm);
    let enriched = res;
    if (res.ok) {
      enriched = {
        ...res,
        firstPaymentText: `${formatYuan(res.firstPayment)} 元`,
        outOfPocketFirstText: `${formatYuan(res.outOfPocketFirst)} 元`,
        remainingCashText: formatWan(res.remainingCash),
        tiers: res.tiers.map((t, idx) => ({
          ...t,
          best: idx === 1,
          firstPaymentText: `${formatYuan(t.firstPayment)}元`,
          outOfPocketFirstText: `${formatYuan(t.outOfPocketFirst)}元`,
          remainingCashText: formatWan(t.remainingCash),
        })),
      };
    }
    this.setData({ budgetResult: enriched });
  },

  onSwitchMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!mode || mode === this.data.mode) return;
    this.setData({ mode }, () => {
      if (mode === 'ledger' && this.data.vm && this.data.vm.ok) {
        this.initCanvasAndDraw();
      } else if (mode === 'budget') {
        this.recomputeBudget();
      }
    });
  },

  onToggleSection(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    this.setData({
      [`sections.${key}`]: !this.data.sections[key],
    });
  },

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const value = e.detail.value;
    const nextForm = { ...this.data.form, [field]: value };
    this.persistDraft(nextForm);
    this.setData(
      {
        [`form.${field}`]: value,
        shareBanner: false,
      },
      () => {
        this.recompute();
        if (field === 'price') this.recomputeTax();
      }
    );
  },

  onSwitchChange(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const checked = Boolean(e.detail.value);
    const nextForm = { ...this.data.form, [field]: checked };
    this.persistDraft(nextForm);
    this.setData(
      {
        [`form.${field}`]: checked,
        shareBanner: false,
      },
      () => this.recompute()
    );
  },

  onSelectOption(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.currentTarget.dataset.value;
    if (!field || !value) return;
    const nextForm = { ...this.data.form, [field]: value };
    this.persistDraft(nextForm);
    this.setData(
      {
        [`form.${field}`]: value,
        shareBanner: false,
      },
      () => this.recompute()
    );
  },

  onTaxInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`taxForm.${field}`]: e.detail.value }, () => this.recomputeTax());
  },

  onTaxToggle(e) {
    const field = e.currentTarget.dataset.field;
    const val = e.currentTarget.dataset.value === 'true';
    this.setData({ [`taxForm.${field}`]: val }, () => this.recomputeTax());
  },

  onApplyTax() {
    this.recomputeTax();
    const total = String(this.data.taxPreview.totalWan);
    const nextForm = { ...this.data.form, fees: total };
    this.persistDraft(nextForm);
    this.setData(
      {
        'form.fees': total,
        'sections.tax': false,
      },
      () => {
        this.recompute();
        wx.showToast({ title: `已填入 ${total} 万元`, icon: 'success' });
      }
    );
  },

  onBudgetInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`budgetForm.${field}`]: e.detail.value }, () => this.recomputeBudget());
  },

  onBudgetOption(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.currentTarget.dataset.value;
    this.setData({ [`budgetForm.${field}`]: value }, () => this.recomputeBudget());
  },

  onApplyBudgetTier(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const res = this.data.budgetResult;
    if (!res || !res.ok || !res.tiers[idx]) return;
    const t = res.tiers[idx];
    const bf = this.data.budgetForm;
    const fees = Math.round(t.price * (Number(bf.feesRatePct) / 100) * 10) / 10;
    const fundVal =
      bf.type === 'bank'
        ? 0
        : bf.type === 'fund'
          ? t.totalLoan
          : Math.min(Number(bf.fund), t.totalLoan);

    const merged = {
      ...DEFAULT_INPUT,
      ...this.data.form,
      price: t.price,
      down: t.down,
      cash: Number(bf.cash),
      fees,
      renovation: Number(bf.renovation),
      reserve: Number(bf.reserve),
      type: bf.type,
      method: bf.method,
      fund: fundVal,
      years: Number(bf.years),
      bankRate: Number(bf.bankRate),
      fundRate: Number(bf.fundRate),
      fundMonthlyOffset: Number(bf.fundMonthlyOffset),
    };
    const nextForm = stringifyForm(merged);
    this.persistDraft(nextForm);
    this.setData(
      {
        mode: 'ledger',
        form: nextForm,
        'sections.fund': Number(bf.fundMonthlyOffset) > 0,
      },
      () => {
        this.recompute();
        this.recomputeTax();
        wx.showToast({ title: `已带入 ${t.price} 万方案`, icon: 'success' });
      }
    );
  },

  onPkNameInput(e) {
    this.setData({ pkName: e.detail.value });
  },

  onSavePk() {
    const vm = this.data.vm;
    if (!vm || !vm.ok) {
      wx.showToast({ title: '请先修正表单错误', icon: 'none' });
      return;
    }
    const label = (this.data.pkName || '').trim() || `方案${this.data.pkPlans.length + 1} · ${vm.input.price}万`;
    const entry = {
      id: String(Date.now()),
      name: label,
      input: vm.input,
      priceText: `${vm.input.price}万`,
      downNeedText: vm.ui.downNeedText,
      outPayText: vm.advanced.hasOffset ? vm.ui.outOfPocketText : vm.ui.firstPayText,
      remainText: vm.ui.remainingText,
      zeroText: vm.ui.zeroBreachText,
      okStatus: vm.ui.zeroSafe && vm.ui.remainingSafe,
    };
    const next = [entry, ...this.data.pkPlans].slice(0, 3);
    try {
      wx.setStorageSync(PK_STORAGE_KEY, next);
    } catch (e) {
      // ignore
    }
    this.setData({ pkPlans: next, pkName: '' });
    wx.showToast({ title: '已加入对比看板', icon: 'success' });
  },

  onLoadDemoPk() {
    const next = getDemoPkPlans();
    try {
      wx.setStorageSync(PK_STORAGE_KEY, next);
    } catch (e) {
      // ignore
    }
    this.setData({ pkPlans: next });
    wx.showToast({ title: '已载入 3 套示例', icon: 'success' });
  },

  onLoadPk(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const item = this.data.pkPlans[idx];
    if (!item || !item.input) return;
    const nextForm = stringifyForm({ ...DEFAULT_INPUT, ...item.input });
    this.persistDraft(nextForm);
    this.setData(
      {
        mode: 'ledger',
        form: nextForm,
        'sections.fund': Number(nextForm.fundMonthlyOffset) > 0 || Number(nextForm.pendingFundWithdraw) > 0,
        'sections.tradeIn': Boolean(nextForm.tradeInEnabled),
        'sections.event': Boolean(nextForm.eventEnabled),
        'sections.prepay': Boolean(nextForm.prepayEnabled),
      },
      () => {
        this.recompute();
        this.recomputeTax();
        wx.showToast({ title: `已加载 ${item.name}`, icon: 'success' });
      }
    );
  },

  onDeletePk(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const next = this.data.pkPlans.filter((_, i) => i !== idx);
    try {
      wx.setStorageSync(PK_STORAGE_KEY, next);
    } catch (err) {
      // ignore
    }
    this.setData({ pkPlans: next });
  },

  onReset() {
    const nextForm = stringifyForm(DEFAULT_INPUT);
    this.persistDraft(nextForm);
    this.setData(
      {
        form: nextForm,
        shareBanner: false,
        sections: { tax: false, fund: false, tradeIn: false, event: false, prepay: false },
      },
      () => {
        this.recompute();
        this.recomputeTax();
        wx.showToast({ title: '已恢复示例', icon: 'success' });
      }
    );
  },

  onRestoreDraft() {
    try {
      const draft = wx.getStorageSync(DRAFT_STORAGE_KEY);
      if (!draft || typeof draft !== 'object') return;
      const merged = { ...DEFAULT_INPUT, ...draft };
      this.setData(
        {
          form: stringifyForm(merged),
          shareBanner: false,
        },
        () => {
          this.recompute();
          this.recomputeTax();
        }
      );
    } catch (e) {
      // ignore
    }
  },

  onCopySummary() {
    const vm = this.data.vm;
    if (!vm || !vm.ok) return;
    const text = buildSummaryText(vm.input, vm.result, { platform: 'miniprogram' });
    wx.setClipboardData({
      data: text,
      success() {
        wx.showToast({ title: '已复制给家人对账', icon: 'success' });
      },
    });
  },

  onShareAppMessage() {
    const vm = this.data.vm;
    if (!vm || !vm.ok) {
      return {
        title: '买房小账本 · 算清房子，也算清生活',
        path: '/pages/index/index',
      };
    }
    const query = encodeShareQuery(vm.input);
    const monthly = vm.advanced.hasOffset ? vm.ui.outOfPocketText : vm.ui.firstPayText;
    return {
      title: `总价${vm.input.price}万 · 实掏${monthly} · 买后余${vm.ui.remainingText}`,
      path: `/pages/index/index?${query}`,
    };
  },

  onShareTimeline() {
    const vm = this.data.vm;
    const query = vm && vm.ok ? encodeShareQuery(vm.input) : '';
    return {
      title: vm && vm.ok
        ? `买房小账本：${vm.input.price}万方案 月供${vm.ui.firstPayText}`
        : '买房小账本 · 算清房子，也算清生活',
      query,
    };
  },

  initCanvasAndDraw() {
    const vm = this.data.vm;
    if (!vm || !vm.ok) return;
    const query = this.createSelectorQuery();
    query
      .select('#cashChart')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) return;
        const canvas = res[0].node;
        const width = res[0].width;
        const height = res[0].height;
        const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);
        this.drawChart(ctx, width, height, vm.chart);
      });
  },

  drawChart(ctx, width, height, chartData) {
    const padL = 44;
    const padR = 14;
    const padT = 18;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const { reserve, minVal: lo, span, paths, eventWindow } = chartData;

    const toX = (m) => padL + (m / 36) * plotW;
    const toY = (v) => padT + plotH - ((v - lo) / span) * plotH;

    ctx.clearRect(0, 0, width, height);

    if (eventWindow && eventWindow.end >= eventWindow.start) {
      const ex1 = toX(eventWindow.start);
      const ex2 = toX(eventWindow.end);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
      ctx.fillRect(ex1, padT, Math.max(4, ex2 - ex1), plotH);
    }

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px sans-serif';
    for (let i = 0; i <= 4; i++) {
      const ratio = i / 4;
      const valYuan = lo + ratio * span;
      const y = toY(valYuan);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillText(`${Math.round(valYuan / 10000)}万`, 2, y + 3);
    }

    const ry = toY(reserve);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padL, ry);
    ctx.lineTo(width - padR, ry);
    ctx.stroke();
    ctx.restore();

    paths.forEach((p) => {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      p.values.forEach((val, idx) => {
        const px = toX(idx);
        const py = toY(val);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    });

    ctx.fillStyle = '#64748b';
    ctx.font = '10px sans-serif';
    [0, 12, 24, 36].forEach((m) => {
      const px = toX(m);
      ctx.fillText(m === 0 ? '购房时' : `${m}月`, px - 10, height - 6);
    });
  },
});

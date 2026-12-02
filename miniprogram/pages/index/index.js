const {
  APP_NAME,
  DEFAULT_INPUT,
  LOAN_TYPES,
  REPAY_METHODS,
  EXTRA_PRESETS,
  estimateExtraCost,
  buildViewModel,
  buildBudgetGuide,
  buildCompareSnapshot,
  buildSummaryText,
  buildAiSkillPrompt,
  encodeShareQuery,
  decodeShareQuery,
} = require('../../utils/ledger-core.js');

const DRAFT_STORAGE_KEY = 'ffp_home_ledger_draft_v8';
const COMPARE_STORAGE_KEY = 'ffp_home_compare_v8';

const PRICE_PRESETS = [150, 250, 300, 500];
const RESERVE_PRESETS = [10, 20, 30];
const BUDGET_RESERVE_PRESETS = [10, 20, 30, 50];

const DOWN_RATIOS = [
  { value: 0.15, pct: 15, label: '15%' },
  { value: 0.2, pct: 20, label: '20%' },
  { value: 0.3, pct: 30, label: '30%' },
  { value: 0.4, pct: 40, label: '40%' },
];

const NUMERIC_FIELDS = new Set([
  'years',
  'careerMonth',
  'eduTier',
  'eduKids',
  'eduMonth',
  'oneOffAmt',
  'oneOffMonth',
  'rateHike',
  'rateMonth',
]);

function round2(n) {
  return Math.round(n * 100) / 100;
}

function normalizeForm(input) {
  return { ...DEFAULT_INPUT, ...input };
}

Page({
  data: {
    mode: 'stress', // 'stress' | 'budget'
    loanPlanOpen: false,
    splitOpen: false,
    showHelpIncome: false,
    showHelpExpenses: false,
    form: normalizeForm(DEFAULT_INPUT),
    loanTypes: LOAN_TYPES,
    repayMethods: REPAY_METHODS,
    extraPresets: EXTRA_PRESETS,
    pricePresets: PRICE_PRESETS,
    reservePresets: RESERVE_PRESETS,
    budgetReservePresets: BUDGET_RESERVE_PRESETS,
    downRatios: DOWN_RATIOS,
    vm: buildViewModel(DEFAULT_INPUT),
    budget: buildBudgetGuide(DEFAULT_INPUT),
    savedHouses: [],
    totalIncome: DEFAULT_INPUT.income,
    totalExpenses: DEFAULT_INPUT.expenses,
    loanWan: DEFAULT_INPUT.price - DEFAULT_INPUT.down,
    isSharedView: false,
  },

  onLoad(options) {
    let savedHouses = [];
    try {
      const storedCompare = wx.getStorageSync(COMPARE_STORAGE_KEY);
      if (Array.isArray(storedCompare)) savedHouses = storedCompare.slice(0, 3);
    } catch (e) {
      // Ignore storage read errors.
    }
    this.setData({ savedHouses });

    const shared = decodeShareQuery(options);
    if (shared) {
      this.applyForm(shared, { persist: false, isSharedView: true });
      return;
    }
    try {
      const saved = wx.getStorageSync(DRAFT_STORAGE_KEY) || wx.getStorageSync('ffp_home_ledger_draft_v7');
      if (saved && typeof saved === 'object') {
        this.applyForm({ ...DEFAULT_INPUT, ...saved }, { persist: false, isSharedView: false });
        return;
      }
    } catch (e) {
      // Ignore storage read errors.
    }
    this.recompute(this.data.form, false);
  },

  onReady() {
    this.initCanvasAndDraw();
  },

  applyForm(inputObj, { persist = true, isSharedView = false } = {}) {
    this.setData({ isSharedView });
    this.recompute(normalizeForm(inputObj), persist);
  },

  recompute(rawForm, persist = true) {
    const vm = buildViewModel(rawForm);
    const budget = buildBudgetGuide(rawForm);
    const form = vm.ok ? { ...rawForm, down: vm.input.down } : rawForm;
    const priceNum = Number(form.price) || 0;
    const downNum = Number(form.down) || 0;
    const totalIncome = round2((Number(form.primaryInc) || 0) + (Number(form.spouseInc) || 0));
    const totalExpenses = round2((Number(form.mandatory) || 0) + (Number(form.flex) || 0));

    this.setData(
      {
        form,
        vm,
        budget,
        totalIncome,
        totalExpenses,
        loanWan: Math.max(0, Math.round((priceNum - downNum) * 10) / 10),
      },
      () => {
        if (this.data.mode === 'stress' && vm.ok) {
          this.drawChart(vm.chart);
        }
      }
    );

    if (persist && !this.data.isSharedView) {
      try {
        wx.setStorageSync(DRAFT_STORAGE_KEY, form);
      } catch (e) {
        // Ignore storage quota errors.
      }
    }
  },

  onSwitchMode(e) {
    const nextMode = e.currentTarget.dataset.mode === 'budget' ? 'budget' : 'stress';
    if (nextMode === this.data.mode) return;
    if (nextMode === 'stress') {
      this._chartCanvas = null;
    }
    this.setData({ mode: nextMode }, () => {
      if (nextMode === 'stress') {
        this.initCanvasAndDraw();
      }
    });
  },

  onToggleLoanPlan() {
    this.setData({ loanPlanOpen: !this.data.loanPlanOpen });
  },

  onToggleSplit() {
    this.setData({ splitOpen: !this.data.splitOpen });
  },

  onToggleHelp(e) {
    const which = e.currentTarget.dataset.help;
    if (which === 'income') {
      this.setData({ showHelpIncome: !this.data.showHelpIncome });
    } else if (which === 'expenses') {
      this.setData({ showHelpExpenses: !this.data.showHelpExpenses });
    }
  },

  updatePriceObject(cur, newPrice) {
    const oldPrice = Number(cur.price) || 300;
    const oldDown = Number(cur.down) || 100;
    const p = Math.max(10, Math.min(5000, Math.round(newPrice)));
    const next = { ...cur, price: p };
    if (!next.lockReserveToDown) {
      const ratio = oldPrice > 0 ? oldDown / oldPrice : 0.33;
      next.down = Math.min(p, Math.max(0, Math.round((p * ratio) / 5) * 5));
    }
    if (next.autoExtra) {
      next.extra = estimateExtraCost(p, next.extraPreset);
    }
    return next;
  },

  onStepTap(e) {
    const field = e.currentTarget.dataset.field;
    const delta = Number(e.currentTarget.dataset.delta) || 0;
    const cur = this.data.form;
    let next = { ...cur };
    if (field === 'price') {
      next = this.updatePriceObject(cur, (Number(cur.price) || 0) + delta);
    } else if (field === 'down') {
      next.lockReserveToDown = false;
      next.down = Math.min(Number(cur.price) || 0, Math.max(0, (Number(cur.down) || 0) + delta));
    } else if (field === 'reserve') {
      next.reserve = Math.max(0, (Number(cur.reserve) || 0) + delta);
    }
    this.recompute(next, true);
  },

  onPricePresetTap(e) {
    const val = Number(e.currentTarget.dataset.price);
    this.recompute(this.updatePriceObject(this.data.form, val), true);
  },

  onReservePresetTap(e) {
    const val = Number(e.currentTarget.dataset.reserve);
    this.recompute({ ...this.data.form, reserve: val }, true);
  },

  onExtraPresetTap(e) {
    const preset = e.currentTarget.dataset.preset;
    const next = {
      ...this.data.form,
      autoExtra: true,
      extraPreset: preset,
      extra: estimateExtraCost(this.data.form.price, preset),
    };
    this.recompute(next, true);
  },

  onTotalIncomeInput(e) {
    const safeTotal = Math.max(0, Number(e.detail.value) || 0);
    const cur = this.data.form;
    const curSum = (Number(cur.primaryInc) || 0) + (Number(cur.spouseInc) || 0);
    const ratio = curSum > 0 ? (Number(cur.primaryInc) || 0) / curSum : 0.64;
    const primaryInc = round2(safeTotal * ratio);
    const spouseInc = round2(Math.max(0, safeTotal - primaryInc));
    this.recompute({ ...cur, primaryInc, spouseInc }, true);
  },

  onTotalExpensesInput(e) {
    const safeTotal = Math.max(0, Number(e.detail.value) || 0);
    const cur = this.data.form;
    const curSum = (Number(cur.mandatory) || 0) + (Number(cur.flex) || 0);
    const ratio = curSum > 0 ? (Number(cur.mandatory) || 0) / curSum : 0.7;
    const mandatory = round2(safeTotal * ratio);
    const flex = round2(Math.max(0, safeTotal - mandatory));
    this.recompute({ ...cur, mandatory, flex }, true);
  },

  onApplyBudget() {
    const { budget, form } = this.data;
    if (!budget || !budget.feasible) return;
    const next = {
      ...form,
      price: budget.safeMaxPrice,
      down: budget.maxSafeDown,
      autoExtra: true,
      extra: budget.estExtra,
    };
    this._chartCanvas = null;
    this.setData({ mode: 'stress' }, () => {
      this.recompute(next, true);
      this.initCanvasAndDraw();
      wx.showToast({ title: `已填入 ${budget.safeMaxPrice} 万预算`, icon: 'none' });
    });
  },

  onSaveCompare() {
    const { vm, form, savedHouses } = this.data;
    if (!vm || !vm.ok) return;
    if (savedHouses.length >= 3) {
      wx.showToast({ title: '最多暂存 3 套，请先删除一套', icon: 'none' });
      return;
    }
    const snap = buildCompareSnapshot(form, vm);
    if (!snap) return;
    const nextList = [...savedHouses, snap];
    this.setData({ savedHouses: nextList });
    try {
      wx.setStorageSync(COMPARE_STORAGE_KEY, nextList);
    } catch (e) {
      // Ignore storage error.
    }
    wx.showToast({ title: `已暂存：${snap.label}`, icon: 'none' });
  },

  onLoadCompare(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const item = this.data.savedHouses[idx];
    if (!item) return;
    const restored = decodeShareQuery(item.query);
    if (restored) {
      this.recompute({ ...DEFAULT_INPUT, ...restored }, true);
      wx.showToast({ title: `已切回：${item.label}`, icon: 'none' });
    }
  },

  onDeleteCompare(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const nextList = this.data.savedHouses.filter((_, i) => i !== idx);
    this.setData({ savedHouses: nextList });
    try {
      wx.setStorageSync(COMPARE_STORAGE_KEY, nextList);
    } catch (err) {
      // Ignore storage error.
    }
    wx.showToast({ title: '已移除对比方案', icon: 'none' });
  },

  onClearCompare() {
    this.setData({ savedHouses: [] });
    try {
      wx.removeStorageSync(COMPARE_STORAGE_KEY);
    } catch (err) {
      // Ignore storage error.
    }
    wx.showToast({ title: '已清空对比栏', icon: 'none' });
  },

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    let next = { ...this.data.form, [field]: value };
    if (field === 'down') {
      next.lockReserveToDown = false;
    }
    if (field === 'extra') {
      next.autoExtra = false;
      next.extraPreset = 'custom';
    }
    if (field === 'price') {
      const newPrice = Number(value);
      if (Number.isFinite(newPrice) && newPrice > 0) {
        next = this.updatePriceObject(this.data.form, newPrice);
      }
    }
    this.recompute(next, true);
  },

  onRatioTap(e) {
    const ratio = Number(e.currentTarget.dataset.ratio);
    const price = Number(this.data.form.price) || 300;
    const down = Math.round(price * ratio);
    this.recompute({ ...this.data.form, down, lockReserveToDown: false }, true);
  },

  onSelectOption(e) {
    const { field, value } = e.currentTarget.dataset;
    const parsed = NUMERIC_FIELDS.has(field) ? Number(value) : value;
    this.recompute({ ...this.data.form, [field]: parsed }, true);
  },

  onToggleRisk(e) {
    const key = e.currentTarget.dataset.toggle;
    this.recompute({ ...this.data.form, [key]: !this.data.form[key] }, true);
  },

  onToggleLockReserve() {
    const nextLocked = !this.data.form.lockReserveToDown;
    this.recompute({ ...this.data.form, lockReserveToDown: nextLocked }, true);
    wx.showToast({
      title: nextLocked ? '调整底线将联动首付' : '已关闭联动首付',
      icon: 'none',
    });
  },

  onAlignDown() {
    const { vm, form } = this.data;
    if (!vm || !vm.ok) return;
    if (vm.display.belowMinDown) {
      if (vm.result.safeMaxPrice > 0) {
        const next = this.updatePriceObject(form, vm.result.safeMaxPrice);
        next.down = Math.min(
          next.price,
          Math.max(Math.ceil(next.price * 0.15), Math.round(Number(next.cash) - Number(next.extra) - Number(next.reserve)))
        );
        this.recompute(next, true);
        wx.showToast({ title: `总价已调至 ${next.price} 万`, icon: 'none' });
      }
      return;
    }
    const targetDown = vm.result.safeMaxDown;
    this.recompute({ ...form, down: targetDown }, true);
    wx.showToast({ title: `首付已调至 ${targetDown} 万`, icon: 'none' });
  },

  onScrollToStress() {
    wx.pageScrollTo({
      selector: '#stressModule',
      duration: 300,
    });
  },

  onReset() {
    try {
      wx.removeStorageSync(DRAFT_STORAGE_KEY);
    } catch (e) {
      // Ignore storage errors.
    }
    this.applyForm(DEFAULT_INPUT, { persist: false, isSharedView: false });
    wx.showToast({ title: '已恢复示例数字', icon: 'none' });
  },

  onRestoreDraft() {
    try {
      const saved = wx.getStorageSync(DRAFT_STORAGE_KEY);
      if (saved && typeof saved === 'object') {
        this.applyForm({ ...DEFAULT_INPUT, ...saved }, { persist: false, isSharedView: false });
        return;
      }
    } catch (e) {
      // Ignore storage errors.
    }
    this.applyForm(DEFAULT_INPUT, { persist: false, isSharedView: false });
  },

  onCopySummary() {
    const { vm, form } = this.data;
    if (!vm || !vm.ok) return;
    const text = buildSummaryText(form, vm, { platform: 'miniprogram' });
    wx.setClipboardData({
      data: text,
      success() {
        wx.showToast({ title: '已复制测算摘要', icon: 'success' });
      },
    });
  },

  onCopyAiPrompt() {
    const { vm, form } = this.data;
    if (!vm || !vm.ok) return;
    const text = buildAiSkillPrompt(form, vm, { platform: 'miniprogram' });
    wx.setClipboardData({
      data: text,
      success() {
        wx.showToast({ title: '已复制带数据的AI提示词', icon: 'success' });
      },
    });
  },

  onShareAppMessage() {
    const { vm, form } = this.data;
    const qs = encodeShareQuery(form);
    const title =
      vm && vm.ok
        ? `月供 ${vm.display.monthlyText} 元 · 买后剩 ${vm.display.remainingText} · ${vm.display.riskText}`
        : `${APP_NAME} · 算清月供与家庭现金流`;
    return {
      title,
      path: `/pages/index/index?${qs}`,
    };
  },

  onShareTimeline() {
    const { vm, form } = this.data;
    return {
      title:
        vm && vm.ok
          ? `${APP_NAME}：月供 ${vm.display.monthlyText} 元 · ${vm.display.riskText}`
          : `${APP_NAME} · 算清月供与家庭现金流`,
      query: encodeShareQuery(form),
    };
  },

  initCanvasAndDraw() {
    if (this.data.mode !== 'stress') return;
    const query = wx.createSelectorQuery().in(this);
    query
      .select('#cashChart')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) return;
        const canvas = res[0].node;
        const width = res[0].width;
        const height = res[0].height;
        const dpr = wx.getWindowInfo
          ? wx.getWindowInfo().pixelRatio
          : wx.getSystemInfoSync().pixelRatio;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);
        this._chartCanvas = { ctx, width, height };
        if (this.data.vm && this.data.vm.ok) {
          this.drawChart(this.data.vm.chart);
        }
      });
  },

  drawChart(chartData) {
    if (!chartData || this.data.mode !== 'stress') return;
    if (!this._chartCanvas) {
      this.initCanvasAndDraw();
      return;
    }
    const { ctx, width, height } = this._chartCanvas;
    const { reserve, reserveWan, minVal: lo, span, paths } = chartData;

    const padLeft = 36;
    const padRight = 12;
    const padTop = 18;
    const padBottom = 22;
    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);

    const x = (i) => padLeft + (i / 36) * plotW;
    const y = (v) => padTop + plotH - ((v - lo) / span) * plotH;

    ctx.clearRect(0, 0, width, height);

    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let j = 0; j < 4; j++) {
      const v = lo + (j * span) / 3;
      const py = y(v);
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.moveTo(padLeft, py);
      ctx.lineTo(width - padRight, py);
      ctx.stroke();

      ctx.fillStyle = '#7a7a7e';
      ctx.fillText((v / 10000).toFixed(0), padLeft - 5, py);
    }

    const ry = y(reserve);
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255,255,255,0.58)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.moveTo(padLeft, ry);
    ctx.lineTo(width - padRight, ry);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#f5f5f7';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`底线 ${reserveWan}万`, width - padRight, Math.max(12, ry - 3));

    paths.forEach((series) => {
      ctx.beginPath();
      ctx.strokeStyle = series.color;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      series.values.forEach((v, idx) => {
        const px = x(idx);
        const py = y(v);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      if (series.breach !== null) {
        const bx = x(series.breach);
        const by = y(series.values[series.breach]);
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255,69,58,0.28)';
        ctx.arc(bx, by, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.fillStyle = '#ff453a';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    });

    ctx.fillStyle = '#7a7a7e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    [0, 12, 24, 36].forEach((n) => {
      ctx.fillText(n === 0 ? '买后' : `${n}月`, x(n), height - 3);
    });
  },
});

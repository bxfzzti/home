const {
  APP_NAME,
  DEFAULT_INPUT,
  LOAN_TYPES,
  REPAY_METHODS,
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

function toRenderVm(vm) {
  if (!vm) return null;
  return {
    ok: vm.ok,
    error: vm.error,
    display: vm.display,
    result: vm.result ? { hasCollision: vm.result.hasCollision } : null,
  };
}

Page({
  data: {
    mode: 'budget', // 'budget' (default Tab 1) | 'stress' (Tab 2)
    loanPlanOpen: false,
    splitOpen: false,
    showHelpIncome: false,
    showHelpExpenses: false,
    form: normalizeForm(DEFAULT_INPUT),
    loanTypes: LOAN_TYPES,
    repayMethods: REPAY_METHODS,
    pricePresets: PRICE_PRESETS,
    reservePresets: RESERVE_PRESETS,
    budgetReservePresets: BUDGET_RESERVE_PRESETS,
    downRatios: DOWN_RATIOS,
    vm: null,
    budget: buildBudgetGuide(DEFAULT_INPUT),
    savedHouses: [],
    totalIncome: DEFAULT_INPUT.income,
    totalExpenses: DEFAULT_INPUT.expenses,
    loanWan: DEFAULT_INPUT.price - DEFAULT_INPUT.down,
    isSharedView: false,
  },

  onLoad(options) {
    this._lastVm = null;
    this._stressDirty = true;
    this._budgetDirty = false;
    this._persistTimer = null;
    this._pendingPersistForm = null;

    let savedHouses = [];
    try {
      const storedCompare = wx.getStorageSync(COMPARE_STORAGE_KEY);
      if (Array.isArray(storedCompare)) savedHouses = storedCompare.slice(0, 3);
    } catch (e) {
      // Ignore storage read errors.
    }

    const shared = decodeShareQuery(options);
    let initialMode = 'budget';
    let initialForm = normalizeForm(DEFAULT_INPUT);
    let isSharedView = false;

    if (shared) {
      initialMode = 'stress';
      initialForm = normalizeForm(shared);
      isSharedView = true;
    } else {
      try {
        const saved = wx.getStorageSync(DRAFT_STORAGE_KEY) || wx.getStorageSync('ffp_home_ledger_draft_v7');
        if (saved && typeof saved === 'object') {
          initialForm = normalizeForm({ ...DEFAULT_INPUT, ...saved });
        }
      } catch (e) {
        // Ignore storage read errors.
      }
    }

    const patch = {
      savedHouses,
      mode: initialMode,
      isSharedView,
    };
    this._applyRecompute(initialForm, {
      mode: initialMode,
      persist: false,
      extraPatch: patch,
      drawAfter: initialMode === 'stress',
    });
  },

  onReady() {
    if (this.data.mode === 'stress') {
      this.initCanvasAndDraw();
    }
  },

  onHide() {
    this.flushPersist();
  },

  onUnload() {
    this.flushPersist();
  },

  schedulePersist(form) {
    this._pendingPersistForm = form;
    if (this._persistTimer) clearTimeout(this._persistTimer);
    this._persistTimer = setTimeout(() => {
      this._persistTimer = null;
      const toSave = this._pendingPersistForm;
      this._pendingPersistForm = null;
      if (!toSave) return;
      wx.setStorage({
        key: DRAFT_STORAGE_KEY,
        data: toSave,
        fail() {},
      });
    }, 300);
  },

  flushPersist() {
    if (this._persistTimer) {
      clearTimeout(this._persistTimer);
      this._persistTimer = null;
    }
    if (this._pendingPersistForm) {
      const toSave = this._pendingPersistForm;
      this._pendingPersistForm = null;
      try {
        wx.setStorageSync(DRAFT_STORAGE_KEY, toSave);
      } catch (e) {
        // Ignore storage quota errors.
      }
    }
  },

  ensureFullVm() {
    if (!this._lastVm || this._stressDirty) {
      this._lastVm = buildViewModel(this.data.form);
      this._stressDirty = false;
    }
    return this._lastVm;
  },

  applyForm(inputObj, { persist = true, isSharedView = false } = {}) {
    this._applyRecompute(normalizeForm(inputObj), {
      mode: this.data.mode,
      persist,
      extraPatch: { isSharedView },
      drawAfter: this.data.mode === 'stress',
    });
  },

  recompute(rawForm, persist = true) {
    this._applyRecompute(rawForm, {
      mode: this.data.mode,
      persist,
      drawAfter: this.data.mode === 'stress',
    });
  },

  _applyRecompute(rawForm, { mode, persist = true, extraPatch = null, drawAfter = false, reinitCanvas = false } = {}) {
    const activeMode = mode || this.data.mode;
    let form = rawForm;
    const patch = extraPatch ? { ...extraPatch } : {};

    if (activeMode === 'budget') {
      const budget = buildBudgetGuide(rawForm);
      this._stressDirty = true;
      this._budgetDirty = false;
      patch.budget = budget;
    } else {
      const vm = buildViewModel(rawForm);
      this._lastVm = vm;
      this._stressDirty = false;
      this._budgetDirty = true;
      if (vm.ok) {
        form = { ...rawForm, down: vm.input.down };
      }
      patch.vm = toRenderVm(vm);
    }

    const priceNum = Number(form.price) || 0;
    const downNum = Number(form.down) || 0;
    patch.form = form;
    patch.totalIncome = round2((Number(form.primaryInc) || 0) + (Number(form.spouseInc) || 0));
    patch.totalExpenses = round2((Number(form.mandatory) || 0) + (Number(form.flex) || 0));
    patch.loanWan = Math.max(0, Math.round((priceNum - downNum) * 10) / 10);

    this.setData(patch, () => {
      if (reinitCanvas) {
        this.initCanvasAndDraw();
      } else if (drawAfter && this._lastVm && this._lastVm.ok) {
        this.drawChart(this._lastVm.chart);
      }
    });

    const isShared = extraPatch && extraPatch.isSharedView !== undefined
      ? extraPatch.isSharedView
      : this.data.isSharedView;
    if (persist && !isShared) {
      this.schedulePersist(form);
    }
  },

  onSwitchMode(e) {
    const nextMode = e.currentTarget.dataset.mode === 'budget' ? 'budget' : 'stress';
    if (nextMode === this.data.mode) return;
    if (nextMode === 'stress') {
      this._chartCanvas = null;
      if (this._stressDirty || !this._lastVm) {
        this._applyRecompute(this.data.form, {
          mode: 'stress',
          persist: false,
          extraPatch: { mode: 'stress' },
          reinitCanvas: true,
        });
        return;
      }
      this.setData({ mode: 'stress' }, () => {
        this.initCanvasAndDraw();
      });
      return;
    }
    const patch = { mode: 'budget' };
    if (this._budgetDirty) {
      patch.budget = buildBudgetGuide(this.data.form);
      this._budgetDirty = false;
    }
    this.setData(patch);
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
    };
    this._chartCanvas = null;
    this._applyRecompute(next, {
      mode: 'stress',
      persist: true,
      extraPatch: { mode: 'stress' },
      reinitCanvas: true,
    });
    wx.showToast({ title: `已填入 ${budget.safeMaxPrice} 万预算`, icon: 'none' });
  },

  onSaveCompare() {
    const { form, savedHouses } = this.data;
    const vm = this.ensureFullVm();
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
    const { form } = this.data;
    const vm = this.ensureFullVm();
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
    if (this._persistTimer) {
      clearTimeout(this._persistTimer);
      this._persistTimer = null;
    }
    this._pendingPersistForm = null;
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
    const { form } = this.data;
    const vm = this.ensureFullVm();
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
    const { form } = this.data;
    const vm = this.ensureFullVm();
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
    const { form } = this.data;
    const vm = this.ensureFullVm();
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
    const { form } = this.data;
    const vm = this.ensureFullVm();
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
        const vm = this.ensureFullVm();
        if (vm && vm.ok) {
          this.drawChart(vm.chart);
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
    ctx.strokeStyle = 'rgba(0,0,0,0.07)';
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.fillStyle = '#86868b';
    for (let j = 0; j < 4; j++) {
      const v = lo + (j * span) / 3;
      const py = y(v);
      ctx.moveTo(padLeft, py);
      ctx.lineTo(width - padRight, py);
      ctx.fillText((v / 10000).toFixed(0), padLeft - 5, py);
    }
    ctx.stroke();

    const ry = y(reserve);
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(29,29,31,0.52)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.moveTo(padLeft, ry);
    ctx.lineTo(width - padRight, ry);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#1d1d1f';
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
        ctx.fillStyle = 'rgba(255,59,48,0.22)';
        ctx.arc(bx, by, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.fillStyle = '#ff3b30';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    });

    ctx.fillStyle = '#86868b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    [0, 12, 24, 36].forEach((n) => {
      ctx.fillText(n === 0 ? '买后' : `${n}月`, x(n), height - 3);
    });
  },
});

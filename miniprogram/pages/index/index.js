const {
  APP_NAME,
  DEFAULT_INPUT,
  LOAN_TYPES,
  REPAY_METHODS,
  estimateExtraCost,
  buildViewModel,
  buildSummaryText,
  buildAiSkillPrompt,
  encodeShareQuery,
  decodeShareQuery,
} = require('../../utils/ledger-core.js');

const DRAFT_STORAGE_KEY = 'ffp_home_ledger_draft_v7';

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

function normalizeForm(input) {
  return { ...DEFAULT_INPUT, ...input };
}

Page({
  data: {
    form: normalizeForm(DEFAULT_INPUT),
    loanTypes: LOAN_TYPES,
    repayMethods: REPAY_METHODS,
    downRatios: DOWN_RATIOS,
    vm: buildViewModel(DEFAULT_INPUT),
    sliderPrice: DEFAULT_INPUT.price,
    sliderDown: DEFAULT_INPUT.down,
    sliderDownMax: DEFAULT_INPUT.price,
    sliderReserve: DEFAULT_INPUT.reserve,
    loanWan: DEFAULT_INPUT.price - DEFAULT_INPUT.down,
    isSharedView: false,
  },

  onLoad(options) {
    const shared = decodeShareQuery(options);
    if (shared) {
      this.applyForm(shared, { persist: false, isSharedView: true });
      return;
    }
    try {
      const saved = wx.getStorageSync(DRAFT_STORAGE_KEY);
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
    const form = vm.ok ? { ...rawForm, down: vm.input.down } : rawForm;
    const priceNum = Number(form.price) || 0;
    const downNum = Number(form.down) || 0;
    const reserveNum = Number(form.reserve) || 0;

    this.setData(
      {
        form,
        vm,
        sliderPrice: Math.min(800, Math.max(80, priceNum)),
        sliderDownMax: Math.max(10, priceNum),
        sliderDown: Math.min(Math.max(10, priceNum), Math.max(0, downNum)),
        sliderReserve: Math.min(120, Math.max(0, reserveNum)),
        loanWan: Math.max(0, Math.round((priceNum - downNum) * 10) / 10),
      },
      () => {
        if (vm.ok) {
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

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    const next = { ...this.data.form, [field]: value };
    if (field === 'down') {
      next.lockReserveToDown = false;
    }
    if (field === 'extra') {
      next.autoExtra = false;
    }
    if (field === 'price') {
      const oldPrice = Number(this.data.form.price) || 300;
      const oldDown = Number(this.data.form.down) || 100;
      const newPrice = Number(value);
      if (Number.isFinite(newPrice) && newPrice > 0) {
        if (!next.lockReserveToDown) {
          const ratio = oldPrice > 0 ? oldDown / oldPrice : 0.33;
          next.down = Math.round(newPrice * ratio);
        }
        if (next.autoExtra) {
          next.extra = estimateExtraCost(newPrice);
        }
      }
    }
    this.recompute(next, true);
  },

  onPriceSlide(e) {
    const nextPrice = Number(e.detail.value);
    const cur = this.data.form;
    const next = { ...cur, price: nextPrice };
    if (!cur.lockReserveToDown) {
      const oldPrice = Number(cur.price) || 300;
      const oldDown = Number(cur.down) || 100;
      const ratio = oldPrice > 0 ? oldDown / oldPrice : 0.33;
      next.down = Math.round((nextPrice * ratio) / 5) * 5;
    }
    if (cur.autoExtra) {
      next.extra = estimateExtraCost(nextPrice);
    }
    this.recompute(next, true);
  },

  onToggleAutoExtra() {
    const nextAuto = !this.data.form.autoExtra;
    const next = { ...this.data.form, autoExtra: nextAuto };
    if (nextAuto) {
      next.extra = estimateExtraCost(Number(next.price) || 300);
    }
    this.recompute(next, true);
    wx.showToast({ title: nextAuto ? '税费装修已随总价估算' : '已切换为手动填写', icon: 'none' });
  },

  onDownSlide(e) {
    const nextDown = Number(e.detail.value);
    this.recompute({ ...this.data.form, down: nextDown, lockReserveToDown: false }, true);
  },

  onReserveSlide(e) {
    const nextReserve = Number(e.detail.value);
    this.recompute({ ...this.data.form, reserve: nextReserve }, true);
  },

  onRatioTap(e) {
    const ratio = Number(e.currentTarget.dataset.ratio);
    const price = Number(this.data.form.price) || 300;
    const down = Math.round((price * ratio) / 5) * 5;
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
      title: nextLocked ? '拖动底线将联动首付' : '已关闭联动首付',
      icon: 'none',
    });
  },

  onAlignDown() {
    const { vm } = this.data;
    if (!vm || !vm.ok) return;
    const targetDown = vm.result.safeMaxDown;
    this.recompute({ ...this.data.form, down: targetDown }, true);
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
    if (!chartData) return;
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

const {
  APP_NAME,
  DEFAULT_INPUT,
  LOAN_TYPES,
  REPAY_METHODS,
  PERSONA_DECK,
  BLACK_SWAN_CARDS,
  BUFF_CARDS,
  OFF_BALANCE_RISK_ITEMS,
  buildViewModel,
  buildBudgetGuide,
  buildCompareSnapshot,
  buildSummaryText,
  buildAiSkillPrompt,
  encodeShareQuery,
  decodeShareQuery,
  applyBlackSwanCard,
  applyBuffCard,
  clearAllBlackSwans,
  drawBlindBox,
  computeConfidenceScore,
  buildShareTitle,
  estimateFundOffsetPresets,
  formatYuan,
} = require('../../utils/ledger-core.js');

const CUSTOM_PERSONAS_KEY = 'ffp_custom_personas_v1';
const COMPARE_STORAGE_KEY = 'ffp_home_compare_v9';

const PRICE_PRESETS = [100, 180, 250, 350, 500];
const CASH_PRESETS = [50, 100, 150, 250];
const EXTRA_PRESETS = [0, 15, 25, 40];
const INCOME_PRESETS = [1.5, 2.5, 3.5, 5];
const EXPENSE_PRESETS = [0.5, 1, 1.5, 2];
const RESERVE_PRESETS = [10, 20, 30, 50];
const EMOJI_CHOICES = ['🏠', '🏙️', '🚀', '🧸', '🏖️', '💎'];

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

const SANITIZE_NUM_FIELDS = [
  'price',
  'down',
  'cash',
  'extra',
  'reserve',
  'years',
  'bankRate',
  'fundRate',
  'fund',
  'primaryInc',
  'spouseInc',
  'fundOffset',
  'mandatory',
  'flex',
];

const ARENA_DIFF_KEYS = [
  'price',
  'down',
  'cash',
  'extra',
  'reserve',
  'fundOffset',
  'lockReserveToDown',
  'careerOn',
  'careerMode',
  'careerMonth',
  'eduOn',
  'eduTier',
  'eduKids',
  'eduMonth',
  'oneOffOn',
  'oneOffAmt',
  'oneOffMonth',
  'rateOn',
  'rateHike',
  'rateMonth',
  'type',
  'method',
  'years',
  'bankRate',
  'fundRate',
  'fund',
  'primaryInc',
  'spouseInc',
  'mandatory',
  'flex',
  'riskOtherDebts',
  'riskVolatileCash',
  'riskSwapOldHome',
  'riskRolloverDebt',
];

const TONE_PALETTE = {
  mint: { bg: '#00E599', ink: '#141414', badgeBg: '#141414', badgeInk: '#00E599' },
  lime: { bg: '#C8FF3E', ink: '#141414', badgeBg: '#141414', badgeInk: '#C8FF3E' },
  yellow: { bg: '#FFD43B', ink: '#141414', badgeBg: '#141414', badgeInk: '#FFD43B' },
  orange: { bg: '#FF9F2E', ink: '#141414', badgeBg: '#141414', badgeInk: '#FFD43B' },
  coral: { bg: '#FF5C77', ink: '#FFFFFF', badgeBg: '#141414', badgeInk: '#FF9EBB' },
  red: { bg: '#FF3B5C', ink: '#FFFFFF', badgeBg: '#141414', badgeInk: '#FFD43B' },
};

function round2(n) {
  return Math.round(n * 100) / 100;
}

function normalizeForm(input) {
  return { ...DEFAULT_INPUT, ...input };
}

function strVal(v) {
  if (v === '' || v === null || v === undefined) return '';
  return String(v);
}

function isTransientEmpty(v) {
  if (v === '' || v === null || v === undefined) return true;
  const s = String(v).trim();
  return s === '' || s === '.' || s === '-';
}

function activeNumOrNeg(v) {
  if (isTransientEmpty(v)) return -1;
  const n = Number(v);
  return Number.isFinite(n) ? n : -1;
}

function sanitizeForm(form) {
  const out = { ...form };
  for (let i = 0; i < SANITIZE_NUM_FIELDS.length; i++) {
    const k = SANITIZE_NUM_FIELDS[i];
    const raw = out[k];
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed === '' || trimmed === '.' || trimmed === '-') {
        out[k] = '';
      } else {
        const n = Number(trimmed);
        if (Number.isFinite(n)) {
          out[k] = n;
        }
      }
    }
  }
  if (out.currentRent !== undefined && out.currentRent !== null) {
    const r = String(out.currentRent).trim();
    out.currentRent = r === '' || r === '.' ? '' : Number.isFinite(Number(r)) ? String(Number(r)) : r;
  }
  if (out.annualBonus !== undefined && out.annualBonus !== null) {
    const b = String(out.annualBonus).trim();
    out.annualBonus = b === '' || b === '.' ? '' : Number.isFinite(Number(b)) ? String(Number(b)) : b;
  }
  return out;
}

function formsDifferForArena(base, cur) {
  if (!base || !cur) return false;
  for (let i = 0; i < ARENA_DIFF_KEYS.length; i++) {
    const k = ARENA_DIFF_KEYS[i];
    if (base[k] !== cur[k]) return true;
  }
  return false;
}

function isIncomeBlank(form) {
  return (
    isTransientEmpty(form.primaryInc) &&
    (isTransientEmpty(form.spouseInc) || Number(form.spouseInc) === 0)
  );
}

function isExpenseBlank(form) {
  return (
    isTransientEmpty(form.mandatory) &&
    (isTransientEmpty(form.flex) || Number(form.flex) === 0)
  );
}

function buildInputVals(form, personaName, prevInputVals, skipKey) {
  const incBlank = isIncomeBlank(form);
  const expBlank = isExpenseBlank(form);
  const totalInc = incBlank
    ? ''
    : strVal(round2((Number(form.primaryInc) || 0) + (Number(form.spouseInc) || 0)));
  const totalExp = expBlank
    ? ''
    : strVal(round2((Number(form.mandatory) || 0) + (Number(form.flex) || 0)));
  const next = {
    personaName: strVal(personaName),
    price: strVal(form.price),
    down: strVal(form.down),
    cash: strVal(form.cash),
    extra: strVal(form.extra),
    totalIncome: totalInc,
    fundOffsetYuan: String(Math.round((Number(form.fundOffset) || 0) * 10000)),
    totalExpenses: totalExp,
    reserve: strVal(form.reserve),
    years: strVal(form.years),
    bankRate: strVal(form.bankRate),
    fundRate: strVal(form.fundRate),
    fund: strVal(form.fund),
    primaryInc: strVal(form.primaryInc),
    spouseInc: strVal(form.spouseInc),
    mandatory: strVal(form.mandatory),
    flex: strVal(form.flex),
    currentRent: strVal(form.currentRent),
    annualBonus: strVal(form.annualBonus),
  };
  if (skipKey && prevInputVals && prevInputVals[skipKey] !== undefined) {
    next[skipKey] = prevInputVals[skipKey];
  }
  return next;
}

function toRenderVm(vm) {
  if (!vm) return null;
  return {
    ok: vm.ok,
    error: vm.error,
    display: vm.display,
    result: vm.result
      ? {
          hasCollision: vm.result.hasCollision,
          safeMaxPrice: vm.result.safeMaxPrice,
        }
      : null,
  };
}

function decorateBlackSwans(activeDebuffs) {
  const activeSet = {};
  for (let i = 0; i < activeDebuffs.length; i++) {
    activeSet[activeDebuffs[i]] = true;
  }
  return BLACK_SWAN_CARDS.map((card) => ({
    id: card.id,
    emoji: card.emoji,
    title: card.title,
    tag: card.tag,
    desc: card.desc,
    active: Boolean(activeSet[card.id]),
  }));
}

function decorateOffBalanceRisks(form) {
  return OFF_BALANCE_RISK_ITEMS.map((item) => ({
    key: item.key,
    emoji: item.emoji,
    title: item.title,
    desc: item.desc,
    checked: Boolean(form && form[item.key]),
  }));
}

function decorateBuffs(activeBuffs, form) {
  const activeSet = {};
  for (let i = 0; i < activeBuffs.length; i++) {
    activeSet[activeBuffs[i]] = true;
  }
  const curFund = form ? Number(form.fundOffset) || 0 : 0;
  const presets = form ? estimateFundOffsetPresets(form) : [];
  const stdVal = presets[2] ? presets[2].val : 0;
  const maxVal = presets[3] ? presets[3].val : 0;

  return BUFF_CARDS.map((card) => {
    if (card.id === 'fund_shield') {
      const totalLoan = form ? Math.max(0, (Number(form.price) || 0) - (Number(form.down) || 0)) : 1;
      let tag = '按月薪抵月供';
      let pill = '+开启';
      let active = false;
      if (totalLoan <= 0) {
        tag = '全款无房贷';
        pill = '无需开';
      } else if (maxVal <= 0) {
        tag = '需先填月薪';
        pill = '+开启';
      } else if (curFund < stdVal - 0.0005) {
        tag = `月冲 ${formatYuan(stdVal * 10000)}元`;
        pill = '+开启';
      } else if (curFund < maxVal - 0.0005) {
        tag = `${formatYuan(curFund * 10000)}→${formatYuan(maxVal * 10000)}元`;
        pill = '升高缴';
      } else {
        tag = `月冲 ${formatYuan(curFund * 10000)}元`;
        pill = '已拉满';
        active = true;
      }
      return {
        id: card.id,
        emoji: card.emoji,
        title: card.title,
        tag,
        desc: card.desc,
        pill,
        active,
      };
    }
    const isOn = Boolean(activeSet[card.id]);
    return {
      id: card.id,
      emoji: card.emoji,
      title: card.title,
      tag: card.tag,
      desc: card.desc,
      pill: isOn ? '已生效' : '+回血',
      active: isOn,
    };
  });
}

function buildCustomRecord(id, name, emoji, form) {
  const cleanForm = normalizeForm(sanitizeForm(form));
  const vm = buildViewModel(cleanForm);
  const conf = computeConfidenceScore(cleanForm, vm);
  const inc = round2((Number(cleanForm.primaryInc) || 0) + (Number(cleanForm.spouseInc) || 0));
  return {
    id: id || `custom_${Date.now()}`,
    name: String(name || '我的买房人设').trim() || '我的买房人设',
    emoji: emoji || '🏠',
    sub: `${cleanForm.price}万 · 月薪${inc}万 · 现金${cleanForm.cash}万`,
    score: conf && conf.ok ? conf.score : 0,
    mbtiCode: conf && conf.ok ? conf.mbtiCode : '',
    mbtiTitle: conf && conf.ok ? conf.mbtiTitle : '',
    tierTitle: conf && conf.ok ? conf.tier.title : '',
    tierTone: conf && conf.ok ? conf.tier.tone : 'yellow',
    monthlyText: vm && vm.ok ? vm.display.monthlyText : '--',
    runwayText: vm && vm.ok ? vm.display.runwayText : '--',
    form: cleanForm,
    updatedAt: Date.now(),
  };
}

let _customIdSeq = 0;
function makeCustomId() {
  _customIdSeq += 1;
  return `custom_${Date.now()}_${_customIdSeq}`;
}

function nextCustomPersonaName(existingList) {
  const used = {};
  for (let i = 0; i < existingList.length; i++) {
    if (existingList[i] && existingList[i].name) {
      used[existingList[i].name] = true;
    }
  }
  let idx = 1;
  while (used[`我的人设 ${idx}`]) {
    idx += 1;
  }
  return `我的人设 ${idx}`;
}

function uniquePersonaName(baseName, existingList, excludeId) {
  const used = {};
  for (let i = 0; i < existingList.length; i++) {
    const it = existingList[i];
    if (it && it.name && it.id !== excludeId) {
      used[it.name] = true;
    }
  }
  if (!used[baseName]) return baseName;
  let idx = 2;
  while (used[`${baseName} ${idx}`]) {
    idx += 1;
  }
  return `${baseName} ${idx}`;
}

function vibrateTap(level) {
  try {
    if (wx.vibrateShort) {
      wx.vibrateShort({ type: level || 'light' });
    }
  } catch (e) {
    // Ignore unsupported vibration environments.
  }
}

const INITIAL_FORM = normalizeForm(PERSONA_DECK[0].patch);

Page({
  data: {
    stage: 'lobby', // 'lobby' | 'setup' | 'arena'
    personas: PERSONA_DECK,
    customPersonas: [],
    activePersonaId: '',
    activePersonaName: '一线双职工',
    activePersonaEmoji: '🏙️',
    activePersonaVibe: '确认或微调下方家底，一键测底气',
    isCustomPersona: false,
    editingPersonaName: false,

    budgetHelperOpen: false,
    advancedOpen: false,
    aiDrawerOpen: false,

    emojiChoices: EMOJI_CHOICES,
    loanTypes: LOAN_TYPES,
    repayMethods: REPAY_METHODS,
    pricePresets: PRICE_PRESETS,
    cashPresets: CASH_PRESETS,
    extraPresets: EXTRA_PRESETS,
    incomePresets: INCOME_PRESETS,
    expensePresets: EXPENSE_PRESETS,
    reservePresets: RESERVE_PRESETS,
    fundOffsetPresets: estimateFundOffsetPresets(INITIAL_FORM),
    fundOffsetPresetKey: 'std',
    downRatios: DOWN_RATIOS,

    form: INITIAL_FORM,
    inputVals: buildInputVals(INITIAL_FORM, '一线双职工', null, null),
    hasEmptyField: false,
    isDownBelowMin: false,
    minDownWan: 63,
    activePriceVal: 420,
    activeCashVal: 180,
    activeExtraVal: 28,
    activeReserveVal: 25,
    activeIncomeVal: 3.2,
    activeExpenseVal: 1.35,

    vm: null,
    conf: null,
    budget: buildBudgetGuide(INITIAL_FORM),
    blackSwanCards: decorateBlackSwans([]),
    buffCards: decorateBuffs([], INITIAL_FORM),
    offBalanceRiskCards: decorateOffBalanceRisks(INITIAL_FORM),
    arenaModified: false,

    displayScore: 0,
    deltaText: '',
    deltaTone: '',
    eventBanner: '',
    heroShake: false,
    posterBusy: false,

    totalIncome: 3.2,
    totalExpenses: 1.35,
    isDualEarner: true,
    downPct: 30,
    loanWan: 295,

    savedHouses: [],
    isSharedView: false,
  },

  onLoad(options) {
    this._lastVm = null;
    this._lastConf = null;
    this._scoreTimer = null;
    this._deltaTimer = null;
    this._shakeTimer = null;
    this._canvasRetryTimer = null;
    this._posterTimer = null;
    this._canvasInitToken = 0;
    this._chartCanvas = null;
    this._liveInputs = {};
    this._inputDirty = {};
    this._syncSeq = 0;
    this._earnerDual = true;
    this._incomePrimaryRatio = 0.6;
    this._expenseMandatoryRatio = 0.7;
    this._priceBaseRatio = 0.3;
    this._lastValidPrice = 420;
    this._arenaBaseline = null;
    this._arenaBaselineFundKey = 'std';

    let customPersonas = [];
    try {
      const stored = wx.getStorageSync(CUSTOM_PERSONAS_KEY);
      if (Array.isArray(stored)) {
        customPersonas = stored.slice(0, 6);
      }
    } catch (e) {
      // Ignore storage errors.
    }

    let savedHouses = [];
    try {
      const storedCompare =
        wx.getStorageSync(COMPARE_STORAGE_KEY) || wx.getStorageSync('ffp_home_compare_v8');
      if (Array.isArray(storedCompare)) {
        savedHouses = storedCompare.slice(0, 3).map((item) => {
          if (item && typeof item.score === 'number') return item;
          const restored = item && item.query ? decodeShareQuery(item.query) : null;
          if (!restored) return item;
          return buildCompareSnapshot(restored, null, item.label) || item;
        });
      }
    } catch (e) {
      // Ignore storage errors.
    }

    const shared = decodeShareQuery(options);
    if (shared) {
      const sharedForm = normalizeForm(shared);
      this.syncFormTrackers(sharedForm);
      this._arenaBaseline = { ...sharedForm };
      this._arenaBaselineFundKey = 'custom';
      this._applyRecompute(sharedForm, {
        stage: 'arena',
        animateDelta: false,
        drawAfter: false,
        reinitCanvas: false,
        extraPatch: {
          stage: 'arena',
          customPersonas,
          savedHouses,
          isSharedView: true,
          activePersonaId: 'shared',
          activePersonaName: '好友分享的方案',
          activePersonaEmoji: '🎯',
          activePersonaVibe: '点下方黑天鹅盲盒，帮TA测测抗不抗造',
          isCustomPersona: false,
          fundOffsetPresetKey: 'custom',
        },
      });
      return;
    }

    const defaultForm = normalizeForm(PERSONA_DECK[0].patch);
    this.syncFormTrackers(defaultForm);
    this._applyRecompute(defaultForm, {
      stage: 'lobby',
      animateDelta: false,
      drawAfter: false,
      extraPatch: {
        stage: 'lobby',
        customPersonas,
        savedHouses,
        isSharedView: false,
      },
    });
  },

  onReady() {
    if (this.data.stage === 'arena' && !this._chartCanvas) {
      this.initCanvasAndDraw(0);
    }
  },

  onUnload() {
    this.clearTimers();
  },

  clearTimers() {
    if (this._scoreTimer) {
      clearInterval(this._scoreTimer);
      this._scoreTimer = null;
    }
    if (this._deltaTimer) {
      clearTimeout(this._deltaTimer);
      this._deltaTimer = null;
    }
    if (this._shakeTimer) {
      clearTimeout(this._shakeTimer);
      this._shakeTimer = null;
    }
    if (this._canvasRetryTimer) {
      clearTimeout(this._canvasRetryTimer);
      this._canvasRetryTimer = null;
    }
    if (this._posterTimer) {
      clearTimeout(this._posterTimer);
      this._posterTimer = null;
    }
  },

  syncPriceBaseRatio(form) {
    const p = Number(form.price);
    const d = Number(form.down);
    if (!isTransientEmpty(form.price) && !isTransientEmpty(form.down) && Number.isFinite(p) && p > 0 && Number.isFinite(d) && d >= 0) {
      this._priceBaseRatio = Math.max(0.15, Math.min(1, d / p));
    }
  },

  syncFormTrackers(form) {
    const p = Number(form.price);
    if (!isTransientEmpty(form.price) && Number.isFinite(p) && p > 0) {
      this._lastValidPrice = p;
    }
    this.syncPriceBaseRatio(form);
    const pri = Number(form.primaryInc) || 0;
    const sp = Number(form.spouseInc) || 0;
    this._earnerDual = sp > 0;
    if (pri + sp > 0 && sp > 0) {
      this._incomePrimaryRatio = Math.max(0.1, Math.min(0.9, pri / (pri + sp)));
    } else if (sp <= 0) {
      this._incomePrimaryRatio = 0.6;
    }
    const mand = Number(form.mandatory) || 0;
    const fl = Number(form.flex) || 0;
    if (mand + fl > 0) {
      this._expenseMandatoryRatio = Math.max(0.1, Math.min(0.95, mand / (mand + fl)));
    }
  },

  scrollTop() {
    try {
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    } catch (e) {
      // Ignore scroll error.
    }
  },

  persistCustomPersonas(list) {
    try {
      wx.setStorageSync(CUSTOM_PERSONAS_KEY, list.slice(0, 6));
    } catch (e) {
      // Ignore storage error.
    }
  },

  ensureFullVm() {
    if (!this._lastVm) {
      const clean = sanitizeForm(this.data.form);
      this._lastVm = buildViewModel(clean);
      this._lastConf = computeConfidenceScore(clean, this._lastVm);
    }
    return this._lastVm;
  },

  animateScoreTo(targetScore, fromZero) {
    if (this._scoreTimer) {
      clearInterval(this._scoreTimer);
      this._scoreTimer = null;
    }
    const end = Math.max(0, Math.min(100, Math.round(targetScore)));
    const start = fromZero ? Math.max(0, end - 26) : Number(this.data.displayScore) || 0;
    if (start === end) {
      if (this.data.displayScore !== end) {
        this.setData({ displayScore: end });
      }
      return;
    }
    const steps = 9;
    let step = 0;
    this._scoreTimer = setInterval(() => {
      step += 1;
      const val =
        step >= steps ? end : Math.round(start + ((end - start) * step) / steps);
      this.setData({ displayScore: val });
      if (step >= steps) {
        clearInterval(this._scoreTimer);
        this._scoreTimer = null;
      }
    }, 24);
  },

  triggerHeroShake() {
    if (this._shakeTimer) clearTimeout(this._shakeTimer);
    this.setData({ heroShake: true });
    this._shakeTimer = setTimeout(() => {
      this._shakeTimer = null;
      this.setData({ heroShake: false });
    }, 420);
  },

  showDeltaFeedback(diff, customBanner) {
    if (this._deltaTimer) {
      clearTimeout(this._deltaTimer);
      this._deltaTimer = null;
    }
    const patch = {};
    if (diff !== 0) {
      patch.deltaText = diff > 0 ? `+${diff} 底气` : `${diff} 暴击`;
      patch.deltaTone = diff > 0 ? 'up' : 'down';
    } else if (this.data.deltaText) {
      patch.deltaText = '';
      patch.deltaTone = '';
    }
    if (customBanner !== undefined) {
      patch.eventBanner = customBanner;
    }
    if (Object.keys(patch).length > 0) {
      this.setData(patch);
    }
    if (diff !== 0) {
      this._deltaTimer = setTimeout(() => {
        this._deltaTimer = null;
        this.setData({ deltaText: '', deltaTone: '' });
      }, 1700);
    }
  },

  recompute(rawForm, opts = {}) {
    this._applyRecompute(rawForm, {
      stage: opts.stage || this.data.stage,
      animateDelta: opts.animateDelta !== false,
      fromZero: Boolean(opts.fromZero),
      banner: opts.banner,
      shake: Boolean(opts.shake),
      extraPatch: opts.extraPatch || null,
      skipInputKey: opts.skipInputKey || null,
      drawAfter: (opts.stage || this.data.stage) === 'arena',
      reinitCanvas: Boolean(opts.reinitCanvas),
    });
  },

  _applyRecompute(
    rawForm,
    {
      stage,
      animateDelta = true,
      fromZero = false,
      banner,
      shake = false,
      extraPatch = null,
      skipInputKey = null,
      drawAfter = false,
      reinitCanvas = false,
    } = {}
  ) {
    const prevScore = this._lastConf && this._lastConf.ok ? this._lastConf.score : null;
    const activeStage = stage || this.data.stage;
    const vm = buildViewModel(rawForm);
    const conf = computeConfidenceScore(rawForm, vm);

    this._lastVm = vm;
    this._lastConf = conf;

    let form = rawForm;
    if (vm && vm.ok && vm.input) {
      form = {
        ...rawForm,
        down: rawForm.lockReserveToDown && skipInputKey !== 'down' ? vm.input.down : rawForm.down,
        careerMode: vm.input.careerMode,
      };
    }

    const priceNumRaw = Number(form.price);
    if (!isTransientEmpty(form.price) && Number.isFinite(priceNumRaw) && priceNumRaw > 0) {
      this._lastValidPrice = priceNumRaw;
    }
    const priVal = Number(form.primaryInc) || 0;
    const spVal = Number(form.spouseInc) || 0;
    if (priVal + spVal > 0 && spVal > 0) {
      this._incomePrimaryRatio = Math.max(0.1, Math.min(0.9, priVal / (priVal + spVal)));
    }
    const mandVal = Number(form.mandatory) || 0;
    const flexVal = Number(form.flex) || 0;
    if (mandVal + flexVal > 0) {
      this._expenseMandatoryRatio = Math.max(0.1, Math.min(0.95, mandVal / (mandVal + flexVal)));
    }

    const patch = extraPatch ? { ...extraPatch } : {};
    patch.form = form;
    patch.vm = toRenderVm(vm);
    patch.conf = conf;
    patch.blackSwanCards = decorateBlackSwans(conf.activeDebuffs || []);
    patch.buffCards = decorateBuffs(conf.activeBuffs || [], form);
    patch.offBalanceRiskCards = decorateOffBalanceRisks(form);
    patch.fundOffsetPresets = estimateFundOffsetPresets(form);
    patch.arenaModified =
      activeStage === 'arena' && this._arenaBaseline
        ? formsDifferForArena(this._arenaBaseline, form)
        : false;

    // Track whether any required numeric input is temporarily cleared or mid-decimal (".")
    const requiredKeys = [
      'price',
      'down',
      'cash',
      'extra',
      'reserve',
      'years',
      'primaryInc',
      'spouseInc',
      'mandatory',
      'flex',
    ];
    if (form.type !== 'fund') requiredKeys.push('bankRate');
    if (form.type !== 'bank') requiredKeys.push('fundRate');
    if (form.type === 'mixed') requiredKeys.push('fund');

    let hasEmpty = false;
    for (let i = 0; i < requiredKeys.length; i++) {
      if (isTransientEmpty(form[requiredKeys[i]])) {
        hasEmpty = true;
        break;
      }
    }
    patch.hasEmptyField = hasEmpty;

    if (activeStage === 'setup') {
      patch.budget = buildBudgetGuide(form);
    }

    const priceNum = Number(form.price) || 0;
    const downNum = Number(form.down) || 0;
    const minDownWan = priceNum > 0 ? Math.ceil(priceNum * 0.15) : 0;
    patch.minDownWan = minDownWan;
    patch.isDownBelowMin =
      !isTransientEmpty(form.price) &&
      !isTransientEmpty(form.down) &&
      priceNum > 0 &&
      Number.isFinite(downNum) &&
      downNum >= 0 &&
      downNum < minDownWan;

    const incBlank = isIncomeBlank(form);
    const expBlank = isExpenseBlank(form);
    const incInvalid =
      !incBlank &&
      (!Number.isFinite(Number(form.primaryInc)) || !Number.isFinite(Number(form.spouseInc)));
    const expInvalid =
      !expBlank &&
      (!Number.isFinite(Number(form.mandatory)) || !Number.isFinite(Number(form.flex)));
    patch.totalIncome = incBlank || incInvalid ? '' : round2(priVal + spVal);
    patch.totalExpenses = expBlank || expInvalid ? '' : round2(mandVal + flexVal);
    patch.isDualEarner = this._earnerDual;
    patch.downPct = priceNum > 0 ? Math.round((downNum / priceNum) * 100) : 0;
    patch.loanWan = Math.max(0, Math.round((priceNum - downNum) * 10) / 10);

    patch.activePriceVal = activeNumOrNeg(form.price);
    patch.activeCashVal = activeNumOrNeg(form.cash);
    patch.activeExtraVal = activeNumOrNeg(form.extra);
    patch.activeReserveVal = activeNumOrNeg(form.reserve);
    patch.activeIncomeVal = incBlank || incInvalid ? -1 : patch.totalIncome;
    patch.activeExpenseVal = expBlank || expInvalid ? -1 : patch.totalExpenses;

    // Sync inputVals cleanly while never overwriting the input currently being typed in,
    // and forcing a view-layer refresh if native <input> drifted while skipInputKey was active.
    const pName =
      patch.activePersonaName !== undefined
        ? patch.activePersonaName
        : this.data.activePersonaName;
    const nextInputVals = buildInputVals(form, pName, this.data.inputVals, skipInputKey);
    const inputKeys = Object.keys(nextInputVals);
    const forceSyncEntries = [];
    const syncSeq = (this._syncSeq || 0) + 1;
    this._syncSeq = syncSeq;

    for (let k = 0; k < inputKeys.length; k++) {
      const key = inputKeys[k];
      if (key === skipInputKey) continue;
      const target = nextInputVals[key];
      const dataVal = this.data.inputVals ? this.data.inputVals[key] : undefined;
      const liveVal =
        this._liveInputs && this._liveInputs[key] !== undefined ? this._liveInputs[key] : dataVal;
      if (liveVal !== target && this._inputDirty) {
        this._inputDirty[key] = false;
      }
      if (dataVal !== target) {
        patch[`inputVals.${key}`] = target;
        this._liveInputs[key] = target;
      } else if (liveVal !== target) {
        patch[`inputVals.${key}`] = liveVal;
        forceSyncEntries.push({ key, target });
        this._liveInputs[key] = target;
      }
    }

    if (!animateDelta) {
      patch.displayScore = conf.score;
    } else if (fromZero) {
      patch.displayScore = Math.max(0, Math.round(conf.score) - 26);
    }

    this.setData(patch, () => {
      if (forceSyncEntries.length > 0) {
        const applyForceSync = () => {
          const safePatch = {};
          for (let i = 0; i < forceSyncEntries.length; i++) {
            const entry = forceSyncEntries[i];
            if (this._liveInputs && this._liveInputs[entry.key] === entry.target) {
              safePatch[`inputVals.${entry.key}`] = entry.target;
            }
          }
          if (Object.keys(safePatch).length > 0) {
            this.setData(safePatch);
          }
        };
        if (typeof wx.nextTick === 'function') {
          wx.nextTick(applyForceSync);
        } else {
          applyForceSync();
        }
      }
      if (animateDelta && activeStage === 'arena') {
        this.animateScoreTo(conf.score, fromZero);
        const diff = !fromZero && prevScore !== null ? conf.score - prevScore : 0;
        let finalBanner = banner;
        if (banner && diff !== 0) {
          finalBanner = `${banner}（底气 ${diff > 0 ? '+' + diff : diff}）`;
        }
        if (diff !== 0 || finalBanner !== undefined) {
          this.showDeltaFeedback(diff, finalBanner);
        }
        if ((shake && diff <= 0) || diff <= -10) {
          this.triggerHeroShake();
        }
      }
      if (reinitCanvas) {
        this.initCanvasAndDraw(0);
      } else if (drawAfter && this._lastVm && this._lastVm.ok) {
        this.drawChart(this._lastVm.chart);
      }
    });
  },

  // =================================================================
  // STAGE 1: LOBBY
  // =================================================================

  onPickPreset(e) {
    const id = e.currentTarget.dataset.id;
    const persona = PERSONA_DECK.find((p) => p.id === id);
    if (!persona) return;
    vibrateTap('light');
    this.clearTimers();
    this._inputDirty = {};
    const nextForm = normalizeForm({ ...DEFAULT_INPUT, ...persona.patch });
    this.syncFormTrackers(nextForm);
    this._applyRecompute(nextForm, {
      stage: 'setup',
      animateDelta: false,
      drawAfter: false,
      extraPatch: {
        stage: 'setup',
        activePersonaId: persona.id,
        activePersonaName: persona.name,
        activePersonaEmoji: persona.emoji,
        activePersonaVibe: persona.vibe || persona.sub,
        isCustomPersona: false,
        editingPersonaName: false,
        fundOffsetPresetKey: 'std',
        budgetHelperOpen: false,
        advancedOpen: false,
        eventBanner: '',
        deltaText: '',
        deltaTone: '',
        heroShake: false,
        isSharedView: false,
      },
    });
    this.scrollTop();
  },

  onCreateCustomPersona() {
    vibrateTap('medium');
    this.clearTimers();
    this._inputDirty = {};
    const nextName = nextCustomPersonaName(this.data.customPersonas);
    const starterForm = normalizeForm({
      ...DEFAULT_INPUT,
      price: 250,
      down: 75,
      cash: 120,
      extra: 20,
      primaryInc: 1.5,
      spouseInc: 1.0,
      fundOffset: 0.45,
      mandatory: 0.6,
      flex: 0.3,
      reserve: 20,
      careerOn: false,
      eduOn: false,
      oneOffOn: false,
      rateOn: false,
    });
    this.syncFormTrackers(starterForm);
    this._applyRecompute(starterForm, {
      stage: 'setup',
      animateDelta: false,
      drawAfter: false,
      extraPatch: {
        stage: 'setup',
        activePersonaId: makeCustomId(),
        activePersonaName: nextName,
        activePersonaEmoji: '🏠',
        activePersonaVibe: '填上你自己的真实家底，测完自动可存档',
        isCustomPersona: true,
        editingPersonaName: true,
        fundOffsetPresetKey: 'std',
        budgetHelperOpen: false,
        advancedOpen: false,
        eventBanner: '',
        deltaText: '',
        deltaTone: '',
        heroShake: false,
        isSharedView: false,
      },
    });
    this.scrollTop();
  },

  onOpenCustomPersona(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const goArena = e.currentTarget.dataset.target === 'arena';
    const item = this.data.customPersonas[idx];
    if (!item || !item.form) return;
    vibrateTap(goArena ? 'medium' : 'light');
    this.clearTimers();
    this._inputDirty = {};
    this._chartCanvas = null;
    const nextForm = normalizeForm(item.form);
    this.syncFormTrackers(nextForm);
    if (goArena) {
      this._arenaBaseline = { ...nextForm };
      this._arenaBaselineFundKey = 'custom';
    }
    this._applyRecompute(nextForm, {
      stage: goArena ? 'arena' : 'setup',
      animateDelta: goArena,
      fromZero: goArena,
      drawAfter: goArena,
      reinitCanvas: goArena,
      extraPatch: {
        stage: goArena ? 'arena' : 'setup',
        activePersonaId: item.id,
        activePersonaName: item.name,
        activePersonaEmoji: item.emoji || '🏠',
        activePersonaVibe: '我的专属买房存档，随时改数重测',
        isCustomPersona: true,
        editingPersonaName: false,
        fundOffsetPresetKey: 'custom',
        budgetHelperOpen: false,
        advancedOpen: false,
        eventBanner: '',
        deltaText: '',
        deltaTone: '',
        heroShake: false,
        isSharedView: false,
      },
    });
    this.scrollTop();
  },

  onDeleteCustomPersona(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const item = this.data.customPersonas[idx];
    if (!item) return;
    wx.showModal({
      title: '删除人设存档',
      content: `确定要删除「${item.name}」吗？删除后无法恢复。`,
      confirmText: '删除',
      confirmColor: '#FF3B5C',
      success: (res) => {
        if (!res.confirm) return;
        const nextList = this.data.customPersonas.filter((x) => x && x.id !== item.id);
        this.setData({ customPersonas: nextList });
        this.persistCustomPersonas(nextList);
        wx.showToast({ title: '已删除该人设存档', icon: 'none' });
      },
    });
  },

  // =================================================================
  // STAGE NAVIGATION
  // =================================================================

  onGoLobby() {
    vibrateTap('light');
    this.clearTimers();
    this._inputDirty = {};
    this._chartCanvas = null;
    this.setData({
      stage: 'lobby',
      editingPersonaName: false,
      eventBanner: '',
      deltaText: '',
      deltaTone: '',
      heroShake: false,
      isSharedView: false,
    });
    this.scrollTop();
  },

  onGoSetup() {
    vibrateTap('light');
    this.clearTimers();
    this._inputDirty = {};
    this._chartCanvas = null;
    const cleanForm = sanitizeForm(this.data.form);
    this.syncFormTrackers(cleanForm);
    const budget = buildBudgetGuide(cleanForm);
    const nextVals = buildInputVals(cleanForm, this.data.activePersonaName, null, null);
    this._liveInputs = { ...nextVals };
    this.setData({
      stage: 'setup',
      form: cleanForm,
      budget,
      inputVals: nextVals,
      editingPersonaName: false,
      eventBanner: '',
      deltaText: '',
      deltaTone: '',
      heroShake: false,
    });
    this.scrollTop();
  },

  onStartMeasure() {
    const cleanForm = sanitizeForm(this.data.form);
    const vm = buildViewModel(cleanForm);
    if (!vm || !vm.ok) {
      wx.showToast({ title: vm && vm.error ? vm.error : '请先检查输入数字', icon: 'none' });
      return;
    }
    vibrateTap('medium');
    this.clearTimers();
    this._inputDirty = {};

    const safeName = String(this.data.activePersonaName || '').trim() || '我的买房人设';
    let nextCustoms = this.data.customPersonas;
    if (this.data.isCustomPersona) {
      const rec = buildCustomRecord(
        this.data.activePersonaId,
        safeName,
        this.data.activePersonaEmoji,
        cleanForm
      );
      const existsIdx = nextCustoms.findIndex((x) => x.id === rec.id);
      if (existsIdx >= 0) {
        nextCustoms = nextCustoms.slice();
        nextCustoms[existsIdx] = rec;
      } else {
        nextCustoms = [rec, ...nextCustoms].slice(0, 6);
      }
      this.persistCustomPersonas(nextCustoms);
    }

    this._chartCanvas = null;
    this._arenaBaseline = { ...cleanForm };
    this._arenaBaselineFundKey = this.data.fundOffsetPresetKey;

    this._applyRecompute(cleanForm, {
      stage: 'arena',
      animateDelta: true,
      fromZero: true,
      drawAfter: true,
      reinitCanvas: true,
      extraPatch: {
        stage: 'arena',
        activePersonaName: safeName,
        editingPersonaName: false,
        customPersonas: nextCustoms,
        eventBanner: '',
        deltaText: '',
        deltaTone: '',
        heroShake: false,
      },
    });
    this.scrollTop();
  },

  // =================================================================
  // STAGE 2: SETUP ATTRIBUTE HANDLERS
  // =================================================================

  onPersonaNameInput(e) {
    const val = String(e.detail.value !== undefined ? e.detail.value : '');
    this._liveInputs.personaName = val;
    this._inputDirty.personaName = true;
    this.setData({ activePersonaName: val });
  },

  onPersonaNameBlur() {
    if (this.data.stage !== 'setup') return;
    if (!this._inputDirty || !this._inputDirty.personaName) return;
    this._inputDirty.personaName = false;
    const raw =
      this._liveInputs.personaName !== undefined
        ? this._liveInputs.personaName
        : strVal(this.data.activePersonaName);
    const clean = String(this.data.activePersonaName || '').trim() || '我的买房人设';
    const dataVal = this.data.inputVals ? this.data.inputVals.personaName : undefined;
    this._liveInputs.personaName = clean;
    if (dataVal === clean && raw !== clean) {
      this.setData(
        { activePersonaName: clean, 'inputVals.personaName': raw },
        () => {
          const syncBack = () => {
            if (this._liveInputs && this._liveInputs.personaName === clean) {
              this.setData({ 'inputVals.personaName': clean });
            }
          };
          if (typeof wx.nextTick === 'function') wx.nextTick(syncBack);
          else syncBack();
        }
      );
      return;
    }
    this.setData({
      activePersonaName: clean,
      'inputVals.personaName': clean,
    });
  },

  onToggleEditPersonaName() {
    const opening = !this.data.editingPersonaName;
    const clean = String(this.data.activePersonaName || '').trim() || '我的买房人设';
    this._liveInputs.personaName = clean;
    this._inputDirty.personaName = false;
    this.setData({
      editingPersonaName: opening,
      activePersonaName: clean,
      'inputVals.personaName': clean,
    });
  },

  onPickEmoji(e) {
    const emoji = e.currentTarget.dataset.emoji;
    vibrateTap('light');
    this.setData({ activePersonaEmoji: emoji });
  },

  onSaveCurrentAsPersona() {
    const cleanForm = sanitizeForm(this.data.form);
    const vm = buildViewModel(cleanForm);
    if (!vm || !vm.ok) {
      wx.showToast({ title: '请先修正输入数字再保存', icon: 'none' });
      return;
    }
    vibrateTap('medium');
    let name = String(this.data.activePersonaName || '').trim();
    const preset = PERSONA_DECK.find((p) => p.id === this.data.activePersonaId);
    const isPreset = Boolean(preset);
    let targetId = this.data.activePersonaId;
    if (!this.data.isCustomPersona || isPreset || !targetId || targetId === 'shared') {
      targetId = makeCustomId();
      if (!name || name === '好友分享的方案') {
        name = `我的方案 ${cleanForm.price}万`;
      } else if (isPreset && name === preset.name) {
        name = `${name}·改`;
      }
      name = uniquePersonaName(name, this.data.customPersonas, targetId);
    }
    const rec = buildCustomRecord(targetId, name, this.data.activePersonaEmoji, cleanForm);
    const list = this.data.customPersonas.slice();
    const existsIdx = list.findIndex((x) => x.id === rec.id);
    if (existsIdx >= 0) {
      list[existsIdx] = rec;
    } else {
      list.unshift(rec);
    }
    const trimmed = list.slice(0, 6);
    this.persistCustomPersonas(trimmed);
    this._liveInputs.personaName = rec.name;
    this._inputDirty.personaName = false;
    this.setData({
      form: cleanForm,
      customPersonas: trimmed,
      activePersonaId: rec.id,
      activePersonaName: rec.name,
      'inputVals.personaName': rec.name,
      isCustomPersona: true,
      editingPersonaName: false,
    });
    wx.showToast({ title: `已存入「${rec.name}」`, icon: 'success' });
  },

  onToggleBudgetHelper() {
    vibrateTap('light');
    const open = !this.data.budgetHelperOpen;
    const patch = { budgetHelperOpen: open };
    if (open) {
      patch.budget = buildBudgetGuide(this.data.form);
    }
    this.setData(patch);
  },

  onApplyBudgetToSetup() {
    const { budget, form } = this.data;
    if (!budget || !budget.feasible) return;
    vibrateTap('medium');
    this._inputDirty.price = false;
    this._inputDirty.down = false;
    const next = {
      ...form,
      price: budget.safeMaxPrice,
      down: budget.maxSafeDown,
    };
    this.syncPriceBaseRatio(next);
    this.recompute(next, {
      stage: 'setup',
      animateDelta: false,
      extraPatch: { budgetHelperOpen: false },
    });
    wx.showToast({ title: `已填入安全上限 ${budget.safeMaxPrice} 万`, icon: 'none' });
  },

  onToggleAdvanced() {
    vibrateTap('light');
    this.setData({ advancedOpen: !this.data.advancedOpen });
  },

  onToggleAiDrawer() {
    this.setData({ aiDrawerOpen: !this.data.aiDrawerOpen });
  },

  onJumpToAi() {
    vibrateTap('light');
    this.setData({ aiDrawerOpen: true }, () => {
      if (wx.pageScrollTo) {
        wx.pageScrollTo({ selector: '#aiShareCard', duration: 280 });
      }
    });
  },

  onToggleOffBalanceRisk(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    vibrateTap('light');
    const cur = this.data.form;
    const next = { ...cur };
    next[key] = !cur[key];
    this.recompute(next, { animateDelta: false });
  },

  updatePriceObject(cur, newPrice) {
    const rawOldPrice = Number(cur.price);
    const hasOldPrice = !isTransientEmpty(cur.price) && Number.isFinite(rawOldPrice) && rawOldPrice > 0;
    const rawOldDown = Number(cur.down);
    const hasOldDown = !isTransientEmpty(cur.down) && Number.isFinite(rawOldDown) && rawOldDown >= 0;
    const p = Math.max(10, Math.min(5000, Math.round(newPrice)));
    const next = { ...cur, price: p };
    const ratio =
      typeof this._priceBaseRatio === 'number' && Number.isFinite(this._priceBaseRatio)
        ? this._priceBaseRatio
        : hasOldPrice && hasOldDown
          ? Math.max(0.15, Math.min(1, rawOldDown / rawOldPrice))
          : 0.3;
    const minDown = Math.ceil(p * 0.15);
    next.down = Math.min(p, Math.max(minDown, Math.round((p * ratio) / 5) * 5));
    return next;
  },

  onStepTap(e) {
    const field = e.currentTarget.dataset.field;
    const delta = Number(e.currentTarget.dataset.delta) || 0;
    const cur = this.data.form;
    let next = { ...cur };
    vibrateTap('light');
    if (field === 'price') {
      this._inputDirty.price = false;
      this._inputDirty.down = false;
      const basePrice =
        !isTransientEmpty(cur.price) && Number.isFinite(Number(cur.price)) && Number(cur.price) > 0
          ? Number(cur.price)
          : this._lastValidPrice || 200;
      next = this.updatePriceObject(cur, basePrice + delta);
    } else if (field === 'down') {
      this._inputDirty.down = false;
      next.lockReserveToDown = false;
      const maxDown = !isTransientEmpty(cur.price) && Number(cur.price) > 0 ? Number(cur.price) : 5000;
      const curDown = !isTransientEmpty(cur.down) && Number.isFinite(Number(cur.down)) ? Number(cur.down) : 0;
      next.down = Math.min(maxDown, Math.max(0, Math.round(curDown + delta)));
      this.syncPriceBaseRatio(next);
    } else if (field === 'cash') {
      this._inputDirty.cash = false;
      next.cash = Math.max(0, Math.round((Number(cur.cash) || 0) + delta));
    } else if (field === 'reserve') {
      this._inputDirty.reserve = false;
      next.reserve = Math.max(0, Math.round((Number(cur.reserve) || 0) + delta));
    }
    this.recompute(next);
  },

  onPricePresetTap(e) {
    const val = Number(e.currentTarget.dataset.price);
    vibrateTap('light');
    this._inputDirty.price = false;
    this._inputDirty.down = false;
    this.recompute(this.updatePriceObject(this.data.form, val));
  },

  onQuickCashTap(e) {
    const val = Number(e.currentTarget.dataset.cash);
    if (!Number.isFinite(val)) return;
    vibrateTap('light');
    this._inputDirty.cash = false;
    this.recompute({ ...this.data.form, cash: val });
  },

  onQuickExtraTap(e) {
    const val = Number(e.currentTarget.dataset.extra);
    if (!Number.isFinite(val)) return;
    vibrateTap('light');
    this._inputDirty.extra = false;
    this.recompute({ ...this.data.form, extra: val });
  },

  applyLinkedFundOffset(nextForm) {
    const key = this.data.fundOffsetPresetKey;
    if (key === 'base' || key === 'std' || key === 'max') {
      const presets = estimateFundOffsetPresets(nextForm);
      const hit = presets.find((p) => p.key === key);
      if (hit) {
        return { ...nextForm, fundOffset: hit.val };
      }
    }
    return nextForm;
  },

  onQuickIncomeTap(e) {
    const total = Number(e.currentTarget.dataset.income);
    if (!Number.isFinite(total)) return;
    vibrateTap('light');
    this._inputDirty.totalIncome = false;
    this._inputDirty.primaryInc = false;
    this._inputDirty.spouseInc = false;
    this._inputDirty.fundOffsetYuan = false;
    const cur = this.data.form;
    let primaryInc = total;
    let spouseInc = 0;
    if (this._earnerDual) {
      const ratio = this._incomePrimaryRatio || 0.6;
      primaryInc = round2(total * ratio);
      spouseInc = round2(Math.max(0, total - primaryInc));
    }
    this.recompute(this.applyLinkedFundOffset({ ...cur, primaryInc, spouseInc }));
  },

  onQuickExpenseTap(e) {
    const total = Number(e.currentTarget.dataset.expense);
    if (!Number.isFinite(total)) return;
    vibrateTap('light');
    this._inputDirty.totalExpenses = false;
    this._inputDirty.mandatory = false;
    this._inputDirty.flex = false;
    const ratio = this._expenseMandatoryRatio || 0.7;
    const mandatory = round2(total * ratio);
    const flex = round2(Math.max(0, total - mandatory));
    this.recompute({ ...this.data.form, mandatory, flex });
  },

  onQuickFundOffsetTap(e) {
    const val = Number(e.currentTarget.dataset.offset);
    const key = e.currentTarget.dataset.key || 'custom';
    if (!Number.isFinite(val)) return;
    vibrateTap('light');
    this._inputDirty.fundOffsetYuan = false;
    this.recompute(
      { ...this.data.form, fundOffset: val },
      { extraPatch: { fundOffsetPresetKey: key } }
    );
  },

  onFundOffsetYuanInput(e) {
    const raw = String(e.detail.value !== undefined ? e.detail.value : '');
    this._liveInputs.fundOffsetYuan = raw;
    this._inputDirty.fundOffsetYuan = true;
    const yuan = Math.max(0, Math.min(500000, Math.round(Number(raw) || 0)));
    const wan = yuan / 10000;
    this.recompute(
      { ...this.data.form, fundOffset: wan },
      {
        skipInputKey: 'fundOffsetYuan',
        extraPatch: { fundOffsetPresetKey: 'custom' },
      }
    );
  },

  onFundOffsetYuanBlur(e) {
    if (this.data.stage !== 'setup') return;
    if (!this._inputDirty || !this._inputDirty.fundOffsetYuan) return;
    this._inputDirty.fundOffsetYuan = false;
    const raw =
      e && e.detail && e.detail.value !== undefined
        ? String(e.detail.value)
        : this._liveInputs.fundOffsetYuan !== undefined
          ? this._liveInputs.fundOffsetYuan
          : '0';
    this._liveInputs.fundOffsetYuan = raw;
    const num = Number(raw);
    const yuan = Number.isFinite(num) ? Math.max(0, Math.min(500000, Math.round(num))) : 0;
    const wan = yuan / 10000;
    this.recompute(
      { ...this.data.form, fundOffset: wan },
      { extraPatch: { fundOffsetPresetKey: yuan === 0 && this.data.fundOffsetPresetKey === 'none' ? 'none' : 'custom' } }
    );
  },

  onReservePresetTap(e) {
    const val = Number(e.currentTarget.dataset.reserve);
    vibrateTap('light');
    this._inputDirty.reserve = false;
    this.recompute({ ...this.data.form, reserve: val });
  },

  onToggleEarnerMode(e) {
    const dual = e.currentTarget.dataset.dual === '1';
    vibrateTap('light');
    this._earnerDual = dual;
    this._inputDirty.totalIncome = false;
    this._inputDirty.primaryInc = false;
    this._inputDirty.spouseInc = false;
    const cur = this.data.form;
    if (isIncomeBlank(cur)) {
      this.recompute({ ...cur, primaryInc: '', spouseInc: dual ? '' : 0 });
      return;
    }
    const total = round2((Number(cur.primaryInc) || 0) + (Number(cur.spouseInc) || 0));
    let primaryInc = total;
    let spouseInc = 0;
    if (dual) {
      const ratio = this._incomePrimaryRatio || 0.6;
      primaryInc = round2(total * ratio);
      spouseInc = round2(Math.max(0, total - primaryInc));
    }
    this.recompute(this.applyLinkedFundOffset({ ...cur, primaryInc, spouseInc }));
  },

  onRatioTap(e) {
    const ratio = Number(e.currentTarget.dataset.ratio);
    const price =
      !isTransientEmpty(this.data.form.price) && Number(this.data.form.price) > 0
        ? Number(this.data.form.price)
        : this._lastValidPrice || 300;
    const rawDown = price * ratio;
    const down = ratio <= 0.151 ? Math.ceil(rawDown) : Math.round(rawDown);
    vibrateTap('light');
    this._inputDirty.down = false;
    const next = { ...this.data.form, down: Math.min(price, down), lockReserveToDown: false };
    this._priceBaseRatio = ratio;
    this.recompute(next);
  },

  onPriceFocus() {
    this.syncPriceBaseRatio(this.data.form);
  },

  onPriceBlur(e) {
    if (this.data.stage !== 'setup') return;
    if (!this._inputDirty || !this._inputDirty.price) return;
    this._inputDirty.price = false;
    const raw =
      e && e.detail && e.detail.value !== undefined
        ? String(e.detail.value)
        : this._liveInputs.price !== undefined
          ? this._liveInputs.price
          : strVal(this.data.form.price);
    this._liveInputs.price = raw;
    if (isTransientEmpty(raw)) {
      this.recompute({ ...this.data.form, price: '' });
      return;
    }
    const num = Number(raw.trim());
    if (!Number.isFinite(num) || num < 0) return;
    if (num === 0) {
      this.recompute({ ...this.data.form, price: 0 });
      return;
    }
    if (num > 5000) {
      this.recompute(this.updatePriceObject(this.data.form, 5000));
    } else {
      const next = { ...this.data.form, price: num };
      if (!isTransientEmpty(next.down) && Number(next.down) > num) {
        const ratio = this._priceBaseRatio || 0.3;
        next.down = Math.min(num, Math.max(Math.ceil(num * 0.15), Math.round((num * ratio) / 5) * 5));
      }
      this.recompute(next);
    }
  },

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    const value = String(e.detail.value !== undefined ? e.detail.value : '');
    this._liveInputs[field] = value;
    this._inputDirty[field] = true;
    const cur = this.data.form;
    let next = { ...cur, [field]: value };
    if (field === 'down') {
      next.lockReserveToDown = false;
      this.syncPriceBaseRatio(next);
    }
    if (field === 'spouseInc' && !isTransientEmpty(value)) {
      const sp = Number(value);
      if (Number.isFinite(sp)) {
        this._earnerDual = sp > 0;
      }
    }
    if (field === 'price') {
      const newPrice = Number(value);
      if (!isTransientEmpty(value) && Number.isFinite(newPrice) && newPrice >= 10 && newPrice <= 5000) {
        const ratio =
          typeof this._priceBaseRatio === 'number'
            ? this._priceBaseRatio
            : Number(cur.price) > 0
              ? Math.max(0.15, Math.min(1, (Number(cur.down) || 0) / Number(cur.price)))
              : 0.3;
        const minDown = Math.ceil(newPrice * 0.15);
        next.down = Math.min(newPrice, Math.max(minDown, Math.round((newPrice * ratio) / 5) * 5));
      }
    }
    if (field === 'primaryInc' || field === 'spouseInc') {
      next = this.applyLinkedFundOffset(next);
    }
    // Pass skipInputKey so WeChat native <input> never gets its value overwritten mid-typing
    this.recompute(next, { skipInputKey: field });
  },

  onFieldBlur(e) {
    const field = e.currentTarget.dataset.field;
    const isArenaOptional = field === 'currentRent' || field === 'annualBonus';
    if (isArenaOptional ? this.data.stage !== 'arena' : this.data.stage !== 'setup') return;
    if (!this._inputDirty || !this._inputDirty[field]) return;
    this._inputDirty[field] = false;
    const raw =
      e && e.detail && e.detail.value !== undefined
        ? String(e.detail.value)
        : this._liveInputs[field] !== undefined
          ? this._liveInputs[field]
          : strVal(this.data.form[field]);
    this._liveInputs[field] = raw;

    if (isArenaOptional) {
      const trimmed = raw.trim();
      let clean = '';
      if (trimmed !== '' && trimmed !== '.') {
        const n = Number(trimmed);
        clean = Number.isFinite(n) && n >= 0 ? String(n) : trimmed;
      }
      this.recompute({ ...this.data.form, [field]: clean });
      return;
    }

    let next = { ...this.data.form };
    if (isTransientEmpty(raw)) {
      next[field] = '';
    } else {
      const n = Number(raw.trim());
      if (Number.isFinite(n) && n >= 0) {
        next[field] = n;
      }
    }
    if (field === 'down') {
      this.syncPriceBaseRatio(next);
    }
    if (field === 'spouseInc' && next.spouseInc !== '' && Number.isFinite(Number(next.spouseInc))) {
      this._earnerDual = Number(next.spouseInc) > 0;
    }
    if (field === 'primaryInc' || field === 'spouseInc') {
      next = this.applyLinkedFundOffset(next);
    }
    this.recompute(next);
  },

  onTotalIncomeInput(e) {
    const raw = String(e.detail.value !== undefined ? e.detail.value : '');
    this._liveInputs.totalIncome = raw;
    this._inputDirty.totalIncome = true;
    const cur = this.data.form;
    if (isTransientEmpty(raw)) {
      this.recompute(
        { ...cur, primaryInc: '', spouseInc: this._earnerDual ? '' : 0 },
        { skipInputKey: 'totalIncome' }
      );
      return;
    }
    const parsed = Number(raw.trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      this.recompute(
        { ...cur, primaryInc: raw, spouseInc: this._earnerDual ? cur.spouseInc : 0 },
        { skipInputKey: 'totalIncome' }
      );
      return;
    }
    const safeTotal = Math.max(0, parsed);
    let primaryInc = round2(safeTotal);
    let spouseInc = 0;
    if (this._earnerDual) {
      const ratio = this._incomePrimaryRatio || 0.6;
      primaryInc = round2(safeTotal * ratio);
      spouseInc = round2(Math.max(0, safeTotal - primaryInc));
    }
    this.recompute(this.applyLinkedFundOffset({ ...cur, primaryInc, spouseInc }), {
      skipInputKey: 'totalIncome',
    });
  },

  onTotalIncomeBlur(e) {
    if (this.data.stage !== 'setup') return;
    if (!this._inputDirty || !this._inputDirty.totalIncome) return;
    this._inputDirty.totalIncome = false;
    const raw =
      e && e.detail && e.detail.value !== undefined
        ? String(e.detail.value)
        : this._liveInputs.totalIncome !== undefined
          ? this._liveInputs.totalIncome
          : strVal(this.data.totalIncome);
    this._liveInputs.totalIncome = raw;
    const cur = this.data.form;
    if (isTransientEmpty(raw)) {
      this.recompute({ ...cur, primaryInc: '', spouseInc: this._earnerDual ? '' : 0 });
      return;
    }
    const parsed = Number(raw.trim());
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const safeTotal = round2(parsed);
    let primaryInc = safeTotal;
    let spouseInc = 0;
    if (this._earnerDual) {
      const ratio = this._incomePrimaryRatio || 0.6;
      primaryInc = round2(safeTotal * ratio);
      spouseInc = round2(Math.max(0, safeTotal - primaryInc));
    }
    this.recompute(this.applyLinkedFundOffset({ ...cur, primaryInc, spouseInc }));
  },

  onTotalExpensesInput(e) {
    const raw = String(e.detail.value !== undefined ? e.detail.value : '');
    this._liveInputs.totalExpenses = raw;
    this._inputDirty.totalExpenses = true;
    const cur = this.data.form;
    if (isTransientEmpty(raw)) {
      this.recompute(
        { ...cur, mandatory: '', flex: 0 },
        { skipInputKey: 'totalExpenses' }
      );
      return;
    }
    const parsed = Number(raw.trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      this.recompute({ ...cur, mandatory: raw, flex: 0 }, { skipInputKey: 'totalExpenses' });
      return;
    }
    const safeTotal = Math.max(0, parsed);
    const ratio = this._expenseMandatoryRatio || 0.7;
    const mandatory = round2(safeTotal * ratio);
    const flex = round2(Math.max(0, safeTotal - mandatory));
    this.recompute({ ...cur, mandatory, flex }, {
      skipInputKey: 'totalExpenses',
    });
  },

  onTotalExpensesBlur(e) {
    if (this.data.stage !== 'setup') return;
    if (!this._inputDirty || !this._inputDirty.totalExpenses) return;
    this._inputDirty.totalExpenses = false;
    const raw =
      e && e.detail && e.detail.value !== undefined
        ? String(e.detail.value)
        : this._liveInputs.totalExpenses !== undefined
          ? this._liveInputs.totalExpenses
          : strVal(this.data.totalExpenses);
    this._liveInputs.totalExpenses = raw;
    const cur = this.data.form;
    if (isTransientEmpty(raw)) {
      this.recompute({ ...cur, mandatory: '', flex: 0 });
      return;
    }
    const parsed = Number(raw.trim());
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const safeTotal = round2(parsed);
    const ratio = this._expenseMandatoryRatio || 0.7;
    const mandatory = round2(safeTotal * ratio);
    const flex = round2(Math.max(0, safeTotal - mandatory));
    this.recompute({ ...cur, mandatory, flex });
  },

  onSelectOption(e) {
    const { field, value } = e.currentTarget.dataset;
    const parsed = NUMERIC_FIELDS.has(field) ? Number(value) : value;
    vibrateTap('light');
    this.recompute({ ...this.data.form, [field]: parsed });
  },

  onToggleLockReserve() {
    const cur = this.data.form;
    const nextLocked = !cur.lockReserveToDown;
    vibrateTap('light');
    this._inputDirty.down = false;
    let msg = '已解除护底线联动';
    if (nextLocked) {
      const priceNum = Number(cur.price) || 0;
      const downNum = Number(cur.down) || 0;
      const minDown = Math.ceil(priceNum * 0.15);
      const rawSafeMax = Math.round((Number(cur.cash) || 0) - (Number(cur.extra) || 0) - (Number(cur.reserve) || 0));
      const clampedDown = Math.min(priceNum, Math.max(minDown, rawSafeMax));
      if (downNum > clampedDown) {
        msg = `已护底线，首付自动下调至 ${clampedDown} 万`;
      } else if (rawSafeMax < minDown && downNum <= minDown) {
        msg = '首付已在 15% 最低线，已开启防越线保护';
      } else {
        msg = '已开启护底线（当前首付未超安全上限）';
      }
    }
    this.recompute({ ...cur, lockReserveToDown: nextLocked }, {
      banner: nextLocked ? `🔒 ${msg}` : msg,
    });
    if (this.data.stage === 'setup') {
      wx.showToast({ title: msg, icon: 'none' });
    }
  },

  // =================================================================
  // STAGE 3: ARENA GAMEPLAY HANDLERS
  // =================================================================

  onTapBlackSwan(e) {
    const cardId = e.currentTarget.dataset.id;
    const meta = BLACK_SWAN_CARDS.find((c) => c.id === cardId);
    const prevActive = this._lastConf && this._lastConf.activeDebuffs ? this._lastConf.activeDebuffs : [];
    const { nextInput, turnedOn } = applyBlackSwanCard(this.data.form, cardId);

    const isCareerDowngrade = cardId === 'paycut' && turnedOn && prevActive.indexOf('layoff') !== -1;
    const isEduDowngrade = cardId === 'baby' && turnedOn && prevActive.indexOf('twokids') !== -1;
    const isDowngrade = isCareerDowngrade || isEduDowngrade;

    const curVm = this.ensureFullVm();
    const curTotalLoan =
      curVm && curVm.ok && curVm.result
        ? curVm.result.total
        : Math.max(0, (Number(this.data.form.price) || 0) - (Number(this.data.form.down) || 0)) * 10000;
    const curBankLoan = curVm && curVm.ok && curVm.result ? curVm.result.bank : curTotalLoan;
    const rateIneffective =
      cardId === 'rate' &&
      turnedOn &&
      (this.data.form.type === 'fund' || curTotalLoan <= 0 || curBankLoan <= 0);

    vibrateTap(turnedOn && !isDowngrade && !rateIneffective ? 'medium' : 'light');

    let banner = '';
    if (rateIneffective) {
      banner =
        curTotalLoan <= 0
          ? '📈 利率刺客扑空！你全款无贷款，加息伤不到你分毫'
          : this.data.form.type === 'fund'
            ? '📈 利率刺客扑空！你是纯公积金贷，不受商贷 LPR 上浮影响'
            : '📈 利率刺客扑空！当前贷款全在公积金内（无商贷），加息伤不到你';
    } else if (isDowngrade) {
      const prevTitle = isCareerDowngrade ? '主力裁员' : '鸡娃暴击';
      banner = `😌 压力减轻：从「${prevTitle}」降至「${meta ? meta.title : ''}」`;
    } else if (meta) {
      banner = turnedOn ? `${meta.emoji} ${meta.drama}` : `已卸下「${meta.title}」黑天鹅`;
    }

    this.recompute(nextInput, {
      stage: 'arena',
      banner,
      shake: turnedOn && !isDowngrade && !rateIneffective,
    });
  },

  onDrawBlindBox() {
    vibrateTap('medium');
    const drawn = drawBlindBox(this.data.form);
    this.recompute(drawn.nextInput, {
      stage: 'arena',
      banner: `🎲 ${drawn.headline}`,
      shake: true,
    });
  },

  onClearSwans() {
    vibrateTap('light');
    const next = clearAllBlackSwans(this.data.form);
    this.recompute(next, {
      stage: 'arena',
      banner: '🧹 已清零全部黑天鹅，回到顺风局！',
    });
  },

  onResetArena() {
    if (!this._arenaBaseline) return;
    vibrateTap('light');
    const restored = { ...this._arenaBaseline };
    this.syncFormTrackers(restored);
    this.recompute(restored, {
      stage: 'arena',
      banner: '↺ 已还原为初始方案',
      extraPatch: {
        fundOffsetPresetKey: this._arenaBaselineFundKey || 'std',
      },
    });
  },

  onTapBuff(e) {
    const buffId = e.currentTarget.dataset.id;
    const { nextInput, note } = applyBuffCard(this.data.form, buffId);
    vibrateTap('light');
    const extraPatch = {};
    if (buffId === 'fund_shield') {
      const presets = estimateFundOffsetPresets(nextInput);
      const val = Number(nextInput.fundOffset) || 0;
      if (val <= 0) {
        extraPatch.fundOffsetPresetKey = 'none';
      } else if (presets[2] && Math.abs(val - presets[2].val) < 0.0005) {
        extraPatch.fundOffsetPresetKey = 'std';
      } else if (presets[3] && Math.abs(val - presets[3].val) < 0.0005) {
        extraPatch.fundOffsetPresetKey = 'max';
      } else {
        extraPatch.fundOffsetPresetKey = 'custom';
      }
    }
    if (buffId === 'bargain') {
      this.syncPriceBaseRatio(nextInput);
    }
    this.recompute(nextInput, {
      stage: 'arena',
      banner: `🛡️ ${note}`,
      extraPatch: Object.keys(extraPatch).length > 0 ? extraPatch : null,
    });
  },

  onAlignDown() {
    const { form } = this.data;
    const vm = this.ensureFullVm();
    if (!vm || !vm.ok) return;
    vibrateTap('medium');
    if (vm.display.belowMinDown) {
      if (vm.result.safeMaxPrice > 0) {
        const next = this.updatePriceObject(form, vm.result.safeMaxPrice);
        next.down = Math.min(
          next.price,
          Math.max(
            Math.ceil(next.price * 0.15),
            Math.round(Number(next.cash) - Number(next.extra) - Number(next.reserve))
          )
        );
        this.syncPriceBaseRatio(next);
        this.recompute(next, { banner: `总价已一键拉回 ${next.price} 万` });
      }
      return;
    }
    const targetDown = vm.result.safeMaxDown;
    const next = { ...form, down: targetDown };
    this.syncPriceBaseRatio(next);
    this.recompute(next, {
      banner: `首付已调至安全上限 ${targetDown} 万`,
    });
  },

  onSaveCompare() {
    const { form, savedHouses, activePersonaName } = this.data;
    const cleanForm = sanitizeForm(form);
    const vm = buildViewModel(cleanForm);
    if (!vm || !vm.ok) return;
    if (savedHouses.length >= 3) {
      wx.showToast({ title: 'PK 擂台最多 3 套，先删一套再存', icon: 'none' });
      return;
    }
    const label = `${activePersonaName || '方案'} · ${cleanForm.price}万`;
    const snap = buildCompareSnapshot(cleanForm, vm, label);
    if (!snap) return;
    vibrateTap('light');
    const nextList = [...savedHouses, snap];
    this.setData({ savedHouses: nextList });
    try {
      wx.setStorageSync(COMPARE_STORAGE_KEY, nextList);
    } catch (e) {
      // Ignore storage error.
    }
    wx.showToast({ title: `已入擂台：${snap.score}分`, icon: 'none' });
  },

  onLoadCompare(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const item = this.data.savedHouses[idx];
    if (!item) return;
    const restored = decodeShareQuery(item.query);
    if (restored) {
      vibrateTap('light');
      const nextForm = normalizeForm(restored);
      this.syncFormTrackers(nextForm);
      this._arenaBaseline = { ...nextForm };
      this._arenaBaselineFundKey = 'custom';
      this.recompute(nextForm, {
        stage: 'arena',
        banner: `⚔️ 已切到擂台方案：${item.label}`,
        extraPatch: {
          activePersonaId: `compare_${idx}_${Date.now()}`,
          activePersonaName: item.label || '擂台方案',
          activePersonaEmoji: '⚔️',
          activePersonaVibe: '来自 PK 擂台存档，改数可另存为新档案',
          isCustomPersona: false,
          isSharedView: false,
          fundOffsetPresetKey: 'custom',
        },
      });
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
    wx.showToast({ title: '已移出 PK 擂台', icon: 'none' });
  },

  onClearCompare() {
    this.setData({ savedHouses: [] });
    try {
      wx.removeStorageSync(COMPARE_STORAGE_KEY);
    } catch (err) {
      // Ignore storage error.
    }
    wx.showToast({ title: '已清空 PK 擂台', icon: 'none' });
  },

  onCopySummary() {
    const { form, activePersonaName } = this.data;
    const cleanForm = sanitizeForm(form);
    const vm = buildViewModel(cleanForm);
    if (!vm || !vm.ok) return;
    const conf = computeConfidenceScore(cleanForm, vm);
    const header = `【买房底气战报 · ${activePersonaName || '我的方案'}】${conf.score}/100 分 · ${conf.mbtiCode} ${conf.mbtiTitle}（${conf.tier.badge}）\n毒舌评语：${conf.roast}\n\n`;
    const text = header + buildSummaryText(cleanForm, vm, { platform: 'miniprogram' });
    wx.setClipboardData({
      data: text,
      success() {
        wx.showToast({ title: '已复制底气战报', icon: 'success' });
      },
    });
  },

  onCopyAiPrompt() {
    const cleanForm = sanitizeForm(this.data.form);
    const vm = buildViewModel(cleanForm);
    if (!vm || !vm.ok) return;
    const text = buildAiSkillPrompt(cleanForm, vm, { platform: 'miniprogram' });
    wx.setClipboardData({
      data: text,
      success() {
        wx.showToast({ title: '已复制带数据的AI提示词', icon: 'success' });
      },
    });
  },

  onShareAppMessage() {
    if (this.data.stage === 'lobby') {
      return {
        title: `${APP_NAME} · 15秒测出你的买房底气分和买房 MBTI`,
        path: '/pages/index/index',
      };
    }
    const cleanForm = sanitizeForm(this.data.form);
    const vm = buildViewModel(cleanForm);
    const conf = vm && vm.ok ? computeConfidenceScore(cleanForm, vm) : null;
    const qs = encodeShareQuery(cleanForm);
    return {
      title: buildShareTitle(cleanForm, vm, conf),
      path: `/pages/index/index?${qs}`,
    };
  },

  onShareTimeline() {
    if (this.data.stage === 'lobby') {
      return {
        title: `${APP_NAME} · 15秒测出你的买房底气分和买房 MBTI`,
        query: '',
      };
    }
    const cleanForm = sanitizeForm(this.data.form);
    const vm = buildViewModel(cleanForm);
    const conf = vm && vm.ok ? computeConfidenceScore(cleanForm, vm) : null;
    return {
      title: buildShareTitle(cleanForm, vm, conf),
      query: encodeShareQuery(cleanForm),
    };
  },

  // =================================================================
  // CANVAS 2D SHAREABLE MBTI POSTER (WITH SAFE MAX-WIDTH CLAMPING)
  // =================================================================

  onGeneratePoster() {
    if (this.data.posterBusy || this.data.stage !== 'arena') return;
    const cleanForm = sanitizeForm(this.data.form);
    const vm = buildViewModel(cleanForm);
    const conf = vm && vm.ok ? computeConfidenceScore(cleanForm, vm) : null;
    if (!vm || !vm.ok || !conf || !conf.ok) {
      wx.showToast({ title: '请先修正输入数字再生成海报', icon: 'none' });
      return;
    }

    vibrateTap('medium');
    this.setData({ posterBusy: true });
    wx.showLoading({ title: '绘制鉴定卡中...', mask: true });

    const query = wx.createSelectorQuery().in(this);
    query
      .select('#posterCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) {
          wx.hideLoading();
          this.setData({ posterBusy: false });
          wx.showToast({ title: '画布初始化失败，请重试', icon: 'none' });
          return;
        }
        const canvas = res[0].node;
        const W = 750;
        const H = 1080;
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        this.drawPoster(ctx, W, H, vm, conf);

        if (this._posterTimer) clearTimeout(this._posterTimer);
        this._posterTimer = setTimeout(() => {
          this._posterTimer = null;
          if (this.data.stage !== 'arena') {
            wx.hideLoading();
            this.setData({ posterBusy: false });
            return;
          }
          wx.canvasToTempFilePath({
            canvas,
            width: W,
            height: H,
            destWidth: W,
            destHeight: H,
            fileType: 'png',
            success: (fileRes) => {
              wx.hideLoading();
              this.setData({ posterBusy: false });
              wx.previewImage({
                urls: [fileRes.tempFilePath],
                current: fileRes.tempFilePath,
              });
            },
            fail: () => {
              wx.hideLoading();
              this.setData({ posterBusy: false });
              wx.showToast({ title: '生成失败，请稍后重试', icon: 'none' });
            },
          });
        }, 60);
      });
  },

  drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    const chars = Array.from(String(text || ''));
    let lineChars = [];
    let curY = y;
    let lines = 0;
    for (let i = 0; i < chars.length; i++) {
      const testLine = lineChars.join('') + chars[i];
      if (ctx.measureText(testLine).width > maxWidth && lineChars.length > 0) {
        lines += 1;
        if (lines >= maxLines) {
          const trimmed = lineChars.slice(0, Math.max(0, lineChars.length - 1)).join('') + '…';
          ctx.fillText(trimmed, x, curY, maxWidth);
          return curY + lineHeight;
        }
        ctx.fillText(lineChars.join(''), x, curY, maxWidth);
        lineChars = [chars[i]];
        curY += lineHeight;
      } else {
        lineChars.push(chars[i]);
      }
    }
    if (lineChars.length > 0) {
      ctx.fillText(lineChars.join(''), x, curY, maxWidth);
      curY += lineHeight;
    }
    return curY;
  },

  drawPoster(ctx, W, H, vm, conf) {
    const pal = TONE_PALETTE[conf.tier.tone] || TONE_PALETTE.yellow;
    const personaLabel = `${this.data.activePersonaEmoji || '🏠'} ${this.data.activePersonaName || '买房人设'}`;

    ctx.fillStyle = '#FFFDF5';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(20,20,20,0.06)';
    for (let gx = 28; gx < W; gx += 34) {
      for (let gy = 28; gy < H; gy += 34) {
        ctx.beginPath();
        ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const drawBox = (x, y, w, h, fill, shadowOffset) => {
      const s = shadowOffset || 10;
      ctx.fillStyle = '#141414';
      ctx.fillRect(x + s, y + s, w, h);
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#141414';
      ctx.lineWidth = 5;
      ctx.strokeRect(x, y, w, h);
    };

    ctx.fillStyle = '#141414';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`${APP_NAME} · ${personaLabel}`, 48, 44, W - 96);
    ctx.font = '24px sans-serif';
    ctx.fillStyle = '#555555';
    ctx.fillText('纯本地现金流精算 · 零上传', 48, 86, W - 96);

    drawBox(44, 136, W - 88, 360, pal.bg, 12);

    ctx.fillStyle = '#141414';
    ctx.fillRect(74, 166, 360, 56);
    ctx.fillStyle = pal.badgeInk;
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`${conf.mbtiCode} · ${conf.mbtiTitle}`, 92, 180, 324);

    // Centered tier badge
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(W - 256, 166, 182, 56);
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 4;
    ctx.strokeRect(W - 256, 166, 182, 56);
    ctx.fillStyle = '#141414';
    ctx.font = 'bold 25px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(conf.tier.title, W - 256 + 91, 166 + 28, 162);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.fillStyle = pal.ink;
    ctx.font = 'bold 148px sans-serif';
    ctx.fillText(String(conf.score), 74, 232);
    const numW = ctx.measureText(String(conf.score)).width;
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('/ 100', 84 + numW, 326);

    // Symmetric HP bar (x=74..676 -> 30px left & 30px right inside card 44..706)
    const barX = 74;
    const barY = 412;
    const blockW = 53;
    const gap = 8;
    for (let i = 0; i < 10; i++) {
      const filled = conf.hpBlocks[i] && conf.hpBlocks[i].filled;
      ctx.fillStyle = filled ? '#141414' : 'rgba(255,255,255,0.65)';
      ctx.fillRect(barX + i * (blockW + gap), barY, blockW, 28);
      ctx.strokeStyle = '#141414';
      ctx.lineWidth = 3;
      ctx.strokeRect(barX + i * (blockW + gap), barY, blockW, 28);
    }

    ctx.fillStyle = pal.ink;
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(`${conf.mbtiTag}  |  总价 ${vm.input.price}万 · 首付 ${vm.input.down}万`, 74, 454, W - 148);

    drawBox(44, 526, W - 88, 210, '#FFFFFF', 10);
    ctx.fillStyle = '#7B61FF';
    ctx.fillRect(70, 550, 152, 42);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('毒舌鉴定', 94, 559);

    ctx.fillStyle = '#141414';
    ctx.font = 'bold 28px sans-serif';
    this.drawWrappedText(ctx, conf.roast, 70, 610, W - 140, 40, 3);

    const isPrincipal = vm.input.method === 'principal';
    const pmtLabel = vm.display.hasFundOffset
      ? isPrincipal
        ? '首月实掏'
        : '实掏月供'
      : isPrincipal
        ? '首月还款'
        : '每月还款';
    const pmtSub =
      vm.result && vm.result.total <= 0
        ? '全款无月供'
        : vm.display.hasFundOffset
          ? `总月供¥${vm.display.monthlyText}`
          : isPrincipal
            ? '等额本金·逐月降'
            : `${vm.input.years}年 · 等额本息`;

    const kpiW = (W - 88 - 32) / 3;
    const kpis = [
      {
        label: pmtLabel,
        val: (vm.display.hasFundOffset ? vm.display.effectiveMonthlyText : vm.display.monthlyText) + '元',
        sub: pmtSub,
        bg: '#C8FF3E',
      },
      { label: '买后还剩', val: vm.display.remainingText, sub: `底线 ${vm.input.reserve}万`, bg: '#FFD43B' },
      { label: '断收可撑', val: vm.display.runwayText, sub: '仅付月供+刚性', bg: '#00E599' },
    ];
    for (let k = 0; k < kpis.length; k++) {
      const kx = 44 + k * (kpiW + 16);
      drawBox(kx, 766, kpiW, 148, kpis[k].bg, 8);
      ctx.fillStyle = '#141414';
      ctx.font = '23px sans-serif';
      ctx.fillText(kpis[k].label, kx + 18, 784, kpiW - 36);
      ctx.font = 'bold 32px sans-serif';
      ctx.fillText(kpis[k].val, kx + 18, 824, kpiW - 36);
      if (kpis[k].sub) {
        ctx.fillStyle = '#333333';
        ctx.font = '20px sans-serif';
        ctx.fillText(kpis[k].sub, kx + 18, 872, kpiW - 36);
      }
    }

    drawBox(44, 944, W - 88, 92, '#141414', 6);
    ctx.fillStyle = '#C8FF3E';
    ctx.font = 'bold 25px sans-serif';
    const shockLabel =
      conf.activeDebuffCount > 0
        ? `已叠加 ${conf.activeDebuffCount} 张黑天鹅考验 · 买房底气测算 · 长按保存`
        : '买房底气测算 · 纯本地现金流精算 · 长按保存';
    ctx.fillText(shockLabel, 68, 976, W - 136);
  },

  // =================================================================
  // CANVAS 2D 36-MONTH SURVIVAL CURVE
  // =================================================================

  initCanvasAndDraw(retryCount) {
    if (this.data.stage !== 'arena') return;
    const attempt = retryCount || 0;
    const token = (this._canvasInitToken || 0) + 1;
    this._canvasInitToken = token;

    const run = () => {
      if (this.data.stage !== 'arena' || this._canvasInitToken !== token) return;
      const query = wx.createSelectorQuery().in(this);
      query
        .select('#cashChart')
        .fields({ node: true, size: true })
        .exec((res) => {
          if (this.data.stage !== 'arena' || this._canvasInitToken !== token) return;
          const item = res && res[0];
          if (!item || !item.node || !item.width || !item.height || item.width <= 0 || item.height <= 0) {
            if (attempt < 5) {
              if (this._canvasRetryTimer) clearTimeout(this._canvasRetryTimer);
              this._canvasRetryTimer = setTimeout(() => {
                this._canvasRetryTimer = null;
                this.initCanvasAndDraw(attempt + 1);
              }, 60 * (attempt + 1));
            }
            return;
          }
          const canvas = item.node;
          const width = item.width;
          const height = item.height;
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
    };

    if (attempt === 0 && typeof wx.nextTick === 'function') {
      wx.nextTick(run);
    } else {
      run();
    }
  },

  drawChart(chartData) {
    if (!chartData || this.data.stage !== 'arena') return;
    if (!this._chartCanvas) {
      this.initCanvasAndDraw(0);
      return;
    }
    const { ctx, width, height } = this._chartCanvas;
    const { reserve, reserveWan, minVal: lo, span, paths } = chartData;

    const padLeft = 48;
    const padRight = 14;
    const padTop = 20;
    const padBottom = 24;
    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);

    const x = (i) => padLeft + (i / 36) * plotW;
    const y = (v) => padTop + plotH - ((v - lo) / span) * plotH;

    ctx.clearRect(0, 0, width, height);

    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(20,20,20,0.12)';
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.fillStyle = '#555555';
    const smallSpan = Math.abs(span) < 30000;
    for (let j = 0; j < 4; j++) {
      const v = lo + (j * span) / 3;
      const py = y(v);
      ctx.moveTo(padLeft, py);
      ctx.lineTo(width - padRight, py);
      let labelTxt;
      if (smallSpan) {
        const wanDec = (v / 10000).toFixed(1).replace(/\.0$/, '');
        labelTxt = (wanDec === '-0' ? '0' : wanDec) + '万';
      } else {
        const wanRounded = Math.round(v / 10000);
        labelTxt = (wanRounded === 0 ? '0' : String(wanRounded)) + '万';
      }
      ctx.fillText(labelTxt, padLeft - 6, py, padLeft - 8);
    }
    ctx.stroke();

    const ry = y(reserve);
    ctx.beginPath();
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.moveTo(padLeft, ry);
    ctx.lineTo(width - padRight, ry);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#141414';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`救命底线 ${reserveWan}万`, width - padRight, Math.max(13, ry - 4));

    const p0Vals = paths[0] && paths[0].values ? paths[0].values : [];
    const p1Vals = paths[1] && paths[1].values ? paths[1].values : [];
    const stressCoincidesNormal =
      !this._lastConf ||
      this._lastConf.activeDebuffCount === 0 ||
      (p0Vals.length === p1Vals.length &&
        p0Vals.length > 0 &&
        Math.abs(p0Vals[p0Vals.length - 1] - p1Vals[p1Vals.length - 1]) < 1 &&
        Math.abs(p0Vals[Math.min(12, p0Vals.length - 1)] - p1Vals[Math.min(12, p1Vals.length - 1)]) < 1);
    const popColors = ['#00B87C', '#FF8A00', '#FF3B5C'];
    paths.forEach((series, sIdx) => {
      ctx.beginPath();
      ctx.strokeStyle = popColors[sIdx] || series.color;
      if (sIdx === 0 && stressCoincidesNormal) {
        ctx.lineWidth = 2.8;
        ctx.setLineDash([]);
      } else if (sIdx === 1 && stressCoincidesNormal) {
        // Keep normal green curve visible underneath when stress coincides with normal
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 6]);
      } else {
        ctx.lineWidth = sIdx === 1 ? 3.0 : 2.2;
        ctx.setLineDash([]);
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      series.values.forEach((v, idx) => {
        const px = x(idx);
        const py = y(v);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      if (series.breach !== null) {
        const bx = x(series.breach);
        const by = y(series.values[series.breach]);
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255,59,92,0.25)';
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.fillStyle = '#FF3B5C';
        ctx.strokeStyle = '#141414';
        ctx.lineWidth = 1.6;
        ctx.arc(bx, by, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    });

    ctx.fillStyle = '#141414';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    [0, 12, 24, 36].forEach((n) => {
      ctx.fillText(n === 0 ? '买后' : `${n}月`, x(n), height - 3);
    });
  },
});

import {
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
  estimateFundOffsetPresets,
  formatYuan,
} from './ledger-core.mjs?v=20261213';
import { AppleSpring, prefersReducedMotion } from './spring.mjs?v=20261213';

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

const ARENA_DIFF_KEYS = [
  'price', 'down', 'cash', 'extra', 'reserve', 'fundOffset', 'lockReserveToDown',
  'careerOn', 'careerMode', 'careerMonth', 'eduOn', 'eduTier', 'eduKids', 'eduMonth',
  'oneOffOn', 'oneOffAmt', 'oneOffMonth', 'rateOn', 'rateHike', 'rateMonth',
  'type', 'method', 'years', 'bankRate', 'fundRate', 'fund',
  'primaryInc', 'spouseInc', 'mandatory', 'flex',
  'riskOtherDebts', 'riskVolatileCash', 'riskSwapOldHome', 'riskRolloverDebt',
];

const TONE_PALETTE = {
  mint: { bg: '#00E599', ink: '#141414', badgeBg: '#141414', badgeInk: '#00E599' },
  lime: { bg: '#C8FF3E', ink: '#141414', badgeBg: '#141414', badgeInk: '#C8FF3E' },
  yellow: { bg: '#FFD43B', ink: '#141414', badgeBg: '#141414', badgeInk: '#FFD43B' },
  orange: { bg: '#FF9F2E', ink: '#141414', badgeBg: '#141414', badgeInk: '#FFD43B' },
  coral: { bg: '#FF5C77', ink: '#FFFFFF', badgeBg: '#141414', badgeInk: '#FF9EBB' },
  red: { bg: '#FF3B5C', ink: '#FFFFFF', badgeBg: '#141414', badgeInk: '#FFD43B' },
};

const _elCache = new Map();
const el = (id) => {
  let n = _elCache.get(id);
  if (n === undefined) {
    n = document.getElementById(id);
    if (n) _elCache.set(id, n);
  }
  return n;
};

function round2(n) {
  return Math.round(n * 100) / 100;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeForm(input) {
  return { ...DEFAULT_INPUT, ...input };
}

function formsDifferForArena(base, cur) {
  if (!base || !cur) return false;
  for (let i = 0; i < ARENA_DIFF_KEYS.length; i++) {
    const k = ARENA_DIFF_KEYS[i];
    if (base[k] !== cur[k]) return true;
  }
  return false;
}

function showToast(msg) {
  const t = el('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove('show'), 2200);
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

// ================================================================
// APP STATE
// ================================================================
const app = {
  stage: 'lobby', // 'lobby' | 'setup' | 'arena'
  form: normalizeForm(DEFAULT_INPUT),
  activePersonaId: '',
  activePersonaName: '我的买房人设',
  activePersonaEmoji: '🏠',
  activePersonaVibe: '微调以下数字，测出你的真实买房底气',
  editingPersonaName: false,
  budgetHelperOpen: false,
  advancedOpen: false,
  aiDrawerOpen: false,
  isSharedView: false,
  isDualEarner: true,
  fundOffsetPresetKey: 'std',
  customPersonas: [],
  savedHouses: [],
  arenaBaseline: null,
  arenaBaselineFundKey: 'std',
  lastVm: null,
  lastConf: null,
  lastBudget: null,
  lastScore: null,
  eventBanner: '',
  deltaTimer: 0,
  shakeTimer: 0,
  scrubMonth: 36,
  chartRect: null,
  isScrubbing: false,
  priceBaseRatio: 1 / 3,
};

const scoreSpring = new AppleSpring({
  value: 0,
  damping: 1.0,
  response: 0.34,
  precision: 0.4,
  velocityPrecision: 3,
});

function loadStorage() {
  try {
    const rawP = localStorage.getItem(CUSTOM_PERSONAS_KEY);
    if (rawP) {
      const parsed = JSON.parse(rawP);
      if (Array.isArray(parsed)) app.customPersonas = parsed;
    }
  } catch {
    // ignore
  }
  try {
    const rawC = localStorage.getItem(COMPARE_STORAGE_KEY);
    if (rawC) {
      const parsed = JSON.parse(rawC);
      if (Array.isArray(parsed)) app.savedHouses = parsed.slice(0, 3);
    }
  } catch {
    // ignore
  }
}

function saveCustomPersonas() {
  try {
    localStorage.setItem(CUSTOM_PERSONAS_KEY, JSON.stringify(app.customPersonas));
  } catch {
    // ignore
  }
}

function saveCompareList() {
  try {
    localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(app.savedHouses));
  } catch {
    // ignore
  }
}

function syncTrackersFromForm(form) {
  const p = Number(form.price);
  const d = Number(form.down);
  if (Number.isFinite(p) && p > 0 && Number.isFinite(d) && d >= 0) {
    app.priceBaseRatio = d / p;
  }
  app.isDualEarner = (Number(form.spouseInc) || 0) > 0;
  const presets = estimateFundOffsetPresets(form);
  const val = Number(form.fundOffset) || 0;
  if (val <= 0) app.fundOffsetPresetKey = 'none';
  else if (presets[1] && Math.abs(val - presets[1].val) < 0.0005) app.fundOffsetPresetKey = 'low';
  else if (presets[2] && Math.abs(val - presets[2].val) < 0.0005) app.fundOffsetPresetKey = 'std';
  else if (presets[3] && Math.abs(val - presets[3].val) < 0.0005) app.fundOffsetPresetKey = 'max';
  else app.fundOffsetPresetKey = 'custom';
}

function updatePriceKeepingRatio(newPrice) {
  const p = Math.max(10, Math.min(5000, Math.round(newPrice)));
  app.form.price = p;
  if (!app.form.lockReserveToDown) {
    const ratio = Number.isFinite(app.priceBaseRatio) && app.priceBaseRatio >= 0 ? app.priceBaseRatio : 0.33;
    app.form.down = Math.min(p, Math.max(0, Math.round((p * ratio) / 5) * 5));
  }
}

function setTotalIncome(total) {
  const safeTotal = Math.max(0, Number(total) || 0);
  if (!app.isDualEarner) {
    app.form.primaryInc = round2(safeTotal);
    app.form.spouseInc = 0;
  } else {
    const curP = Math.max(0, Number(app.form.primaryInc) || 0);
    const curS = Math.max(0, Number(app.form.spouseInc) || 0);
    const sum = curP + curS;
    const ratio = sum > 0 && curS > 0 ? curP / sum : 0.6;
    app.form.primaryInc = round2(safeTotal * ratio);
    app.form.spouseInc = round2(Math.max(0, safeTotal - app.form.primaryInc));
  }
  if (app.fundOffsetPresetKey !== 'custom') {
    const presets = estimateFundOffsetPresets(app.form);
    const hit = presets.find((p) => p.key === app.fundOffsetPresetKey);
    if (hit) app.form.fundOffset = hit.val;
  }
}

function setTotalExpenses(total) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const curM = Math.max(0, Number(app.form.mandatory) || 0);
  const curF = Math.max(0, Number(app.form.flex) || 0);
  const sum = curM + curF;
  const ratio = sum > 0 ? curM / sum : 0.7;
  app.form.mandatory = round2(safeTotal * ratio);
  app.form.flex = round2(Math.max(0, safeTotal - app.form.mandatory));
}

function ensureFullVmAndConf() {
  const vm = buildViewModel(app.form);
  const conf = computeConfidenceScore(app.form, vm);
  app.lastVm = vm;
  app.lastConf = conf;
  return { vm, conf };
}

function setStage(nextStage) {
  app.stage = nextStage;
  el('stageLobby').hidden = nextStage !== 'lobby';
  el('stageSetup').hidden = nextStage !== 'setup';
  el('stageArena').hidden = nextStage !== 'arena';
  el('pageRoot').classList.toggle('has-bottom-bar', nextStage === 'setup');
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (nextStage === 'lobby') {
    renderLobby();
  } else if (nextStage === 'setup') {
    renderSetup();
  } else {
    app.scrubMonth = 36;
    renderArena({ animateScore: false });
  }
}

// ================================================================
// STAGE 1: LOBBY RENDERING
// ================================================================
function renderLobby() {
  const sec = el('savedPersonasSection');
  const list = el('savedPersonasList');
  if (app.customPersonas.length > 0) {
    sec.hidden = false;
    el('savedPersonasTitle').textContent = `⭐ 我的人设存档（${app.customPersonas.length}）`;
    list.replaceChildren(
      ...app.customPersonas.map((item, idx) => {
        const card = document.createElement('div');
        card.className = 'saved-persona-card';
        card.innerHTML = `
          <div class="saved-score-box tone-${item.tierTone || 'yellow'}">
            <span class="saved-score-num">${item.score}</span>
            <span class="saved-score-unit">分</span>
          </div>
          <div class="saved-info">
            <div class="row-between align-center gap-8">
              <span class="saved-name">${escapeHtml(item.emoji || '🏠')} ${escapeHtml(item.name || '我的人设')}</span>
              <button type="button" class="saved-del" aria-label="删除存档">✕</button>
            </div>
            <span class="saved-mbti">${escapeHtml(item.mbtiCode || '')} ${escapeHtml(item.mbtiTitle || '')} · ${escapeHtml(item.tierTitle || '')}</span>
            <span class="saved-sub">${escapeHtml(item.sub || '')}</span>
          </div>
          <button type="button" class="saved-go-btn">看底气</button>
        `;
        card.querySelector('.saved-del').addEventListener('click', (e) => {
          e.stopPropagation();
          app.customPersonas.splice(idx, 1);
          saveCustomPersonas();
          renderLobby();
          showToast('已删除人设存档');
        });
        card.querySelector('.saved-go-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          openSavedPersona(idx, 'arena');
        });
        card.addEventListener('click', () => openSavedPersona(idx, 'setup'));
        return card;
      })
    );
  } else {
    sec.hidden = true;
  }

  const grid = el('lobbyGrid');
  if (!grid._built) {
    grid._built = true;
    const cards = PERSONA_DECK.map((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `role-card accent-${p.accent || 'yellow'}`;
      btn.innerHTML = `
        <div class="row-between align-center">
          <span class="role-emoji">${p.emoji}</span>
          <span class="role-enter">选TA →</span>
        </div>
        <div class="role-name">${escapeHtml(p.name)}</div>
        <div class="role-vibe">${escapeHtml(p.vibe)}</div>
        <div class="role-tags">${(p.tags || []).map((t) => `<span class="role-tag">${escapeHtml(t)}</span>`).join('')}</div>
      `;
      btn.addEventListener('click', () => pickPresetPersona(p));
      return btn;
    });

    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'role-card is-create';
    createBtn.innerHTML = `
      <div class="row-between align-center">
        <span class="role-emoji">➕</span>
        <span class="role-enter is-lime">自定义</span>
      </div>
      <div class="role-name is-white">新建我的人设</div>
      <div class="role-vibe is-light">上面都不像我？自己填家底、起个名，存成专属档案随时重测</div>
      <div class="role-tags">
        <span class="role-tag is-lime-tag">支持多套存档</span>
        <span class="role-tag is-lime-tag">本地隐私</span>
      </div>
    `;
    createBtn.addEventListener('click', createCustomPersona);
    cards.push(createBtn);
    grid.replaceChildren(...cards);
  }
}

function pickPresetPersona(p) {
  app.isSharedView = false;
  app.activePersonaId = p.id;
  app.activePersonaName = p.name;
  app.activePersonaEmoji = p.emoji;
  app.activePersonaVibe = p.vibe;
  app.editingPersonaName = false;
  app.form = normalizeForm(p.patch || p.input || {});
  syncTrackersFromForm(app.form);
  setStage('setup');
}

function createCustomPersona() {
  app.isSharedView = false;
  app.activePersonaId = `custom_${Date.now()}`;
  app.activePersonaName = '我的买房方案';
  app.activePersonaEmoji = '🏠';
  app.activePersonaVibe = '填入你的真实家底，随时存成专属档案';
  app.editingPersonaName = true;
  app.form = normalizeForm({
    ...DEFAULT_INPUT,
    careerOn: false,
    eduOn: false,
    oneOffOn: false,
    rateOn: false,
  });
  syncTrackersFromForm(app.form);
  setStage('setup');
}

function openSavedPersona(idx, targetStage) {
  const item = app.customPersonas[idx];
  if (!item) return;
  app.isSharedView = false;
  app.activePersonaId = item.id;
  app.activePersonaName = item.name;
  app.activePersonaEmoji = item.emoji || '🏠';
  app.activePersonaVibe = item.vibe || '我的专属买房档案';
  app.editingPersonaName = false;
  app.form = normalizeForm(item.input);
  syncTrackersFromForm(app.form);
  if (targetStage === 'arena') {
    enterArenaFromCurrent();
  } else {
    setStage('setup');
  }
}

function saveCurrentAsPersona() {
  const { vm, conf } = ensureFullVmAndConf();
  if (!vm.ok || !conf.ok) {
    showToast(vm.error || '请先修正输入后再存档案');
    return;
  }
  const name = (app.activePersonaName || '我的买房方案').trim() || '我的买房方案';
  const totalInc = round2((Number(app.form.primaryInc) || 0) + (Number(app.form.spouseInc) || 0));
  const record = {
    id: app.activePersonaId && app.activePersonaId.startsWith('custom_')
      ? app.activePersonaId
      : `custom_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name,
    emoji: app.activePersonaEmoji || '🏠',
    vibe: app.activePersonaVibe || '',
    score: conf.score,
    tierTone: conf.tier.tone,
    tierTitle: conf.tier.title,
    mbtiCode: conf.mbtiCode,
    mbtiTitle: conf.mbtiTitle,
    sub: `${app.form.price}万 · 首付${app.form.down}万 · 月薪${totalInc}万`,
    input: { ...app.form },
    updatedAt: Date.now(),
  };
  app.activePersonaId = record.id;
  const existIdx = app.customPersonas.findIndex((p) => p.id === record.id);
  if (existIdx >= 0) app.customPersonas[existIdx] = record;
  else app.customPersonas.unshift(record);
  app.customPersonas = app.customPersonas.slice(0, 8);
  saveCustomPersonas();
  showToast(`已保存档案「${name}」(${conf.score}分)`);
}

// ================================================================
// STAGE 2: SETUP RENDERING
// ================================================================
function initStaticSetupChips() {
  el('emojiRow').replaceChildren(
    ...EMOJI_CHOICES.map((em) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'emoji-chip';
      btn.dataset.emoji = em;
      btn.textContent = em;
      btn.addEventListener('click', () => {
        app.activePersonaEmoji = em;
        renderSetup();
      });
      return btn;
    })
  );

  el('pricePresetWrap').replaceChildren(
    ...PRICE_PRESETS.map((val) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-chip';
      btn.dataset.val = String(val);
      btn.textContent = `${val}万`;
      btn.addEventListener('click', () => {
        updatePriceKeepingRatio(val);
        renderSetup();
      });
      return btn;
    })
  );

  el('downRatioWrap').replaceChildren(
    ...DOWN_RATIOS.map((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-chip';
      btn.dataset.pct = String(item.pct);
      btn.textContent = `首付${item.label}`;
      btn.addEventListener('click', () => {
        const p = Number(app.form.price) || 300;
        app.form.lockReserveToDown = false;
        app.form.down = Math.round(p * item.value);
        app.priceBaseRatio = item.value;
        renderSetup();
      });
      return btn;
    })
  );

  el('cashPresetWrap').replaceChildren(
    ...CASH_PRESETS.map((val) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-chip';
      btn.dataset.val = String(val);
      btn.textContent = `${val}万`;
      btn.addEventListener('click', () => {
        app.form.cash = val;
        renderSetup();
      });
      return btn;
    })
  );

  el('extraPresetWrap').replaceChildren(
    ...EXTRA_PRESETS.map((val) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-chip';
      btn.dataset.val = String(val);
      btn.textContent = val === 0 ? '精装0万' : `${val}万`;
      btn.addEventListener('click', () => {
        app.form.extra = val;
        renderSetup();
      });
      return btn;
    })
  );

  el('incomePresetWrap').replaceChildren(
    ...INCOME_PRESETS.map((val) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-chip';
      btn.dataset.val = String(val);
      btn.textContent = `${val}万`;
      btn.addEventListener('click', () => {
        setTotalIncome(val);
        renderSetup();
      });
      return btn;
    })
  );

  el('expensePresetWrap').replaceChildren(
    ...EXPENSE_PRESETS.map((val) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-chip';
      btn.dataset.val = String(val);
      btn.textContent = `${val}万`;
      btn.addEventListener('click', () => {
        setTotalExpenses(val);
        renderSetup();
      });
      return btn;
    })
  );

  el('reservePresetWrap').replaceChildren(
    ...RESERVE_PRESETS.map((val) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-chip';
      btn.dataset.val = String(val);
      btn.textContent = `${val}万`;
      btn.addEventListener('click', () => {
        app.form.reserve = val;
        renderSetup();
      });
      return btn;
    })
  );

  const loanOpts = [];
  LOAN_TYPES.forEach((lt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pop-chip';
    btn.dataset.field = 'type';
    btn.dataset.val = lt.value;
    btn.textContent = lt.label;
    btn.addEventListener('click', () => {
      app.form.type = lt.value;
      renderSetup();
    });
    loanOpts.push(btn);
  });
  REPAY_METHODS.forEach((rm) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pop-chip';
    btn.dataset.field = 'method';
    btn.dataset.val = rm.value;
    btn.textContent = rm.label;
    btn.addEventListener('click', () => {
      app.form.method = rm.value;
      renderSetup();
    });
    loanOpts.push(btn);
  });
  el('loanOptionsWrap').replaceChildren(...loanOpts);
}

function setInputIfUnfocused(id, val) {
  const node = el(id);
  if (!node || document.activeElement === node) return;
  const s = val === '' || val === null || val === undefined ? '' : String(val);
  if (node.value !== s) node.value = s;
}

function renderSetup() {
  const vm = buildViewModel(app.form);
  const budget = buildBudgetGuide(app.form);
  app.lastVm = vm;
  app.lastBudget = budget;

  if (vm.ok && app.form.lockReserveToDown) {
    app.form.down = vm.input.down;
  }

  const errEl = el('setupErrorBanner');
  if (!vm.ok) {
    errEl.hidden = false;
    errEl.textContent = `⚠️ ${vm.error}`;
  } else {
    errEl.hidden = true;
  }

  el('setupPersonaEmoji').textContent = app.activePersonaEmoji || '🏠';
  el('setupPersonaName').textContent = app.activePersonaName || '我的买房人设';
  el('setupPersonaVibe').textContent = app.activePersonaVibe || '';
  el('btnToggleEditName').textContent = app.editingPersonaName ? '完成' : '改名';
  el('nameEditor').hidden = !app.editingPersonaName;
  setInputIfUnfocused('inPersonaName', app.activePersonaName);
  el('emojiRow').querySelectorAll('.emoji-chip').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.emoji === app.activePersonaEmoji);
  });

  // Reverse budget inline helper
  el('btnToggleBudgetHelper').textContent = app.budgetHelperOpen ? '收起反推' : '✨ 帮我反推能买多贵';
  el('budgetInline').hidden = !app.budgetHelperOpen;
  const totalInc = round2((Number(app.form.primaryInc) || 0) + (Number(app.form.spouseInc) || 0));
  const totalExp = round2((Number(app.form.mandatory) || 0) + (Number(app.form.flex) || 0));
  if (app.budgetHelperOpen) {
    el('budgetInlineLbl').textContent = `按你当前现金 ${app.form.cash === '' ? '--' : app.form.cash}万 + 月薪 ${totalInc}万 + 底线 ${app.form.reserve === '' ? '--' : app.form.reserve}万：`;
    el('budgetInlineFeasible').hidden = !budget.feasible;
    el('budgetInlineInfeasible').hidden = budget.feasible;
    if (budget.feasible) {
      el('budgetInlineNum').textContent = `安全上限约 ${budget.safeMaxPrice} 万`;
      el('budgetInlineSub').textContent = `首付 ${budget.downRangeText} · 实掏月供≤${budget.monthlyCapText}元`;
    }
  }

  const priceNum = Number(app.form.price) || 0;
  const downNum = Number(app.form.down) || 0;
  const loanWan = Math.max(0, Math.round((priceNum - downNum) * 10) / 10);
  const downPct = priceNum > 0 ? Math.round((downNum / priceNum) * 100) : 0;
  const minDownWan = priceNum > 0 ? Math.ceil(priceNum * 0.15) : 0;

  el('loanWanHint').textContent = `预计贷款 ${loanWan} 万`;
  el('downPctHint').textContent = `占总价 ${downPct}%`;

  const belowMin = priceNum > 0 && downNum < minDownWan;
  el('downBelowMinHint').hidden = !belowMin;
  if (belowMin) {
    el('downBelowMinHint').textContent = `⚠️ 当前首付低于 15% 最低门槛（至少 ${minDownWan} 万），底气分将被封顶`;
  }

  setInputIfUnfocused('inPrice', app.form.price);
  setInputIfUnfocused('inDown', app.form.down);
  setInputIfUnfocused('inCash', app.form.cash);
  setInputIfUnfocused('inExtra', app.form.extra);
  setInputIfUnfocused('inTotalIncome', totalInc);
  setInputIfUnfocused('inFundOffsetYuan', Math.round((Number(app.form.fundOffset) || 0) * 10000));
  setInputIfUnfocused('inTotalExpenses', totalExp);
  setInputIfUnfocused('inReserve', app.form.reserve);
  setInputIfUnfocused('inYears', app.form.years);
  setInputIfUnfocused('inBankRate', app.form.bankRate);
  setInputIfUnfocused('inFundRate', app.form.fundRate);
  setInputIfUnfocused('inFund', app.form.fund);
  setInputIfUnfocused('inPrimaryInc', app.form.primaryInc);
  setInputIfUnfocused('inSpouseInc', app.form.spouseInc);
  setInputIfUnfocused('inMandatory', app.form.mandatory);
  setInputIfUnfocused('inFlex', app.form.flex);

  // Sync chip active states
  el('pricePresetWrap').querySelectorAll('.pop-chip').forEach((b) => {
    b.classList.toggle('is-active', Number(b.dataset.val) === Number(app.form.price));
  });
  el('downRatioWrap').querySelectorAll('.pop-chip').forEach((b) => {
    b.classList.toggle('is-active', Math.abs(downPct - Number(b.dataset.pct)) <= 1);
  });
  el('cashPresetWrap').querySelectorAll('.pop-chip').forEach((b) => {
    b.classList.toggle('is-active', Number(b.dataset.val) === Number(app.form.cash));
  });
  el('extraPresetWrap').querySelectorAll('.pop-chip').forEach((b) => {
    b.classList.toggle('is-active', Number(b.dataset.val) === Number(app.form.extra));
  });
  el('incomePresetWrap').querySelectorAll('.pop-chip').forEach((b) => {
    b.classList.toggle('is-active', Math.abs(Number(b.dataset.val) - totalInc) < 0.01);
  });
  el('expensePresetWrap').querySelectorAll('.pop-chip').forEach((b) => {
    b.classList.toggle('is-active', Math.abs(Number(b.dataset.val) - totalExp) < 0.01);
  });
  el('reservePresetWrap').querySelectorAll('.pop-chip').forEach((b) => {
    b.classList.toggle('is-active', Number(b.dataset.val) === Number(app.form.reserve));
  });

  el('btnEarnerSingle').classList.toggle('on', !app.isDualEarner);
  el('btnEarnerDual').classList.toggle('on', app.isDualEarner);

  // Dynamic fund offset presets
  const fPresets = estimateFundOffsetPresets(app.form);
  el('fundOffsetGrid').replaceChildren(
    ...fPresets.map((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fund-chip ${app.fundOffsetPresetKey === item.key ? 'is-active' : ''}`;
      btn.innerHTML = `<span class="fund-chip-lbl">${escapeHtml(item.label)}</span><span class="fund-chip-sub">${escapeHtml(item.sub)}</span>`;
      btn.addEventListener('click', () => {
        app.fundOffsetPresetKey = item.key;
        app.form.fundOffset = item.val;
        renderSetup();
      });
      return btn;
    })
  );

  // Lock reserve toggle
  const lockBtn = el('btnLockReserve');
  lockBtn.className = `mini-pop-btn nowrap ${app.form.lockReserveToDown ? 'is-lime' : 'is-cream'}`;
  lockBtn.textContent = app.form.lockReserveToDown ? '🔒 护底线' : '护底线';

  // Advanced drawer
  el('advSummaryText').textContent = vm.ok ? vm.display.loanPlanSummary : '组合贷 · 30年';
  el('advToggleBadge').textContent = app.advancedOpen ? '收起' : '展开';
  el('btnToggleAdvanced').setAttribute('aria-expanded', String(app.advancedOpen));
  el('advancedDrawer').hidden = !app.advancedOpen;

  el('bankRateBox').classList.toggle('is-dim', app.form.type === 'fund');
  el('inBankRate').disabled = app.form.type === 'fund';
  el('fundRateBox').classList.toggle('is-dim', app.form.type === 'bank');
  el('inFundRate').disabled = app.form.type === 'bank';
  el('fundQuotaBox').hidden = app.form.type !== 'mixed';

  el('loanOptionsWrap').querySelectorAll('.pop-chip').forEach((b) => {
    const f = b.dataset.field;
    b.classList.toggle('is-active', app.form[f] === b.dataset.val);
  });

  el('launchBtnTxt').textContent = `🔥 测算【${app.activePersonaName || '我的方案'}】的底气 →`;
}

function enterArenaFromCurrent() {
  const { vm, conf } = ensureFullVmAndConf();
  if (!vm.ok || !conf.ok) {
    showToast(vm.error || '请先检查红色提示项');
    return;
  }
  app.arenaBaseline = { ...app.form };
  app.arenaBaselineFundKey = app.fundOffsetPresetKey;
  app.eventBanner = '';
  app.lastScore = conf.score;
  setStage('arena');
}

// ================================================================
// STAGE 3: ARENA RENDERING
// ================================================================
function setHeroScoreDisplay(targetScore, animate) {
  const giant = el('heroScoreGiant');
  const hud = el('hudScoreNum');
  if (!animate || prefersReducedMotion()) {
    scoreSpring.jump(targetScore);
    giant.textContent = String(targetScore);
    hud.textContent = String(targetScore);
    return;
  }
  scoreSpring.setTarget(targetScore, {
    damping: 1.0,
    response: 0.34,
    onUpdate: (v) => {
      const n = Math.max(0, Math.min(100, Math.round(v)));
      giant.textContent = String(n);
      hud.textContent = String(n);
    },
    onComplete: () => {
      giant.textContent = String(targetScore);
      hud.textContent = String(targetScore);
    },
  });
}

function showDeltaPill(diff) {
  const pill = el('heroDeltaPill');
  clearTimeout(app.deltaTimer);
  if (!diff) {
    pill.hidden = true;
    return;
  }
  pill.hidden = false;
  pill.className = `delta-pill ${diff > 0 ? 'is-up' : 'is-down'}`;
  pill.textContent = diff > 0 ? `+${diff} 分` : `${diff} 分`;
  // retrigger animation
  pill.style.animation = 'none';
  void pill.offsetWidth;
  pill.style.animation = '';
  app.deltaTimer = setTimeout(() => {
    pill.hidden = true;
  }, 2400);
}

function triggerHeroShake() {
  if (prefersReducedMotion()) return;
  const card = el('heroCard');
  clearTimeout(app.shakeTimer);
  card.classList.remove('is-shake');
  void card.offsetWidth;
  card.classList.add('is-shake');
  app.shakeTimer = setTimeout(() => card.classList.remove('is-shake'), 400);
}

function decorateBuffCards(activeBuffs, form) {
  const activeSet = new Set(activeBuffs || []);
  const curFund = Number(form.fundOffset) || 0;
  const presets = estimateFundOffsetPresets(form);
  const stdVal = presets[2] ? presets[2].val : 0;
  const maxVal = presets[3] ? presets[3].val : 0;

  return BUFF_CARDS.map((card) => {
    if (card.id === 'fund_shield') {
      const totalLoan = Math.max(0, (Number(form.price) || 0) - (Number(form.down) || 0));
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
      return { ...card, tag, pill, active };
    }
    const isOn = activeSet.has(card.id);
    return { ...card, pill: isOn ? '已生效' : '+回血', active: isOn };
  });
}

function renderArena({ animateScore = true, banner = null, shake = false } = {}) {
  const prevScore = app.lastScore;
  const { vm, conf } = ensureFullVmAndConf();
  if (!vm.ok || !conf.ok) {
    showToast(vm.error || '数据异常');
    return;
  }

  if (app.form.lockReserveToDown) {
    app.form.down = vm.input.down;
  }

  const diff = prevScore !== null ? conf.score - prevScore : 0;
  app.lastScore = conf.score;

  if (banner !== null) app.eventBanner = banner;
  if (animateScore) showDeltaPill(diff);
  else el('heroDeltaPill').hidden = true;
  if (shake) triggerHeroShake();

  const tone = conf.tier.tone || 'yellow';
  el('hudScorePill').className = `hud-score-pill tone-${tone}`;
  el('hudMbti').textContent = conf.mbtiCode;
  el('sharedBanner').hidden = !app.isSharedView;

  const heroCard = el('heroCard');
  heroCard.className = `pop-card hero-card tone-${tone}${heroCard.classList.contains('is-shake') ? ' is-shake' : ''}`;

  const totalInc = round2((Number(app.form.primaryInc) || 0) + (Number(app.form.spouseInc) || 0));
  el('heroPersonaPill').textContent = `${app.activePersonaEmoji || '🏠'} ${app.activePersonaName || '买房人设'}`;
  el('heroPlanPill').textContent = `${app.form.price}万 · 首付${app.form.down}万 · 月薪${totalInc}万`;
  el('heroMbtiCode').textContent = conf.mbtiCode;
  el('heroMbtiName').textContent = conf.mbtiTitle;
  el('heroGradeSticker').textContent = `${conf.tier.emoji} ${conf.tier.badge}`;
  el('heroTierTitle').textContent = conf.tier.title;
  setHeroScoreDisplay(conf.score, animateScore);

  // 10-block RPG HP bar
  const hpBar = el('hpBar');
  if (!hpBar._blocks) {
    hpBar._blocks = Array.from({ length: 10 }, () => {
      const b = document.createElement('div');
      b.className = 'hp-block';
      return b;
    });
    hpBar.replaceChildren(...hpBar._blocks);
  }
  for (let i = 0; i < 10; i++) {
    hpBar._blocks[i].classList.toggle('filled', Boolean(conf.hpBlocks[i] && conf.hpBlocks[i].filled));
  }

  el('heroMbtiTag').textContent = conf.mbtiTag;
  el('heroSafeMaxTag').textContent = `安全上限 ≈ ${vm.result.safeMaxPrice}万`;

  el('roastShockCnt').textContent = conf.activeDebuffCount > 0 ? `已叠 ${conf.activeDebuffCount} 项黑天鹅` : '顺风初筛（未叠黑天鹅）';
  el('roastBody').textContent = conf.roast;
  el('roastRx').textContent = `💡 ${conf.prescription}`;

  const heroOffAlert = el('heroOffBalanceAlert');
  if (heroOffAlert) {
    heroOffAlert.hidden = !conf.offBalanceWarning;
    if (conf.offBalanceWarning) {
      heroOffAlert.textContent = `⚠️ ${conf.offBalanceWarning}`;
    }
  }

  // 3 KPI tiles
  const isPrincipal = app.form.method === 'principal';
  el('kpiPmtLbl').textContent = vm.display.hasFundOffset
    ? (isPrincipal ? '首月实掏' : '实掏月供')
    : (isPrincipal ? '首月还款' : '每月还款');
  el('kpiPmtVal').textContent = `¥${vm.display.hasFundOffset ? vm.display.effectiveMonthlyText : vm.display.monthlyText}`;
  el('kpiPmtSub').textContent = vm.display.hasFundOffset
    ? `总${vm.display.monthlyText}−公${vm.display.fundOffsetText}`
    : isPrincipal
      ? '等额本金 · 逐月降'
      : `${app.form.years}年等额本息`;

  el('kpiRemainVal').textContent = vm.display.remainingText;
  el('kpiRemainVal').className = `hero-kpi-val st-${vm.display.remainingState}`;
  el('kpiRemainSub').textContent = `底线 ${app.form.reserve}万`;

  el('kpiRunwayVal').textContent = vm.display.runwayText;
  el('kpiRunwayVal').className = `hero-kpi-val st-${vm.display.runwayState}`;

  const modified = formsDifferForArena(app.arenaBaseline, app.form);
  el('btnHeroReset').hidden = !modified;
  el('btnBuffReset').hidden = !modified;

  // Ticker
  el('eventTicker').hidden = !app.eventBanner;
  if (app.eventBanner) el('eventTickerText').textContent = app.eventBanner;

  // Black Swan Grid
  el('btnClearSwans').hidden = conf.activeDebuffCount === 0;
  const activeDebuffSet = new Set(conf.activeDebuffs || []);
  el('blackSwanGrid').replaceChildren(
    ...BLACK_SWAN_CARDS.map((card) => {
      const isOn = activeDebuffSet.has(card.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `swan-card ${isOn ? 'is-on' : ''}`;
      btn.innerHTML = `
        <div class="row-between align-center">
          <span class="card-emoji">${card.emoji}</span>
          <span class="card-state-badge ${isOn ? 'on' : ''}">${isOn ? '暴击中' : '砸一下'}</span>
        </div>
        <div class="card-name">${escapeHtml(card.title)}</div>
        <div class="card-tag">${escapeHtml(card.tag)}</div>
        <div class="card-desc">${escapeHtml(card.desc)}</div>
      `;
      btn.addEventListener('click', () => handleTapBlackSwan(card.id));
      return btn;
    })
  );

  el('collisionAlert').hidden = !vm.result.hasCollision;
  if (vm.result.hasCollision) {
    el('collisionAlert').textContent = `🚨 ${vm.display.collisionText}`;
  }

  // Buff Grid
  const decoratedBuffs = decorateBuffCards(conf.activeBuffs, app.form);
  el('buffGrid').replaceChildren(
    ...decoratedBuffs.map((card) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `buff-card ${card.active ? 'is-on' : ''}`;
      btn.innerHTML = `
        <div class="row-between align-center">
          <span class="card-emoji">${card.emoji}</span>
          <span class="buff-pill ${card.active ? 'on' : ''}">${escapeHtml(card.pill)}</span>
        </div>
        <div class="card-name">${escapeHtml(card.title)}</div>
        <div class="buff-tag">${escapeHtml(card.tag)}</div>
        <div class="card-desc">${escapeHtml(card.desc)}</div>
      `;
      btn.addEventListener('click', () => handleTapBuff(card.id));
      return btn;
    })
  );

  el('alignPopBar').hidden = !vm.display.showAlignDown;
  if (vm.display.showAlignDown) {
    el('alignPopMsg').textContent = `⚠️ ${vm.display.alignDownMsg}`;
    el('btnAlignDown').textContent = vm.display.alignDownBtn;
  }

  // 4-Dimension Meters
  el('meterList').replaceChildren(
    ...conf.meters.map((m) => {
      const item = document.createElement('div');
      item.className = 'meter-item';
      item.innerHTML = `
        <div class="row-between align-center">
          <span class="meter-name">${escapeHtml(m.label)}</span>
          <span class="meter-score">${m.val}/${m.max} · ${escapeHtml(m.hint)}</span>
        </div>
        <div class="meter-track">
          ${m.pct > 0 ? `<div class="meter-fill tone-${m.tone} ${m.pct >= 100 ? 'is-full' : ''}" style="width:${m.pct}%"></div>` : ''}
        </div>
      `;
      return item;
    })
  );

  const capBox = el('capReasonBox');
  capBox.hidden = !conf.capReason;
  if (conf.capReason) {
    capBox.textContent = `⚠️ 底线封顶：${conf.capReason}（四维原分 ${conf.rawScore} → 实得 ${conf.score}）`;
  }

  const severeBox = el('severeHintBox');
  if (severeBox) {
    severeBox.hidden = !conf.severeHint;
    if (conf.severeHint) {
      severeBox.textContent = `🧊 极端断收参考：${conf.severeHint}`;
    }
  }

  // 36-month chart & verdicts
  drawCashChart(vm.chart, conf.activeDebuffCount);
  updateScrubBar(vm.chart);

  el('verdictList').replaceChildren(
    ...vm.display.scenarioNotes.map((s, idx) => {
      const row = document.createElement('div');
      row.className = 'verdict-row';
      row.innerHTML = `
        <div class="verdict-left">
          <span class="v-dot dot-${idx}">●</span>
          <span>${escapeHtml(s.label)} · 3年后 ${escapeHtml(s.endingText)}</span>
        </div>
        <span class="v-status ${s.breachBad ? 'bad' : 'good'}">${escapeHtml(s.breachText)}</span>
      `;
      return row;
    })
  );
  el('fiveYearBox').textContent = `📌 ${vm.display.fiveYearTruth}`;

  // PK Arena
  renderPkList();

  // Off-balance-sheet risk checklist
  const offBadge = el('offBalanceBadge');
  if (offBadge) {
    offBadge.textContent = `${conf.offBalanceRiskCount} / ${OFF_BALANCE_RISK_ITEMS.length}`;
    offBadge.className = `mini-pop-btn nowrap ${conf.offBalanceRiskCount > 0 ? 'is-violet' : 'is-cream'}`;
  }
  const offGrid = el('offBalanceGrid');
  if (offGrid) {
    offGrid.replaceChildren(
      ...OFF_BALANCE_RISK_ITEMS.map((item) => {
        const checked = Boolean(app.form[item.key]);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `risk-check-card ${checked ? 'is-on' : ''}`;
        btn.setAttribute('aria-pressed', checked ? 'true' : 'false');
        btn.innerHTML = `
          <div class="row-between align-center">
            <span class="card-emoji">${item.emoji}</span>
            <span class="risk-check-pill ${checked ? 'on' : ''}">${checked ? '已勾选' : '存在'}</span>
          </div>
          <div class="card-name">${escapeHtml(item.title)}</div>
          <div class="card-desc">${escapeHtml(item.desc)}</div>
        `;
        btn.addEventListener('click', () => handleToggleOffBalanceRisk(item.key));
        return btn;
      })
    );
  }
  const offWarn = el('offBalanceWarning');
  if (offWarn) {
    offWarn.hidden = !conf.offBalanceWarning;
    if (conf.offBalanceWarning) {
      el('offBalanceWarningText').textContent = `⚠️ ${conf.offBalanceWarning}`;
    }
  }

  // AI Drawer
  el('aiInlineDrawer').hidden = !app.aiDrawerOpen;
  setInputIfUnfocused('inCurrentRent', app.form.currentRent);
  setInputIfUnfocused('inAnnualBonus', app.form.annualBonus);
}

function renderPkList() {
  const empty = el('pkEmpty');
  const list = el('pkList');
  const clearBtn = el('btnClearCompare');
  clearBtn.hidden = app.savedHouses.length === 0;
  empty.hidden = app.savedHouses.length > 0;
  list.hidden = app.savedHouses.length === 0;
  if (app.savedHouses.length === 0) return;

  list.replaceChildren(
    ...app.savedHouses.map((item, idx) => {
      const row = document.createElement('div');
      row.className = 'pk-item';
      row.innerHTML = `
        <div class="pk-score-box tone-${item.tierTone || 'yellow'}">
          <span class="pk-score-num">${item.score !== undefined ? item.score : '--'}</span>
          <span class="pk-score-unit">分</span>
        </div>
        <div class="pk-info">
          <div class="row-between align-center gap-8">
            <span class="pk-title">${escapeHtml(item.label)}</span>
            <button type="button" class="pk-del" aria-label="移除方案">✕</button>
          </div>
          <span class="pk-mbti">${escapeHtml(item.mbtiCode || '')} ${escapeHtml(item.mbtiTitle || '')} · ${escapeHtml(item.tierTitle || item.riskText || '')}</span>
          <span class="pk-nums">月供 ${escapeHtml(item.monthlyText)} · 剩 ${escapeHtml(item.remainingText)} · 撑 ${escapeHtml(item.runwayText)}</span>
        </div>
      `;
      row.querySelector('.pk-del').addEventListener('click', (e) => {
        e.stopPropagation();
        app.savedHouses.splice(idx, 1);
        saveCompareList();
        renderPkList();
        showToast('已移除对比方案');
      });
      row.addEventListener('click', () => {
        const restored = decodeShareQuery(item.query);
        if (restored) {
          app.form = normalizeForm(restored);
          syncTrackersFromForm(app.form);
          renderArena({ animateScore: true, banner: `已切回对比方案：${item.label}` });
        }
      });
      return row;
    })
  );
}

// ================================================================
// ARENA GAMEPLAY HANDLERS
// ================================================================
function handleToggleOffBalanceRisk(key) {
  app.form[key] = !app.form[key];
  renderArena({ animateScore: false });
}

function handleTapBlackSwan(cardId) {
  const meta = BLACK_SWAN_CARDS.find((c) => c.id === cardId);
  const prevActive = app.lastConf && app.lastConf.activeDebuffs ? app.lastConf.activeDebuffs : [];
  const { nextInput, turnedOn } = applyBlackSwanCard(app.form, cardId);

  const isCareerDowngrade = cardId === 'paycut' && turnedOn && prevActive.includes('layoff');
  const isEduDowngrade = cardId === 'baby' && turnedOn && prevActive.includes('twokids');
  const isDowngrade = isCareerDowngrade || isEduDowngrade;

  const curVm = app.lastVm || buildViewModel(app.form);
  const curTotalLoan = curVm && curVm.ok && curVm.result ? curVm.result.total : Math.max(0, (Number(app.form.price) || 0) - (Number(app.form.down) || 0)) * 10000;
  const curBankLoan = curVm && curVm.ok && curVm.result ? curVm.result.bank : curTotalLoan;
  const rateIneffective = cardId === 'rate' && turnedOn && (app.form.type === 'fund' || curTotalLoan <= 0 || curBankLoan <= 0);

  let banner = '';
  if (rateIneffective) {
    banner = curTotalLoan <= 0
      ? '📈 利率刺客扑空！你全款无贷款，加息伤不到你分毫'
      : app.form.type === 'fund'
        ? '📈 利率刺客扑空！你是纯公积金贷，不受商贷 LPR 上浮影响'
        : '📈 利率刺客扑空！当前贷款全在公积金内（无商贷），加息伤不到你';
  } else if (isDowngrade) {
    const prevTitle = isCareerDowngrade ? '主力裁员' : '鸡娃暴击';
    banner = `😌 压力减轻：从「${prevTitle}」降至「${meta ? meta.title : ''}」`;
  } else if (meta) {
    banner = turnedOn ? `${meta.emoji} ${meta.drama}` : `已卸下「${meta.title}」黑天鹅`;
  }

  app.form = nextInput;
  renderArena({ animateScore: true, banner, shake: turnedOn && !isDowngrade && !rateIneffective });
}

function handleTapBuff(buffId) {
  const { nextInput, note } = applyBuffCard(app.form, buffId);
  app.form = nextInput;
  syncTrackersFromForm(app.form);
  renderArena({ animateScore: true, banner: `🛡️ ${note}` });
}

function handleDrawBlindBox() {
  const drawn = drawBlindBox(app.form);
  app.form = drawn.nextInput;
  renderArena({ animateScore: true, banner: `🎲 ${drawn.headline}`, shake: true });
}

function handleClearSwans() {
  app.form = clearAllBlackSwans(app.form);
  renderArena({ animateScore: true, banner: '🧹 已清零全部黑天鹅，回到顺风局！' });
}

function handleResetArena() {
  if (!app.arenaBaseline) return;
  app.form = { ...app.arenaBaseline };
  syncTrackersFromForm(app.form);
  app.fundOffsetPresetKey = app.arenaBaselineFundKey || 'std';
  renderArena({ animateScore: true, banner: '↺ 已还原为初始方案' });
}

function handleAlignDown() {
  const vm = app.lastVm || buildViewModel(app.form);
  if (!vm || !vm.ok) return;
  if (vm.display.belowMinDown) {
    if (vm.result.safeMaxPrice > 0) {
      updatePriceKeepingRatio(vm.result.safeMaxPrice);
      app.form.down = Math.min(
        app.form.price,
        Math.max(Math.ceil(app.form.price * 0.15), Math.round(Number(app.form.cash) - Number(app.form.extra) - Number(app.form.reserve)))
      );
      syncTrackersFromForm(app.form);
      renderArena({ animateScore: true, banner: `总价已一键拉回 ${app.form.price} 万` });
    }
    return;
  }
  app.form.down = vm.result.safeMaxDown;
  syncTrackersFromForm(app.form);
  renderArena({ animateScore: true, banner: `首付已调至 ${app.form.down} 万，守住应急底线` });
}

// ================================================================
// CANVAS 2D 36-MONTH SURVIVAL CURVE (RETINA + SCRUBBABLE)
// ================================================================
const CHART_COLORS = ['#00A86B', '#FF8A00', '#FF3B5C'];

function updateScrubBar(chart) {
  if (!chart) return;
  const m = clamp(Math.round(app.scrubMonth), 0, 36);
  el('scrubMonth').textContent = m === 0 ? '买后当月' : `买后第 ${m} 月`;
  for (let i = 0; i < 3; i++) {
    const p = chart.paths[i];
    el(`scrubV${i}`).textContent = p ? `${(p.values[m] / 10000).toFixed(1)}万` : '--';
  }
}

function drawCashChart(chartData, activeDebuffCount = 0) {
  const canvas = el('cashChart');
  if (!canvas || !chartData) return;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(260, Math.round(rect.width || 480));
  const height = Math.max(180, Math.round(rect.height || 200));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const { reserve, reserveWan, minVal: lo, span, paths } = chartData;
  const padLeft = 40;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 24;
  const plotW = Math.max(10, width - padLeft - padRight);
  const plotH = Math.max(10, height - padTop - padBottom);

  const x = (i) => padLeft + (i / 36) * plotW;
  const y = (v) => padTop + plotH - ((v - lo) / span) * plotH;

  ctx.clearRect(0, 0, width, height);

  // Grid lines
  ctx.font = 'bold 10.5px -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = 'rgba(20,20,20,0.08)';
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.fillStyle = '#777777';
  for (let j = 0; j < 4; j++) {
    const v = lo + (j * span) / 3;
    const py = y(v);
    ctx.moveTo(padLeft, py);
    ctx.lineTo(width - padRight, py);
    ctx.fillText(`${(v / 10000).toFixed(0)}万`, padLeft - 5, py);
  }
  ctx.stroke();

  // Reserve dashed line
  const ry = y(reserve);
  ctx.beginPath();
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 4]);
  ctx.moveTo(padLeft, ry);
  ctx.lineTo(width - padRight, ry);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#141414';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`底线 ${reserveWan}万`, padLeft + 6, Math.max(13, ry - 4));

  // Draw order: when no debuffs active, draw stress first so normal green line stays visible on top
  const drawOrder = activeDebuffCount === 0 ? [2, 1, 0] : [2, 0, 1];
  for (let k = 0; k < drawOrder.length; k++) {
    const idx = drawOrder[k];
    const series = paths[idx];
    if (!series) continue;
    ctx.beginPath();
    ctx.strokeStyle = CHART_COLORS[idx] || series.color;
    ctx.lineWidth = idx === 0 ? 2.6 : 2.3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let i = 0; i < series.values.length; i++) {
      const px = x(i);
      const py = y(series.values[i]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    if (series.breach !== null) {
      const bx = x(series.breach);
      const by = y(series.values[series.breach]);
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,59,92,0.22)';
      ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.fillStyle = '#FF3B5C';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.arc(bx, by, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Scrub cursor
  const sm = clamp(Math.round(app.scrubMonth), 0, 36);
  const sx = x(sm);
  ctx.beginPath();
  ctx.strokeStyle = app.isScrubbing ? 'rgba(20,20,20,0.65)' : 'rgba(20,20,20,0.22)';
  ctx.lineWidth = 1.2;
  ctx.moveTo(sx, padTop);
  ctx.lineTo(sx, padTop + plotH);
  ctx.stroke();

  for (let i = 0; i < 3; i++) {
    const s = paths[i];
    if (!s) continue;
    const sy = y(s.values[sm]);
    ctx.beginPath();
    ctx.fillStyle = CHART_COLORS[i];
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.8;
    ctx.arc(sx, sy, app.isScrubbing ? 4.8 : 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // X labels
  ctx.fillStyle = '#777777';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  [0, 12, 24, 36].forEach((n) => {
    ctx.fillText(n === 0 ? '买后' : `${n}月`, x(n), height - 3);
  });
}

function bindChartScrub() {
  const canvas = el('cashChart');
  if (!canvas) return;
  let pointerId = null;

  const updateFromClientX = (clientX) => {
    const rect = app.chartRect || canvas.getBoundingClientRect();
    if (!rect.width) return;
    const padLeft = 40;
    const padRight = 14;
    const plotW = Math.max(10, rect.width - padLeft - padRight);
    const localX = clientX - rect.left;
    const ratio = clamp((localX - padLeft) / plotW, 0, 1);
    const nextM = Math.round(ratio * 36);
    if (nextM !== app.scrubMonth || !app.isScrubbing) {
      app.scrubMonth = nextM;
      if (app.lastVm && app.lastVm.ok) {
        drawCashChart(app.lastVm.chart, app.lastConf ? app.lastConf.activeDebuffCount : 0);
        updateScrubBar(app.lastVm.chart);
      }
    }
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointerId = e.pointerId;
    app.chartRect = canvas.getBoundingClientRect();
    app.isScrubbing = true;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    updateFromClientX(e.clientX);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (pointerId !== e.pointerId) return;
    updateFromClientX(e.clientX);
  });

  const end = (e) => {
    if (pointerId !== null && e.pointerId !== undefined && pointerId !== e.pointerId) return;
    pointerId = null;
    app.chartRect = null;
    app.isScrubbing = false;
    if (app.lastVm && app.lastVm.ok) {
      drawCashChart(app.lastVm.chart, app.lastConf ? app.lastConf.activeDebuffCount : 0);
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
}

// ================================================================
// HIGH-RES POSTER GENERATOR (SAME 750x1080 DESIGN AS MINIPROGRAM)
// ================================================================
function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const chars = Array.from(String(text || ''));
  let line = '';
  let curY = y;
  let lineCount = 0;
  for (let i = 0; i < chars.length; i++) {
    const testLine = line + chars[i];
    if (ctx.measureText(testLine).width > maxWidth && line.length > 0) {
      lineCount++;
      if (lineCount >= maxLines) {
        ctx.fillText(line.slice(0, -1) + '…', x, curY, maxWidth);
        return curY + lineHeight;
      }
      ctx.fillText(line, x, curY, maxWidth);
      line = chars[i];
      curY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY, maxWidth);
    curY += lineHeight;
  }
  return curY;
}

function generatePoster() {
  const { vm, conf } = ensureFullVmAndConf();
  if (!vm.ok || !conf.ok) {
    showToast('当前输入有误，无法生成海报');
    return;
  }

  const W = 750;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);

  const pal = TONE_PALETTE[conf.tier.tone] || TONE_PALETTE.yellow;
  const personaLabel = `${app.activePersonaEmoji || '🏠'} ${app.activePersonaName || '买房人设'}`;
  const fontFam = '"PingFang SC", -apple-system, "Microsoft YaHei", sans-serif';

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

  const drawBox = (x, y, w, h, fill, s = 10) => {
    ctx.fillStyle = '#141414';
    ctx.fillRect(x + s, y + s, w, h);
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 5;
    ctx.strokeRect(x, y, w, h);
  };

  ctx.fillStyle = '#141414';
  ctx.font = `900 30px ${fontFam}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`${APP_NAME} · ${personaLabel}`, 48, 44, W - 96);
  ctx.font = `700 22px ${fontFam}`;
  ctx.fillStyle = '#555555';
  ctx.fillText('home.dayai.vip · 纯本地现金流精算 · 零上传', 48, 86, W - 96);

  drawBox(44, 136, W - 88, 360, pal.bg, 12);

  ctx.fillStyle = '#141414';
  ctx.fillRect(74, 166, 360, 56);
  ctx.fillStyle = pal.badgeInk;
  ctx.font = `900 28px ${fontFam}`;
  ctx.fillText(`${conf.mbtiCode} · ${conf.mbtiTitle}`, 92, 180, 324);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(W - 256, 166, 182, 56);
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 4;
  ctx.strokeRect(W - 256, 166, 182, 56);
  ctx.fillStyle = '#141414';
  ctx.font = `900 24px ${fontFam}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(conf.tier.title, W - 256 + 91, 166 + 28, 162);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.fillStyle = pal.ink;
  ctx.font = `900 148px ${fontFam}`;
  ctx.fillText(String(conf.score), 74, 232);
  const numW = ctx.measureText(String(conf.score)).width;
  ctx.font = `900 40px ${fontFam}`;
  ctx.fillText('/ 100', 84 + numW, 326);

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
  ctx.font = `800 24px ${fontFam}`;
  ctx.fillText(`${conf.mbtiTag}  |  总价 ${vm.input.price}万 · 首付 ${vm.input.down}万`, 74, 454, W - 148);

  drawBox(44, 526, W - 88, 210, '#FFFFFF', 10);
  ctx.fillStyle = '#7B61FF';
  ctx.fillRect(70, 550, 152, 42);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 24px ${fontFam}`;
  ctx.fillText('毒舌鉴定', 94, 559);

  ctx.fillStyle = '#141414';
  ctx.font = `800 28px ${fontFam}`;
  drawWrappedText(ctx, conf.roast, 70, 610, W - 140, 40, 3);

  const isPrincipal = vm.input.method === 'principal';
  const pmtLabel = vm.display.hasFundOffset
    ? (isPrincipal ? '首月实掏' : '实掏月供')
    : (isPrincipal ? '首月还款' : '每月还款');
  const pmtSub = vm.result && vm.result.total <= 0
    ? '全款无月供'
    : vm.display.hasFundOffset
      ? `总月供¥${vm.display.monthlyText}`
      : isPrincipal
        ? '等额本金·逐月降'
        : `${vm.input.years}年 · 等额本息`;

  const kpiW = (W - 88 - 32) / 3;
  const kpis = [
    { label: pmtLabel, val: (vm.display.hasFundOffset ? vm.display.effectiveMonthlyText : vm.display.monthlyText) + '元', sub: pmtSub, bg: '#C8FF3E' },
    { label: '买后还剩', val: vm.display.remainingText, sub: `底线 ${vm.input.reserve}万`, bg: '#FFD43B' },
    { label: '断收可撑', val: vm.display.runwayText, sub: '仅付月供+刚性', bg: '#00E599' },
  ];
  for (let k = 0; k < kpis.length; k++) {
    const kx = 44 + k * (kpiW + 16);
    drawBox(kx, 766, kpiW, 148, kpis[k].bg, 8);
    ctx.fillStyle = '#141414';
    ctx.font = `700 23px ${fontFam}`;
    ctx.fillText(kpis[k].label, kx + 18, 784, kpiW - 36);
    ctx.font = `900 32px ${fontFam}`;
    ctx.fillText(kpis[k].val, kx + 18, 824, kpiW - 36);
    ctx.fillStyle = '#333333';
    ctx.font = `700 20px ${fontFam}`;
    ctx.fillText(kpis[k].sub, kx + 18, 872, kpiW - 36);
  }

  drawBox(44, 944, W - 88, 92, '#141414', 6);
  ctx.fillStyle = '#C8FF3E';
  ctx.font = `900 24px ${fontFam}`;
  const shockLabel = conf.activeDebuffCount > 0
    ? `已叠加 ${conf.activeDebuffCount} 张黑天鹅考验 · 买房底气测算 · home.dayai.vip`
    : '买房底气测算 · 纯本地现金流精算 · home.dayai.vip';
  ctx.fillText(shockLabel, 68, 976, W - 136);

  const dataUrl = canvas.toDataURL('image/png');
  el('posterPreviewImg').src = dataUrl;
  const dl = el('btnDownloadPoster');
  dl.href = dataUrl;
  dl.download = `买房底气测算-${conf.score}分-${conf.mbtiCode}.png`;
  el('posterModal').hidden = false;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ================================================================
// EVENT BINDINGS
// ================================================================
function bindEvents() {
  // Navigation
  el('btnBackToLobby').addEventListener('click', () => setStage('lobby'));
  el('btnGoSetup').addEventListener('click', () => setStage('setup'));
  el('btnArenaGoLobby').addEventListener('click', () => setStage('lobby'));
  el('btnSharedOwn').addEventListener('click', () => {
    app.isSharedView = false;
    setStage('lobby');
  });

  // Setup persona name
  el('btnToggleEditName').addEventListener('click', () => {
    app.editingPersonaName = !app.editingPersonaName;
    renderSetup();
    if (app.editingPersonaName) el('inPersonaName').focus();
  });
  el('inPersonaName').addEventListener('input', (e) => {
    app.activePersonaName = e.target.value;
    el('setupPersonaName').textContent = app.activePersonaName || '我的买房人设';
    el('launchBtnTxt').textContent = `🔥 测算【${app.activePersonaName || '我的方案'}】的底气 →`;
  });

  // Budget inline helper
  el('btnToggleBudgetHelper').addEventListener('click', () => {
    app.budgetHelperOpen = !app.budgetHelperOpen;
    renderSetup();
  });
  el('btnApplyBudget').addEventListener('click', () => {
    if (!app.lastBudget || !app.lastBudget.feasible) return;
    app.form.price = app.lastBudget.safeMaxPrice;
    app.form.down = app.lastBudget.maxSafeDown;
    syncTrackersFromForm(app.form);
    app.budgetHelperOpen = false;
    renderSetup();
    showToast(`已填入 ${app.lastBudget.safeMaxPrice} 万安全预算`);
  });

  // Steppers
  document.querySelectorAll('[data-step-field]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const field = btn.dataset.stepField;
      const delta = Number(btn.dataset.stepDelta) || 0;
      if (field === 'price') {
        updatePriceKeepingRatio((Number(app.form.price) || 0) + delta);
      } else if (field === 'down') {
        app.form.lockReserveToDown = false;
        app.form.down = Math.min(Number(app.form.price) || 0, Math.max(0, (Number(app.form.down) || 0) + delta));
        syncTrackersFromForm(app.form);
      }
      renderSetup();
    });
  });

  // Setup numeric inputs
  el('inPrice').addEventListener('input', (e) => {
    const raw = e.target.value;
    if (raw === '') {
      app.form.price = '';
    } else {
      const p = Number(raw);
      if (Number.isFinite(p) && p > 0) updatePriceKeepingRatio(p);
      else app.form.price = raw;
    }
    renderSetup();
  });
  el('inDown').addEventListener('input', (e) => {
    const raw = e.target.value;
    app.form.lockReserveToDown = false;
    app.form.down = raw === '' ? '' : Math.max(0, Number(raw));
    syncTrackersFromForm(app.form);
    renderSetup();
  });

  const directFields = [
    ['inCash', 'cash'],
    ['inExtra', 'extra'],
    ['inReserve', 'reserve'],
    ['inYears', 'years'],
    ['inBankRate', 'bankRate'],
    ['inFundRate', 'fundRate'],
    ['inFund', 'fund'],
    ['inPrimaryInc', 'primaryInc'],
    ['inSpouseInc', 'spouseInc'],
    ['inMandatory', 'mandatory'],
    ['inFlex', 'flex'],
  ];
  directFields.forEach(([id, key]) => {
    el(id).addEventListener('input', (e) => {
      const raw = e.target.value;
      app.form[key] = raw === '' ? '' : Number(raw);
      if (key === 'primaryInc' || key === 'spouseInc') {
        app.isDualEarner = (Number(app.form.spouseInc) || 0) > 0;
      }
      renderSetup();
    });
  });

  el('inTotalIncome').addEventListener('input', (e) => {
    setTotalIncome(e.target.value);
    renderSetup();
  });
  el('inTotalExpenses').addEventListener('input', (e) => {
    setTotalExpenses(e.target.value);
    renderSetup();
  });
  el('inFundOffsetYuan').addEventListener('input', (e) => {
    const yuan = Math.max(0, Number(e.target.value) || 0);
    app.form.fundOffset = round2(yuan / 10000);
    app.fundOffsetPresetKey = yuan <= 0 ? 'none' : 'custom';
    renderSetup();
  });

  // Earner mode toggle
  el('btnEarnerSingle').addEventListener('click', () => {
    const total = round2((Number(app.form.primaryInc) || 0) + (Number(app.form.spouseInc) || 0));
    app.isDualEarner = false;
    app.form.primaryInc = total;
    app.form.spouseInc = 0;
    if (app.fundOffsetPresetKey !== 'custom') {
      const presets = estimateFundOffsetPresets(app.form);
      const hit = presets.find((p) => p.key === app.fundOffsetPresetKey);
      if (hit) app.form.fundOffset = hit.val;
    }
    renderSetup();
  });
  el('btnEarnerDual').addEventListener('click', () => {
    const total = round2((Number(app.form.primaryInc) || 0) + (Number(app.form.spouseInc) || 0));
    app.isDualEarner = true;
    if ((Number(app.form.spouseInc) || 0) <= 0 && total > 0) {
      app.form.primaryInc = round2(total * 0.6);
      app.form.spouseInc = round2(Math.max(0, total - app.form.primaryInc));
    }
    if (app.fundOffsetPresetKey !== 'custom') {
      const presets = estimateFundOffsetPresets(app.form);
      const hit = presets.find((p) => p.key === app.fundOffsetPresetKey);
      if (hit) app.form.fundOffset = hit.val;
    }
    renderSetup();
  });

  // Lock reserve
  el('btnLockReserve').addEventListener('click', () => {
    app.form.lockReserveToDown = !app.form.lockReserveToDown;
    renderSetup();
    showToast(app.form.lockReserveToDown ? '已开启护底线联动首付' : '已关闭护底线联动');
  });

  // Advanced toggle
  const toggleAdv = () => {
    app.advancedOpen = !app.advancedOpen;
    renderSetup();
  };
  el('btnToggleAdvanced').addEventListener('click', toggleAdv);
  el('btnToggleAdvanced').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleAdv();
    }
  });

  // Setup bottom bar
  el('btnSaveSetupPersona').addEventListener('click', saveCurrentAsPersona);
  el('btnStartMeasure').addEventListener('click', enterArenaFromCurrent);

  // Arena gameplay buttons
  el('btnHeroBlindBox').addEventListener('click', handleDrawBlindBox);
  el('btnDeckBlindBox').addEventListener('click', handleDrawBlindBox);
  el('btnClearSwans').addEventListener('click', handleClearSwans);
  el('btnHeroReset').addEventListener('click', handleResetArena);
  el('btnBuffReset').addEventListener('click', handleResetArena);
  el('btnHeroSave').addEventListener('click', saveCurrentAsPersona);
  el('btnAlignDown').addEventListener('click', handleAlignDown);

  // PK Compare
  el('btnSaveCompare').addEventListener('click', () => {
    const { vm, conf } = ensureFullVmAndConf();
    if (!vm.ok || !conf.ok) return;
    if (app.savedHouses.length >= 3) {
      showToast('擂台最多存 3 套方案，请先移除一套');
      return;
    }
    const snap = buildCompareSnapshot(app.form, vm, `${app.activePersonaName} · ${app.form.price}万`);
    if (!snap) return;
    snap.score = conf.score;
    snap.tierTone = conf.tier.tone;
    snap.tierTitle = conf.tier.title;
    snap.mbtiCode = conf.mbtiCode;
    snap.mbtiTitle = conf.mbtiTitle;
    app.savedHouses.push(snap);
    app.savedHouses.sort((a, b) => (b.score || 0) - (a.score || 0));
    saveCompareList();
    renderPkList();
    showToast(`已存进擂台：${conf.score}分`);
  });
  el('btnClearCompare').addEventListener('click', () => {
    app.savedHouses = [];
    saveCompareList();
    renderPkList();
    showToast('已清空 PK 擂台');
  });

  // Share, Poster & AI
  el('btnGeneratePoster').addEventListener('click', generatePoster);
  el('btnClosePoster').addEventListener('click', () => { el('posterModal').hidden = true; });
  el('posterBackdrop').addEventListener('click', () => { el('posterModal').hidden = true; });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el('posterModal').hidden) {
      el('posterModal').hidden = true;
    }
  });

  el('btnShareLink').addEventListener('click', () => {
    const url = `${window.location.origin}${window.location.pathname}?${encodeShareQuery(app.form)}`;
    copyText(url, '已复制战局链接，发给伴侣点开即测同款');
  });
  el('btnCopySummary').addEventListener('click', () => {
    const { vm } = ensureFullVmAndConf();
    copyText(buildSummaryText(app.form, vm, { platform: 'web' }), '已复制买房底气战报');
  });
  el('btnToggleAiDrawer').addEventListener('click', () => {
    app.aiDrawerOpen = !app.aiDrawerOpen;
    el('aiInlineDrawer').hidden = !app.aiDrawerOpen;
  });
  const btnJumpToAi = el('btnJumpToAi');
  if (btnJumpToAi) {
    btnJumpToAi.addEventListener('click', () => {
      app.aiDrawerOpen = true;
      el('aiInlineDrawer').hidden = false;
      el('aiInlineDrawer').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
  el('inCurrentRent').addEventListener('input', (e) => { app.form.currentRent = e.target.value; });
  el('inAnnualBonus').addEventListener('input', (e) => { app.form.annualBonus = e.target.value; });
  el('btnCopyAiPrompt').addEventListener('click', () => {
    const { vm } = ensureFullVmAndConf();
    copyText(buildAiSkillPrompt(app.form, vm, { platform: 'web' }), '已复制完整数据 + AI 深度问诊提示词');
  });

  bindChartScrub();
  window.addEventListener('resize', () => {
    if (app.stage === 'arena' && app.lastVm && app.lastVm.ok) {
      drawCashChart(app.lastVm.chart, app.lastConf ? app.lastConf.activeDebuffCount : 0);
    }
  }, { passive: true });
}

// ================================================================
// BOOTSTRAP
// ================================================================
loadStorage();
initStaticSetupChips();
bindEvents();

const shared = decodeShareQuery(window.location.search);
if (shared) {
  app.isSharedView = true;
  app.activePersonaName = '好友的买房方案';
  app.activePersonaEmoji = '🎯';
  app.activePersonaVibe = '来自好友分享的战局';
  app.form = normalizeForm(shared);
  syncTrackersFromForm(app.form);
  enterArenaFromCurrent();
} else {
  setStage('lobby');
}

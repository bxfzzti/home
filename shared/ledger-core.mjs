export const APP_NAME = '买房底气测算';
export const MIN_DOWN_RATIO = 0.15;

export const DEFAULT_INPUT = Object.freeze({
  price: 300,
  down: 100,
  years: 30,
  bankRate: 3.1,
  fundRate: 2.6,
  fund: 80,
  type: 'mixed',
  method: 'annuity',
  cash: 150,
  extra: 26,
  fees: 6,
  renovation: 20,
  primaryInc: 1.6,
  spouseInc: 0.9,
  fundOffset: 0,
  income: 2.5,
  mandatory: 0.7,
  flex: 0.3,
  expenses: 1,
  reserve: 20,
  drop: 40,
  lockReserveToDown: false,
  careerOn: true,
  careerMode: 'drop40', // 'drop40' | 'drop60' | 'spouse0' | 'primary0'
  careerMonth: 1,
  eduOn: false,
  eduTier: 0.35,
  eduKids: 1,
  eduMonth: 1,
  oneOffOn: false,
  oneOffAmt: 10,
  oneOffMonth: 12,
  rateOn: false,
  rateHike: 0.5,
  rateMonth: 1,
  currentRent: '',
  annualBonus: '',
  riskOtherDebts: false,
  riskVolatileCash: false,
  riskSwapOldHome: false,
  riskRolloverDebt: false,
});

export const LOAN_TYPES = Object.freeze([
  { value: 'mixed', label: '组合贷' },
  { value: 'bank', label: '商贷' },
  { value: 'fund', label: '公积金' },
]);

export const REPAY_METHODS = Object.freeze([
  { value: 'annuity', label: '等额本息' },
  { value: 'principal', label: '等额本金' },
]);

export const FIELD_LABELS = Object.freeze({
  price: '房屋总价（万元）',
  down: '首付金额（万元）',
  cash: '手头可用现金（万元）',
  extra: '税费与装修家具（万元）',
  fund: '公积金贷款（万元）',
  bankRate: '商贷年利率（%）',
  fundRate: '公积金年利率（%）',
  years: '贷款年限（年）',
  primaryInc: '主收入（税后万元/月）',
  spouseInc: '伴侣/其他月收入（万元/月）',
  fundOffset: '每月公积金冲还贷（万元/月）',
  mandatory: '固定月支出（万元/月）',
  flex: '日常浮动支出（万元/月）',
  reserve: '应急现金底线（万元）',
});

export const SCENARIO_COLORS = Object.freeze(['#2997ff', '#ffba71', '#bc82f3']);

const SHARE_KEYS = [
  'price',
  'down',
  'years',
  'bankRate',
  'fundRate',
  'fund',
  'type',
  'method',
  'cash',
  'extra',
  'primaryInc',
  'spouseInc',
  'fundOffset',
  'mandatory',
  'flex',
  'reserve',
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
  'riskOtherDebts',
  'riskVolatileCash',
  'riskSwapOldHome',
  'riskRolloverDebt',
];

const BOOL_KEYS = new Set([
  'lockReserveToDown',
  'careerOn',
  'eduOn',
  'oneOffOn',
  'rateOn',
  'riskOtherDebts',
  'riskVolatileCash',
  'riskSwapOldHome',
  'riskRolloverDebt',
]);

function addCommas(intPart) {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatYuan(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num);
  const sign = rounded < 0 ? '-' : '';
  return sign + addCommas(String(Math.abs(rounded)));
}

export function formatWan(n, digits = 1) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0 万';
  const wan = num / 10000;
  const fixed = Math.abs(wan)
    .toFixed(digits)
    .replace(/\.0+$/, '')
    .replace(/(\.\d)0+$/, '$1');
  const parts = fixed.split('.');
  const formatted = addCommas(parts[0]) + (parts[1] ? '.' + parts[1] : '');
  const sign = wan < 0 && formatted !== '0' ? '-' : '';
  return sign + formatted + ' 万';
}

export function number(value, label, max = 1e10) {
  if (value === '' || value === null || value === undefined || typeof value === 'boolean') {
    throw Error('请填写' + label);
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) {
    throw Error(label + '超出有效范围');
  }
  return n;
}

export function loan(principal, rate, years, method = 'annuity') {
  principal = number(principal, '贷款');
  rate = number(rate, '利率', 100) / 100 / 12;
  const months = number(years, '年限', 50) * 12;
  if (!Number.isInteger(months) || months < 1) {
    throw Error('贷款期限须为1至600个整月');
  }
  if (method !== 'annuity' && method !== 'principal') {
    throw Error('还款方式无效');
  }
  const payment =
    rate === 0
      ? principal / months
      : (principal * rate) / -Math.expm1(-months * Math.log1p(rate));
  let balance = principal;
  let interest = 0;
  const payments = Array.from({ length: months }, (_, i) => {
    const fee = balance * rate;
    const capital =
      i === months - 1
        ? balance
        : Math.min(balance, method === 'principal' ? principal / months : payment - fee);
    balance = Math.max(0, balance - capital);
    interest += fee;
    return { payment: capital + fee, interest: fee, principal: capital, balance };
  });
  return { payments, interest };
}

function toBool(v, fallback = false) {
  if (typeof v === 'boolean') return v;
  if (v === '1' || v === 'true' || v === 1) return true;
  if (v === '0' || v === 'false' || v === 0) return false;
  return fallback;
}

export function normalizeInput(raw = {}) {
  const p = { ...DEFAULT_INPUT, ...raw };

  if (raw.extra === undefined && (raw.fees !== undefined || raw.renovation !== undefined)) {
    p.extra = (Number(raw.fees !== undefined ? raw.fees : p.fees) || 0) + (Number(raw.renovation !== undefined ? raw.renovation : p.renovation) || 0);
  }
  if (raw.primaryInc === undefined && raw.spouseInc === undefined && raw.income !== undefined) {
    p.primaryInc = Number(raw.income) || 0;
    p.spouseInc = 0;
  }
  if (raw.mandatory === undefined && raw.flex === undefined && raw.expenses !== undefined) {
    p.mandatory = Number(raw.expenses) || 0;
    p.flex = 0;
  }

  for (const k of BOOL_KEYS) {
    p[k] = toBool(p[k], DEFAULT_INPUT[k]);
  }

  const priceNum = Number(p.price);
  const downNum = Number(p.down);
  const cashNum = Number(p.cash);
  const extraNum = Number(p.extra);
  const reserveNum = Number(p.reserve);

  if (
    p.lockReserveToDown &&
    p.price !== '' &&
    p.down !== '' &&
    p.cash !== '' &&
    Number.isFinite(priceNum) &&
    priceNum > 0 &&
    Number.isFinite(downNum) &&
    Number.isFinite(cashNum)
  ) {
    const minDown = Math.ceil(priceNum * MIN_DOWN_RATIO);
    const rawSafeMax = Math.round(
      cashNum - (Number.isFinite(extraNum) ? extraNum : 0) - (Number.isFinite(reserveNum) ? reserveNum : 0)
    );
    const clampedDown = Math.min(priceNum, Math.max(minDown, rawSafeMax));
    if (downNum > clampedDown) {
      p.down = clampedDown;
    }
  }

  p.income = Number(((Number(p.primaryInc) || 0) + (Number(p.spouseInc) || 0)).toFixed(2));
  p.expenses = Number(((Number(p.mandatory) || 0) + (Number(p.flex) || 0)).toFixed(2));
  return p;
}

// Backwards-compatible deterministic calculate()
export function calculate(input) {
  const names = {
    price: '房屋总价',
    cash: '手头可用现金',
    down: '首付金额',
    fees: '交易税费',
    renovation: '装修家具家电',
    fund: '公积金贷款',
    bankRate: '商贷利率',
    fundRate: '公积金利率',
    years: '贷款年限',
    income: '税后月收入',
    expenses: '其他月支出',
    reserve: '现金底线',
    drop: '收入降幅',
  };
  const p = {};
  for (const k of Object.keys(names)) {
    p[k] = number(input[k], names[k]);
  }
  if (p.price <= 0) throw Error('房屋总价须大于0');
  if (p.down > p.price) throw Error('首付不能超过房屋总价');
  if (p.drop > 100) throw Error('收入降幅须在0%至100%之间');
  const total = p.price - p.down;
  if (p.fund > total) {
    throw Error('公积金贷款不能超过贷款总额；请调整贷款金额或首付');
  }
  const fund = loan(p.fund * 10000, p.fundRate, p.years, input.method);
  const bank = loan((total - p.fund) * 10000, p.bankRate, p.years, input.method);
  const payments = bank.payments.map((x, i) => x.payment + fund.payments[i].payment);
  const remaining = (p.cash - p.down - p.fees - p.renovation) * 10000;
  const horizon = 36;
  const paths = [0, p.drop, 100].map((drop) => {
    let cash = remaining;
    const values = [cash];
    let breach = cash < p.reserve * 10000 ? 0 : null;
    for (let i = 0; i < horizon; i++) {
      cash += (p.income * (1 - drop / 100) - p.expenses) * 10000 - (payments[i] || 0);
      values.push(cash);
      if (breach === null && cash < p.reserve * 10000) breach = i + 1;
    }
    return { drop, values, breach, ending: cash };
  });
  return {
    remaining,
    total: total * 10000,
    bank: (total - p.fund) * 10000,
    first: payments[0],
    last: payments[payments.length - 1],
    interest: fund.interest + bank.interest,
    monthlyNet: (p.income - p.expenses) * 10000 - payments[0],
    paths,
    payments,
  };
}

function firstPaymentForLoan(principal, ratePct, years, method) {
  if (principal <= 0) return 0;
  const months = years * 12;
  const r = ratePct / 100 / 12;
  if (r === 0) return principal / months;
  if (method === 'principal') return principal * (1 / months + r);
  return (principal * r) / -Math.expm1(-months * Math.log1p(r));
}

function loanSummary(principal, ratePct, years, method = 'annuity') {
  principal = number(principal, '贷款');
  const rate = number(ratePct, '利率', 100) / 100 / 12;
  const months = number(years, '年限', 50) * 12;
  if (!Number.isInteger(months) || months < 1) {
    throw Error('贷款期限须为1至600个整月');
  }
  if (method !== 'annuity' && method !== 'principal') {
    throw Error('还款方式无效');
  }
  if (principal === 0) {
    return { first: 0, last: 0, interest: 0, principal5y: 0, monthlyDecay: 0, months };
  }
  const m5 = Math.min(60, months);
  if (rate === 0) {
    const pmt = principal / months;
    return { first: pmt, last: pmt, interest: 0, principal5y: pmt * m5, monthlyDecay: 0, months };
  }
  if (method === 'principal') {
    const cap = principal / months;
    const first = cap + principal * rate;
    const last = cap + cap * rate;
    const interest = ((months + 1) / 2) * principal * rate;
    return { first, last, interest, principal5y: cap * m5, monthlyDecay: cap * rate, months };
  }
  const log1pR = Math.log1p(rate);
  const first = (principal * rate) / -Math.expm1(-months * log1pR);
  const interest = first * months - principal;
  const principal5y =
    m5 >= months
      ? principal
      : principal * (Math.expm1(m5 * log1pR) / Math.expm1(months * log1pR));
  return { first, last: first, interest, principal5y, monthlyDecay: 0, months };
}

export function estimateSafeMaxPrice({
  cash,
  extra,
  reserve,
  totalInc,
  expenses,
  fundOffset,
  type,
  method,
  years,
  bankRate,
  fundRate,
  fundQuota,
}) {
  const incomeCap = Math.max(0, totalInc * 10000 * 0.35);
  const hasExpenses = expenses !== undefined && expenses !== null && expenses !== '' && Number.isFinite(Number(expenses));
  const surplusCap = hasExpenses ? Math.max(0, (totalInc - Math.max(0, Number(expenses))) * 10000) : incomeCap;
  const maxPmtAllowed = Math.min(incomeCap, surplusCap);
  const safeFundQuota = Number.isFinite(Number(fundQuota)) ? Math.max(0, Number(fundQuota)) : 80;
  const fixedExtra = Math.max(0, Number(extra) || 0);
  const availForDown = cash - fixedExtra - reserve;
  if (!Number.isFinite(availForDown) || availForDown < 10 * MIN_DOWN_RATIO) return 0;

  const grossPmtCap = Math.max(0, maxPmtAllowed + (Number(fundOffset) || 0) * 10000);
  const safeYears = number(years, '年限', 50);
  const safeBankRate = number(bankRate, '利率', 100);
  const safeFundRate = number(fundRate, '利率', 100);
  const safeMethod = method === 'principal' ? 'principal' : 'annuity';

  let maxLoanWan;
  if (type === 'bank') {
    const kb = firstPaymentForLoan(10000, safeBankRate, safeYears, safeMethod);
    maxLoanWan = kb > 0 ? grossPmtCap / kb : 2000;
  } else if (type === 'fund') {
    const kf = firstPaymentForLoan(10000, safeFundRate, safeYears, safeMethod);
    maxLoanWan = kf > 0 ? grossPmtCap / kf : 2000;
  } else {
    const kf = firstPaymentForLoan(10000, safeFundRate, safeYears, safeMethod);
    const kb = firstPaymentForLoan(10000, safeBankRate, safeYears, safeMethod);
    const maxFundPmt = safeFundQuota * kf;
    if (grossPmtCap <= maxFundPmt) {
      maxLoanWan = kf > 0 ? grossPmtCap / kf : safeFundQuota;
    } else {
      maxLoanWan = safeFundQuota + (kb > 0 ? (grossPmtCap - maxFundPmt) / kb : 2000);
    }
  }

  const maxPriceByDown = availForDown / MIN_DOWN_RATIO;
  const maxPriceByIncome = availForDown + maxLoanWan;
  const rawMax = Math.min(2000, maxPriceByDown, maxPriceByIncome);
  if (!Number.isFinite(rawMax) || rawMax < 10) return 0;
  return Math.floor(rawMax / 5) * 5;
}

export function buildBudgetGuide(rawInput) {
  const input = normalizeInput(rawInput);
  const cash = Math.max(0, Number(input.cash) || 0);
  const extra = Math.max(0, Number(input.extra) || 0);
  const reserve = Math.max(0, Number(input.reserve) || 0);
  const totalInc = Math.max(0, Number(input.income) || 0);
  const expenses = Math.max(0, Number(input.expenses) || 0);
  const fundOffset = Math.max(0, Number(input.fundOffset) || 0);

  const rawFundQuota = Number(input.fund);
  const fundQuota = input.fund !== '' && Number.isFinite(rawFundQuota) ? Math.max(0, rawFundQuota) : 80;
  const rawYears = Number(input.years);
  const safeYears =
    input.years !== '' && Number.isFinite(rawYears) && rawYears >= 1 && rawYears <= 50 && Number.isInteger(rawYears * 12)
      ? rawYears
      : 30;
  const rawBankRate = Number(input.bankRate);
  const safeBankRate =
    input.bankRate !== '' && Number.isFinite(rawBankRate) && rawBankRate >= 0 && rawBankRate <= 100
      ? rawBankRate
      : 3.1;
  const rawFundRate = Number(input.fundRate);
  const safeFundRate =
    input.fundRate !== '' && Number.isFinite(rawFundRate) && rawFundRate >= 0 && rawFundRate <= 100
      ? rawFundRate
      : 2.6;

  const safeMaxPrice = estimateSafeMaxPrice({
    cash,
    extra,
    reserve,
    totalInc,
    expenses,
    fundOffset,
    type: input.type,
    method: input.method,
    years: safeYears,
    bankRate: safeBankRate,
    fundRate: safeFundRate,
    fundQuota,
  });

  const minDown = safeMaxPrice > 0 ? Math.ceil(safeMaxPrice * MIN_DOWN_RATIO) : 0;
  const maxSafeDown = safeMaxPrice > 0 ? Math.max(minDown, Math.min(safeMaxPrice, Math.round(cash - extra - reserve))) : 0;
  const maxSustainablePmt = Math.max(0, Math.round((totalInc - expenses) * 10000));
  const monthlyCap = Math.round(Math.min(totalInc * 10000 * 0.35, maxSustainablePmt));

  return {
    safeMaxPrice,
    estExtra: extra,
    minDown,
    maxSafeDown,
    monthlyCap,
    monthlyCapText: formatYuan(monthlyCap),
    maxSustainablePmtText: formatYuan(maxSustainablePmt),
    downRangeText: safeMaxPrice > 0 ? `${minDown} 万（15%）— ${maxSafeDown} 万` : '暂不足 15% 首付',
    feasible: safeMaxPrice >= 30,
  };
}

export function buildViewModel(rawInput) {
  const input = normalizeInput(rawInput);
  try {
    const price = number(input.price, '房屋总价');
    const down = number(input.down, '首付金额');
    const years = number(input.years, '贷款年限', 50);
    const bankRate =
      input.type === 'fund'
        ? input.bankRate === '' || input.bankRate === null || input.bankRate === undefined
          ? 0
          : number(input.bankRate, '商贷利率', 100)
        : number(input.bankRate, '商贷利率', 100);
    const fundRate =
      input.type === 'bank'
        ? input.fundRate === '' || input.fundRate === null || input.fundRate === undefined
          ? 0
          : number(input.fundRate, '公积金利率', 100)
        : number(input.fundRate, '公积金利率', 100);
    const cash = number(input.cash, '手头可用现金');
    const extra = number(input.extra, '税费与装修');
    const primaryInc = number(input.primaryInc, '主收入');
    const spouseInc = number(input.spouseInc, '伴侣/其他月收入');
    const fundOffset = number(input.fundOffset !== undefined ? input.fundOffset : 0, '每月公积金冲还贷');
    const mandatory = number(input.mandatory, '固定月支出');
    const flex = number(input.flex, '日常浮动支出');
    const reserve = number(input.reserve, '应急现金底线');

    if (price <= 0) throw Error('房屋总价须大于 0');
    if (down > price) throw Error('首付金额不能超过房屋总价');

    const totalLoan = Math.max(0, price - down);
    const fundQuota =
      input.type === 'mixed'
        ? number(input.fund, '公积金贷款')
        : Number.isFinite(Number(input.fund))
          ? Math.max(0, Number(input.fund))
          : 80;
    const fundLoan =
      input.type === 'bank'
        ? 0
        : input.type === 'fund'
          ? totalLoan
          : Math.min(totalLoan, fundQuota);
    const bankLoan = totalLoan - fundLoan;

    const effectiveFundRate = input.type === 'bank' ? 0 : fundRate;
    const effectiveBankRate = input.type === 'fund' ? 0 : bankRate;
    const fundRes = loanSummary(fundLoan * 10000, effectiveFundRate, years, input.method);
    const bankRes = loanSummary(bankLoan * 10000, effectiveBankRate, years, input.method);
    const totalMonths = bankRes.months;
    const firstPmt = fundRes.first + bankRes.first;
    const lastPmt = fundRes.last + bankRes.last;
    const monthlyDecay = fundRes.monthlyDecay + bankRes.monthlyDecay;
    const interest = fundRes.interest + bankRes.interest;

    // 5-year early-exit truth (O(1) closed-form, zero extra inputs)
    const principalPaid5y = fundRes.principal5y + bankRes.principal5y;
    const remainingDebt5y = Math.max(0, totalLoan * 10000 - principalPaid5y);
    const fiveYearTruth =
      totalLoan <= 0
        ? '全款购房，无贷款余额。'
        : years <= 5
          ? `贷款期限 ${years} 年，5 年内本金已全部还清。`
          : `若 5 年后换房卖房，届时仍欠银行约 ${formatWan(remainingDebt5y)}（前 5 年仅还本金 ${formatWan(principalPaid5y)}）`;

    const fundOffsetYuan = fundOffset * 10000;
    const effectiveFirstPmt = Math.max(0, firstPmt - fundOffsetYuan);

    const altMethod = input.method === 'annuity' ? 'principal' : 'annuity';
    const altFirst =
      firstPaymentForLoan(fundLoan * 10000, effectiveFundRate, years, altMethod) +
      firstPaymentForLoan(bankLoan * 10000, effectiveBankRate, years, altMethod);

    const remaining = (cash - down - extra) * 10000;
    const totalInc = primaryInc + spouseInc;
    const eduTier = Number(input.eduTier) || 0.35;
    const eduKids = Math.max(1, Math.round(Number(input.eduKids) || 1));
    const eduMonth = Math.max(1, Math.round(Number(input.eduMonth) || 1));
    const eduMonthly = eduTier * eduKids;

    const mandatoryMonthly = mandatory * 10000 + firstPmt;
    const normalOutOfPocketMonthly = (mandatory + flex) * 10000 + effectiveFirstPmt;
    const monthlySurplus = totalInc * 10000 - normalOutOfPocketMonthly;
    const runwayMonths =
      remaining <= 0 ? 0 : mandatoryMonthly > 0 ? Math.max(0, remaining / mandatoryMonthly) : 99;
    const highIncDep = totalInc > 0 ? Math.round((Math.max(primaryInc, spouseInc) / totalInc) * 100) : 0;
    const pmtShare =
      effectiveFirstPmt <= 0
        ? 0
        : totalInc > 0
          ? Math.round((effectiveFirstPmt / (totalInc * 10000)) * 100)
          : 100;
    const reserveYuan = reserve * 10000;

    const minDown = Math.ceil(price * MIN_DOWN_RATIO);
    const rawSafeMaxDown = Math.round(cash - extra - reserve);
    const belowMinDown = rawSafeMaxDown < minDown;
    const safeMaxDown = Math.max(0, Math.min(price, rawSafeMaxDown));
    const overSafeDown = Math.max(0, Math.round(down - safeMaxDown));

    const safeMaxPrice = estimateSafeMaxPrice({
      cash,
      extra,
      reserve,
      totalInc,
      expenses: mandatory + flex,
      fundOffset,
      type: input.type,
      method: input.method,
      years,
      bankRate: effectiveBankRate,
      fundRate: effectiveFundRate,
      fundQuota,
    });

    const careerMonth = Math.max(1, Math.round(Number(input.careerMonth) || 1));
    const oneOffAmt = Math.max(0, Number(input.oneOffAmt) || 10);
    const oneOffMonth = Math.max(1, Math.round(Number(input.oneOffMonth) || 12));
    const rateHike = Math.max(0, Number(input.rateHike) || 0.5);
    const rateMonth = Number(input.rateMonth) === 12 ? 12 : 1;

    let hikeFirstPmt = firstPmt;
    let hikeMonthlyDecay = monthlyDecay;
    let rateExtraInterest = 0;
    if (input.rateOn && bankLoan > 0 && input.type !== 'fund' && rateHike > 0) {
      const bHike = loanSummary(bankLoan * 10000, bankRate + rateHike, years, input.method);
      hikeFirstPmt = fundRes.first + bHike.first;
      hikeMonthlyDecay = fundRes.monthlyDecay + bHike.monthlyDecay;
      rateExtraInterest = Math.max(0, bHike.interest - bankRes.interest);
    }

    const effectiveCareerMode =
      input.careerMode === 'spouse0' && spouseInc <= 0 ? 'primary0' : input.careerMode;

    function simPath(kind) {
      let c = remaining;
      const values = new Array(37);
      values[0] = c;
      let breach = c < reserveYuan ? 0 : null;
      for (let m = 1; m <= 36; m++) {
        let inc = totalInc;
        let spend = mandatory + flex;
        let pmt = m <= totalMonths ? firstPmt - (m - 1) * monthlyDecay : 0;
        let offsetYuan = fundOffsetYuan;
        let oneOff = 0;

        if (kind === 'STRESS') {
          if (input.careerOn && m >= careerMonth) {
            if (effectiveCareerMode === 'drop40') inc -= primaryInc * 0.4;
            else if (effectiveCareerMode === 'drop60') inc -= primaryInc * 0.6;
            else if (effectiveCareerMode === 'spouse0') inc -= spouseInc;
            else if (effectiveCareerMode === 'primary0') inc -= primaryInc;
          }
          inc = Math.max(0, inc);
          const incRatio = totalInc > 0 ? inc / totalInc : 0;
          offsetYuan = fundOffsetYuan * incRatio;
          if (input.eduOn && m >= eduMonth) spend += eduMonthly;
          if (input.rateOn && m >= rateMonth) {
            pmt = m <= totalMonths ? hikeFirstPmt - (m - 1) * hikeMonthlyDecay : 0;
          }
          if (input.oneOffOn && m === oneOffMonth) oneOff = oneOffAmt * 10000;
        } else if (kind === 'SEVERE') {
          inc = 0;
          offsetYuan = 0;
          spend = mandatory + (input.eduOn && m >= eduMonth ? eduMonthly : 0);
          if (input.rateOn && m >= rateMonth) {
            pmt = m <= totalMonths ? hikeFirstPmt - (m - 1) * hikeMonthlyDecay : 0;
          }
          if (input.oneOffOn && m === oneOffMonth) oneOff = oneOffAmt * 10000;
        }

        const outOfPocketPmt = Math.max(0, pmt - offsetYuan);
        c += (inc - spend) * 10000 - outOfPocketPmt - oneOff;
        values[m] = c;
        if (breach === null && c < reserveYuan) breach = m;
      }
      return { kind, values, breach, ending: c };
    }

    const pNormal = simPath('NORMAL');
    const pStress = simPath('STRESS');
    const pSevere = simPath('SEVERE');
    const rawPaths = [pNormal, pStress, pSevere];

    const cModeText =
      effectiveCareerMode === 'drop40'
        ? '主收入降 40%'
        : effectiveCareerMode === 'drop60'
          ? '主收入降 60%'
          : effectiveCareerMode === 'spouse0'
            ? '伴侣收入归零'
            : '主收入归零（主力失业）';
    const eTierName = eduTier <= 0.16 ? '基础公办' : eduTier <= 0.4 ? '公办+兴趣' : '民办/国际';

    const events24m = ['买房大额支出'];
    if (input.careerOn && careerMonth <= 24) events24m.push(`${cModeText}（第${careerMonth}月）`);
    if (input.eduOn && eduMonth <= 24) events24m.push(`教育开销上升（第${eduMonth}月）`);
    if (input.oneOffOn && oneOffMonth <= 24) events24m.push(`大额支出${oneOffAmt}万（第${oneOffMonth}月）`);
    const hasCollision = events24m.length >= 3;

    const activeCount = [input.careerOn, input.eduOn, input.oneOffOn, input.rateOn].filter(Boolean).length;

    let risk = 'safe';
    let riskText = '风险可控';
    if (remaining < 0 || monthlySurplus < 0 || runwayMonths < 6 || down < minDown) {
      risk = 'high';
      riskText = '风险偏高';
    } else if (
      remaining < reserveYuan ||
      runwayMonths < 12 ||
      (pStress.breach !== null && pStress.breach <= 12) ||
      hasCollision
    ) {
      risk = 'warn';
      riskText = '偏紧需留意';
    }

    const downPct = price > 0 ? Math.round((down / price) * 100) : 0;
    const piSum = totalLoan * 10000 + interest;
    const principalPct = piSum > 0 ? Math.max(8, Math.min(94, ((totalLoan * 10000) / piSum) * 100)) : 100;

    const splitText =
      input.type === 'bank'
        ? `商贷 ${bankLoan}万`
        : input.type === 'fund'
          ? `公积金 ${fundLoan}万`
          : `商贷 ${bankLoan}万 + 公积金 ${fundLoan}万`;

    const loanPlanSummary =
      input.type === 'bank'
        ? `商贷 · ${years}年 · ${bankRate}% · ${input.method === 'annuity' ? '等额本息' : '等额本金'}`
        : input.type === 'fund'
          ? `公积金 · ${years}年 · ${fundRate}% · ${input.method === 'annuity' ? '等额本息' : '等额本金'}`
          : `组合贷 · ${years}年 · 商${bankRate}% / 公${fundRate}% · ${input.method === 'annuity' ? '等额本息' : '等额本金'}`;

    const labels = ['正常情况', `叠加所选风险（${activeCount}项）`, '极端断收（仅留固定支出）'];
    const scenarioNotes = rawPaths.map((s, idx) => ({
      label: labels[idx],
      color: SCENARIO_COLORS[idx],
      endingText: formatWan(s.ending),
      breachText:
        s.breach === null
          ? '3年内未破底线'
          : s.breach === 0
            ? '买后即低于底线'
            : `第 ${s.breach} 个月破底线`,
      breachBad: s.breach !== null,
      text: `${labels[idx]} · 3年后 ${formatWan(s.ending)} · ${
        s.breach === null
          ? '3年内未破底线'
          : s.breach === 0
            ? '买后即低于底线'
            : `第 ${s.breach} 个月破底线`
      }`,
    }));

    const liqLvl =
      remaining < 0 || runwayMonths < 6
        ? '告急'
        : runwayMonths < 12
          ? '偏紧'
          : runwayMonths < 24
            ? '一般'
            : '充裕';
    const jobLvl =
      pStress.breach === 0
        ? '告急'
        : pStress.breach !== null && pStress.breach <= 12
          ? '偏紧'
          : pStress.breach !== null
            ? '一般'
            : '充裕';
    const houseLvl = pmtShare > 45 ? '偏紧' : pmtShare > 35 ? '一般' : '充裕';
    const eduLvl = !input.eduOn
      ? '未开启'
      : pStress.breach === 0 || (pStress.breach !== null && pStress.breach <= 12)
        ? '告急'
        : pStress.breach !== null
          ? '偏紧'
          : '充裕';

    const checkup = [
      { label: '应急资金安全度', level: liqLvl, detail: `断收能撑 ${runwayMonths.toFixed(1)} 个月` },
      {
        label: '抗降薪/变故能力',
        level: jobLvl,
        detail:
          pStress.breach === null
            ? '3年内未破底线'
            : pStress.breach === 0
              ? '买后即低于底线'
              : `第 ${pStress.breach} 个月触底`,
      },
      {
        label: '月供轻松度',
        level: houseLvl,
        detail: fundOffset > 0 ? `自掏月供占收入 ${pmtShare}%` : `占全家收入 ${pmtShare}%`,
      },
      {
        label: '教育预算承受度',
        level: eduLvl,
        detail: input.eduOn ? `+${eduMonthly.toFixed(2)}万/月（压力项）` : '未开启',
      },
    ];

    const showAlignDown = !input.lockReserveToDown && !belowMinDown && overSafeDown > 0;
    const maxDownHint = belowMinDown
      ? `按当前现金与底线，已不足 15% 最低首付（至少需 ${minDown} 万）；建议总价控制在约 ${safeMaxPrice} 万以内，或下调底线。`
      : `按此底线，最多可掏首付 ${safeMaxDown} 万（现金 ${cash} − 税装 ${extra} − 底线 ${reserve}）`;

    const safeBudgetHint =
      safeMaxPrice > 0
        ? `安全看房总价上限：约 ${safeMaxPrice} 万（满足 ≥15% 首付 + 留足 ${reserve} 万底线 + 月供 ≤ 收入35%）`
        : `按当前现金与底线暂难同时满足 15% 首付与 ${reserve} 万应急底线，建议先积累现金或调整预算`;

    const replanNote =
      belowMinDown
        ? `重算提醒：当前现金与底线不足以覆盖 ${price} 万房屋的 15% 最低首付（需 ${minDown} 万），建议将总价控制在约 ${safeMaxPrice} 万以内。`
        : remaining < reserveYuan
          ? `重算提醒：当前买完手里余钱低于底线 ${reserve} 万，可点上方「一键把首付调至 ${safeMaxDown} 万」或打开「联动首付」自动平衡。`
          : pStress.breach !== null
            ? `重算提醒：在叠加所选风险后，第 ${pStress.breach} 个月会跌破应急底线；如需做更细致的换房、多孩或多年期规划，建议点下方「带当前数据问 AI」。`
            : `当前方案通过 36 个月压力测试：如需结合卖旧买新、学区或 3–10 年长期规划，可一键复制当前数据让 AI 接着分析。`;

    let minVal = Math.min(reserveYuan, 0);
    let maxVal = Math.max(reserveYuan, 0);
    for (let sIdx = 0; sIdx < 3; sIdx++) {
      const vals = rawPaths[sIdx].values;
      for (let m = 0; m < vals.length; m++) {
        const v = vals[m];
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }

    return {
      ok: true,
      error: '',
      input: { ...input, careerMode: effectiveCareerMode },
      result: {
        remaining,
        total: totalLoan * 10000,
        bank: bankLoan * 10000,
        fund: fundLoan * 10000,
        first: firstPmt,
        effectiveFirstPmt,
        hikeFirstPmt,
        rateExtraInterest,
        last: lastPmt,
        interest,
        principalPaid5y,
        remainingDebt5y,
        monthlyNet: monthlySurplus,
        runwayMonths,
        highIncDep,
        pmtShare,
        minDown,
        safeMaxDown,
        overSafeDown,
        belowMinDown,
        safeMaxPrice,
        hasCollision,
        events24m,
        risk,
        riskText,
        paths: rawPaths,
      },
      display: {
        payLabel: `${input.method === 'principal' ? '首月还款 · 等额本金' : '每月还款 · 等额本息'} · ${years}年`,
        loanPlanSummary,
        monthlyText: formatYuan(firstPmt),
        effectiveMonthlyText: formatYuan(effectiveFirstPmt),
        fundOffsetText: formatYuan(fundOffsetYuan),
        hasFundOffset: fundOffset > 0,
        heroSub:
          input.method === 'annuity'
            ? `贷款 ${totalLoan} 万（${splitText}）· 换等额本金首月 ${formatYuan(altFirst)} 元${
                fundOffset > 0 ? ` · 扣公积金后实掏 ${formatYuan(effectiveFirstPmt)} 元` : ''
              }`
            : `贷款 ${totalLoan} 万（${splitText}）· 末月递减至 ${formatYuan(lastPmt)} 元${
                fundOffset > 0 ? ` · 首月扣公积金后实掏 ${formatYuan(effectiveFirstPmt)} 元` : ''
              }`,
        totalLoanText: `贷款本金 ${totalLoan} 万`,
        interestText: `全期利息 ${formatWan(interest)}`,
        fiveYearTruth,
        principalPct: Number(principalPct.toFixed(1)),
        interestPct: Number((100 - principalPct).toFixed(1)),
        downPct,
        hasSpouse: spouseInc > 0,
        extraPctText: price > 0 ? `${((extra / price) * 100).toFixed(1)}%` : '',
        maxDownHint,
        safeBudgetHint,
        belowMinDown,
        showAlignDown,
        alignDownMsg: `当前首付比安全上限多掏了 ${overSafeDown} 万，会挤压应急底线`,
        alignDownBtn: `一键把首付调至 ${safeMaxDown} 万`,
        remainingText: formatWan(remaining),
        remainingFormula: `现金${cash} − 首付${down} − 税装${extra}`,
        remainingState: remaining < 0 ? 'bad' : remaining < reserveYuan ? 'warn' : 'good',
        runwayText: remaining <= 0 ? '0 个月' : runwayMonths > 60 ? '>60 个月' : `${runwayMonths.toFixed(1)} 个月`,
        runwayFormula: `仅付月供+固定支出 ${formatWan(mandatoryMonthly, 2)}/月`,
        runwayState: runwayMonths < 6 ? 'bad' : runwayMonths < 12 ? 'warn' : 'good',
        depText: `${highIncDep}%`,
        depFormula: highIncDep >= 75 ? '单人扛大头，建议多留应急钱' : '越高代表一人降薪影响越大',
        depState: highIncDep >= 75 ? 'bad' : highIncDep >= 60 ? 'warn' : 'good',
        surplusText: formatWan(monthlySurplus, 2),
        surplusFormula: fundOffset > 0 ? `自掏月供占全家收入 ${pmtShare}%` : `月供占全家收入 ${pmtShare}%`,
        surplusState: monthlySurplus < 0 ? 'bad' : 'normal',
        bridgeResult: `买完手里还剩 ${formatWan(remaining)} · 没收入能撑 ${runwayMonths.toFixed(1)}个月 · ${riskText}`,
        careerSub: input.careerOn ? `${cModeText} · 第 ${careerMonth} 月起` : '未启用 · 点亮测降薪或主力失业的影响',
        eduSub: input.eduOn
          ? `${eTierName} × ${eduKids}孩（+${eduMonthly.toFixed(2)}万/月）· 第 ${eduMonth} 月起（仅计入压力线）`
          : '未启用 · 点亮可选公办/兴趣/民办国际三档',
        oneOffSub: input.oneOffOn
          ? `第 ${oneOffMonth} 月单次支出 ${oneOffAmt} 万`
          : '未启用 · 点亮测单次大额现金流出',
        rateSub: input.rateOn
          ? bankLoan <= 0 || input.type === 'fund'
            ? '已开启（当前无商贷，不受商贷利率上浮影响）'
            : `商贷利率上浮 +${rateHike}%（${rateMonth === 12 ? '第 12 月重定价生效' : '第 1 月起即上浮 · 保守口径'}）`
          : '未启用 · 点亮测未来利率上涨对月供的影响',
        collisionText: hasCollision
          ? `风险扎堆提醒（两年内叠加了 ${events24m.length} 件大事）：${events24m.join(' + ')}。建议多留应急现金，尽量错开大额花钱时间。`
          : '',
        scenarioNotes,
        checkup,
        replanNote,
        risk,
        riskText,
      },
      chart: {
        reserve: reserveYuan,
        reserveWan: reserve,
        minVal,
        maxVal,
        span: maxVal - minVal || 1,
        paths: rawPaths.map((s, i) => ({
          label: labels[i],
          color: SCENARIO_COLORS[i],
          values: s.values,
          breach: s.breach,
        })),
      },
    };
  } catch (e) {
    return {
      ok: false,
      error: e && e.message ? e.message : '输入有误，请检查填写内容',
      input,
      result: null,
      display: null,
      chart: null,
    };
  }
}

export function buildCompareSnapshot(rawInput, vmOrNull, label = '') {
  const vm = vmOrNull && vmOrNull.display ? vmOrNull : buildViewModel(rawInput);
  if (!vm.ok) return null;
  const { input, display } = vm;
  const conf = computeConfidenceScore(input, vm);
  return {
    id: `${input.price}-${input.down}-${input.type}-${input.method}-${input.years}-${Date.now()}`,
    label: label || `${input.price}万 · 首付${display.downPct}%`,
    priceDownText: `${input.price}万 / 首付${input.down}万`,
    monthlyText: display.hasFundOffset ? `实掏 ${display.effectiveMonthlyText}元` : `${display.monthlyText}元`,
    remainingText: display.remainingText,
    runwayText: display.runwayText,
    risk: display.risk,
    riskText: display.riskText,
    score: conf ? conf.score : 0,
    mbtiCode: conf ? conf.mbtiCode : '',
    mbtiTitle: conf ? conf.mbtiTitle : '',
    tierTitle: conf ? conf.tier.title : '',
    tierTone: conf ? conf.tier.tone : 'yellow',
    query: encodeShareQuery(input),
  };
}

export function buildSummaryText(rawInput, vmOrResult, options = {}) {
  const vm = vmOrResult && vmOrResult.display ? vmOrResult : buildViewModel(rawInput);
  if (!vm.ok) return vm.error;
  const { input, result, display } = vm;
  const platform = options.platform === 'miniprogram' ? '小程序' : '网页';
  const now = options.timestamp || new Date().toLocaleString('zh-CN');
  return [
    `${APP_NAME} · 条件测算摘要`,
    now,
    `房屋总价：${input.price}万 · 首付：${input.down}万（${display.downPct}%）· 贷款：${Math.max(0, input.price - input.down)}万`,
    `贷款方式：${display.loanPlanSummary}`,
    `${display.payLabel}：${display.monthlyText} 元/月${input.fundOffset > 0 ? `（公积金冲还贷 ${input.fundOffset}万/月，实掏 ${display.effectiveMonthlyText} 元）` : ''} · 全期利息：${formatWan(result.interest)}`,
    display.fiveYearTruth,
    `手头现金：${input.cash}万 · 税费装修：${input.extra}万 · 买完手里还剩：${display.remainingText}`,
    `家庭月收入：主${input.primaryInc}万 + 伴侣${input.spouseInc}万 · 固定支出${input.mandatory}万 + 浮动${input.flex}万`,
    `完全没收入能撑：${display.runwayText} · 安全看房总价上限：约 ${result.safeMaxPrice} 万 · 综合判定：${display.riskText}`,
    ...display.scenarioNotes.map((s) => s.text),
    `以上为${platform}纯本地条件测算，不构成银行审批承诺或购房建议。`,
  ].join('\n');
}

export function buildAiSkillPrompt(rawInput, vmOrResult, options = {}) {
  const vm = vmOrResult && vmOrResult.display ? vmOrResult : buildViewModel(rawInput);
  const { input, display, result } = vm;
  const conf = vm && vm.ok ? computeConfidenceScore(input, vm) : null;
  const includeUrl = options.platform !== 'miniprogram';
  const activeShocks = [];
  if (input.careerOn) activeShocks.push(display ? display.careerSub : '降薪/失业');
  if (input.eduOn) activeShocks.push(display ? display.eduSub : '孩子教育投入');
  if (input.oneOffOn) activeShocks.push(display ? display.oneOffSub : '大额支出');
  if (input.rateOn) activeShocks.push(display ? display.rateSub : '房贷利率上浮');

  const offBalanceRisks = getActiveOffBalanceRisks(input);
  const rentStr = String(input.currentRent != null ? input.currentRent : '').trim();
  const bonusStr = String(input.annualBonus != null ? input.annualBonus : '').trim();

  const totalLoanWan = Math.max(0, Number(input.price) - Number(input.down));
  const actualFundWan = result ? Math.round((result.fund / 10000) * 100) / 100 : Math.min(totalLoanWan, Math.max(0, Number(input.fund) || 0));
  const totalIncWan = Number(((Number(input.primaryInc) || 0) + (Number(input.spouseInc) || 0)).toFixed(2));
  const totalExpWan = Number(((Number(input.mandatory) || 0) + (Number(input.flex) || 0)).toFixed(2));
  const pSevere = result && result.paths && result.paths[2] ? result.paths[2] : null;
  const severeSummary = pSevere
    ? pSevere.breach === null
      ? `极端断收（零收入+仅留固定支出）：36个月内未破底线，3年后余钱 ${formatWan(pSevere.ending)}`
      : pSevere.breach === 0
        ? `极端断收（零收入+仅留固定支出）：买后即破底线，3年后余钱 ${formatWan(pSevere.ending)}`
        : `极端断收（零收入+仅留固定支出）：第 ${pSevere.breach} 个月破底线，3年后余钱 ${formatWan(pSevere.ending)}`
    : '';

  const unknownGaps = [];
  if (!input.riskOtherDebts) unknownGaps.push('存量非房贷负债（车贷/消费贷/经营贷）');
  if (!input.riskVolatileCash) unknownGaps.push('现金与波动投资资产拆分');
  if (!input.riskSwapOldHome) unknownGaps.push('旧房置换/估值与净回款');
  if (!input.riskRolloverDebt) unknownGaps.push('先息后本/3–5年续贷到期日');
  unknownGaps.push('商业保险保障缺口（寿险/重疾/医疗）');
  unknownGaps.push('父母养老医疗兜底与对外担保等或有负债');

  const lines = [
    includeUrl
      ? '请加载家庭重大决策规划助手（family-freedom-planner Skill，开源仓库 github.com/bxfzzti/home，路径 skills/family-freedom-planner），完整读取 SKILL.md 与 ADAPTIVE_INTAKE.md 后，基于我下方刚算出的买房初筛数据帮我做 3–10 年深度规划：'
      : '请用「家庭重大决策规划助手（family-freedom-planner）」的渐进问诊（ADAPTIVE_INTAKE）与多维压力测试框架，基于我下方刚算出的买房初筛数据帮我做 3–10 年深度分析：',
    '',
    '【一、已确认基础测算数据（数据来源标注）】',
    `- [USER_EXACT] 房屋总价：${input.price} 万元，首付：${input.down} 万元，贷款：${totalLoanWan} 万元（${input.type === 'bank' ? '纯商贷' : input.type === 'fund' ? '纯公积金' : `组合贷，其中公积金 ${actualFundWan} 万`}）`,
    `- [USER_EXACT] 期限与利率：${input.years} 年，${input.method === 'annuity' ? '等额本息' : '等额本金'}，${input.type === 'bank' ? `商贷 ${input.bankRate}%` : input.type === 'fund' ? `公积金 ${input.fundRate}%` : `商贷 ${input.bankRate}% / 公积金 ${input.fundRate}%`}`,
    display
      ? `- [USER_EXACT] 当前测算月供：${display.monthlyText} 元/月${input.fundOffset > 0 ? `（含每月公积金冲还贷 ${input.fundOffset} 万，实掏 ${display.effectiveMonthlyText} 元）` : ''}，买完手里还剩：${display.remainingText}，断收可撑：${display.runwayText}，安全看房总价上限约：${result ? result.safeMaxPrice : 0} 万`
      : '',
    `- [USER_EXACT] 手头可用现金：${input.cash} 万元，税费与装修预算：${input.extra} 万元，想留应急底线：${input.reserve} 万元`,
    `- [USER_EXACT] 家庭税后月收入合计：${totalIncWan} 万/月；每月其他支出合计（不含新房贷）：${totalExpWan} 万/月`,
    `- [MODEL_ASSUMPTION] 收入与支出拆分（可能继承自人设默认比例，请核实）：主收入 ${input.primaryInc} 万/月 + 伴侣/其他 ${input.spouseInc} 万/月；固定支出 ${input.mandatory} 万/月 + 浮动支出 ${input.flex} 万/月`,
    rentStr ? `- [USER_EXACT] 当前租房月租金（供租买机会成本对比）：${rentStr} 元/月` : '- [UNKNOWN] 当前租房月租金未填',
    bonusStr ? `- [USER_EXACT] 年终奖 / 年度固定大额收支参考：${bonusStr} 万元/年` : '- [UNKNOWN] 年终奖与年度大额支出未填',
    '',
    '【二、浅层压力初筛与极端情景】',
    conf
      ? `- [MODEL_ASSUMPTION] 初步现金流底气分（仅含单笔新房贷）：${conf.score}/100（${conf.mbtiCode}·${conf.mbtiTitle}，${conf.isFairWeather ? '当前为顺风初筛、尚未叠加黑天鹅' : `已叠加 ${conf.activeDebuffCount} 项黑天鹅`}）`
      : '',
    `- [USER_EXACT] 已开启的浅层压力场景：${activeShocks.length ? activeShocks.join('；') : '暂无额外叠加（顺风局，请重点帮我做压力测试与盲区识别）'}`,
    severeSummary ? `- [MODEL_ASSUMPTION] ${severeSummary}` : '',
    '',
    offBalanceRisks.length > 0
      ? '【三、已勾选的表外结构性风险（高优先级排雷）】'
      : '【三、表外风险自检与待核实盲区】',
    offBalanceRisks.length > 0
      ? offBalanceRisks.map((item) => `- [USER_EXACT] ⚠️ ${item.promptLabel}`).join('\n')
      : '- [UNKNOWN] 用户未勾选 4 项表外风险标签（未勾选不代表不存在，仍需核实）',
    `- [UNKNOWN] 待核实表外与保障盲区：${unknownGaps.join('；')}`,
    '',
    '【四、请按以下协议输出】',
    '1. 先复述已知事实（区分 USER_EXACT 与 MODEL_ASSUMPTION）及已暴露的结构性矛盾。',
    '2. 遵循渐进问诊（ADAPTIVE_INTAKE）：优先针对上述已勾选的高风险表外项与核心盲区，每轮最多补充追问 2–3 个最关键缺口。',
    '3. 信息补齐后，请同时输出：(a) 正常/压力/严重三情景下的「五维自由度规划（现金流/资产负债/职业/教育/居住）」与多套可行方案对比；(b) 纳入全量资产负债、续贷到期、资产折价与保障缺口后的「风险修正底气分与扣分溯源」。不要直接替我拍板买卖。',
  ];
  return lines.filter((line) => line !== '').join('\n');
}

export function encodeShareQuery(rawInput) {
  const input = normalizeInput(rawInput);
  return SHARE_KEYS.map((k) => {
    const val = BOOL_KEYS.has(k) ? (input[k] ? '1' : '0') : String(input[k]);
    return encodeURIComponent(k) + '=' + encodeURIComponent(val);
  }).join('&');
}

export function decodeShareQuery(query) {
  if (!query) return null;
  let map = {};
  if (typeof query === 'string') {
    const clean = query.replace(/^\?/, '');
    if (!clean) return null;
    for (const pair of clean.split('&')) {
      const idx = pair.indexOf('=');
      if (idx <= 0) continue;
      const k = decodeURIComponent(pair.slice(0, idx));
      const v = decodeURIComponent(pair.slice(idx + 1));
      map[k] = v;
    }
  } else if (typeof query === 'object') {
    map = query;
  }
  const out = {};
  let matched = 0;
  for (const k of SHARE_KEYS) {
    if (map[k] === undefined || map[k] === '') continue;
    if (k === 'type') {
      if (map[k] === 'mixed' || map[k] === 'bank' || map[k] === 'fund') {
        out[k] = map[k];
        matched++;
      }
    } else if (k === 'method') {
      if (map[k] === 'annuity' || map[k] === 'principal') {
        out[k] = map[k];
        matched++;
      }
    } else if (k === 'careerMode') {
      if (['drop40', 'drop60', 'spouse0', 'primary0'].includes(map[k])) {
        out[k] = map[k];
        matched++;
      }
    } else if (BOOL_KEYS.has(k)) {
      out[k] = toBool(map[k], DEFAULT_INPUT[k]);
      matched++;
    } else {
      const n = Number(map[k]);
      if (Number.isFinite(n) && n >= 0) {
        out[k] = n;
        matched++;
      }
    }
  }
  return matched > 0 ? { ...DEFAULT_INPUT, ...out } : null;
}

export const CONFIDENCE_TIERS = Object.freeze([
  { min: 90, grade: 'S', tone: 'mint', title: '松弛全款感', badge: 'S级 · 稳如泰山', emoji: '👑' },
  { min: 75, grade: 'A', tone: 'lime', title: '底气十足', badge: 'A级 · 稳稳上车', emoji: '🔥' },
  { min: 60, grade: 'B', tone: 'yellow', title: '紧平衡玩家', badge: 'B级 · 别乱浪', emoji: '⚡' },
  { min: 45, grade: 'C', tone: 'orange', title: '走钢丝选手', badge: 'C级 · 略悬', emoji: '🫠' },
  { min: 25, grade: 'D', tone: 'coral', title: '悬崖踩点', badge: 'D级 · 告警', emoji: '🚨' },
  { min: 0, grade: 'F', tone: 'red', title: '高危劝退', badge: 'F级 · 快跑', emoji: '💀' },
]);

export const MBTI_ARCHETYPES = Object.freeze({
  SDLA: { title: '松弛双核怪', tag: '稳盘·双扛·轻供·抗造' },
  SDLF: { title: '温水双薪派', tag: '稳盘·双扛·轻供·脆皮' },
  SDHA: { title: '硬核双拼侠', tag: '稳盘·双扛·重供·抗造' },
  SDHF: { title: '双薪脆皮党', tag: '稳盘·双扛·重供·脆皮' },
  SOLA: { title: '独行松弛王', tag: '稳盘·孤勇·轻供·抗造' },
  SOLF: { title: '独木慢燃派', tag: '稳盘·孤勇·轻供·脆皮' },
  SOHA: { title: '铁血孤勇者', tag: '稳盘·孤勇·重供·抗造' },
  SOHF: { title: '高压独行侠', tag: '稳盘·孤勇·重供·脆皮' },
  RDLA: { title: '精准控仓师', tag: '薄垫·双扛·轻供·抗造' },
  RDLF: { title: '表面松弛党', tag: '薄垫·双扛·轻供·脆皮' },
  RDHA: { title: '极限杠杆手', tag: '薄垫·双扛·重供·抗造' },
  RDHF: { title: '钢丝杂技团', tag: '薄垫·双扛·重供·脆皮' },
  ROLA: { title: '轻装独行客', tag: '薄垫·孤勇·轻供·抗造' },
  ROLF: { title: '脆皮独居党', tag: '薄垫·孤勇·轻供·脆皮' },
  ROHA: { title: '单挑赌盘王', tag: '薄垫·孤勇·重供·抗造' },
  ROHF: { title: '纯爱高危侠', tag: '薄垫·孤勇·重供·脆皮' },
});

export const PERSONA_DECK = Object.freeze([
  {
    id: 'couple_tier1',
    emoji: '🏙️',
    name: '一线双职工',
    vibe: '月薪不低但房价更高，咬牙上车派',
    sub: '420万 · 双薪3.2万',
    tags: ['总价420万', '双薪3.2万', '现金180万'],
    accent: 'violet',
    patch: {
      price: 420,
      down: 125,
      cash: 180,
      extra: 28,
      fund: 100,
      type: 'mixed',
      method: 'annuity',
      years: 30,
      primaryInc: 1.9,
      spouseInc: 1.3,
      fundOffset: 0.58,
      mandatory: 0.95,
      flex: 0.4,
      reserve: 25,
      lockReserveToDown: false,
      careerOn: false,
      eduOn: false,
      oneOffOn: false,
      rateOn: false,
    },
  },
  {
    id: 'solo_new1',
    emoji: '🚀',
    name: '新一线独扛',
    vibe: '一个人买房自己还，自由但怕断薪',
    sub: '180万 · 单薪1.6万',
    tags: ['总价180万', '单薪1.6万', '现金80万'],
    accent: 'coral',
    patch: {
      price: 180,
      down: 45,
      cash: 80,
      extra: 15,
      fund: 60,
      type: 'mixed',
      method: 'annuity',
      years: 30,
      primaryInc: 1.6,
      spouseInc: 0,
      fundOffset: 0.29,
      mandatory: 0.45,
      flex: 0.25,
      reserve: 15,
      lockReserveToDown: false,
      careerOn: false,
      eduOn: false,
      oneOffOn: false,
      rateOn: false,
    },
  },
  {
    id: 'two_kids',
    emoji: '🧸',
    name: '二孩换大房',
    vibe: '学区置换加养娃，每分钱都得精算',
    sub: '320万 · 养娃置换',
    tags: ['总价320万', '双薪2.8万', '现金155万'],
    accent: 'orange',
    patch: {
      price: 320,
      down: 100,
      cash: 155,
      extra: 25,
      fund: 80,
      type: 'mixed',
      method: 'annuity',
      years: 30,
      primaryInc: 1.8,
      spouseInc: 1.0,
      fundOffset: 0.5,
      mandatory: 0.85,
      flex: 0.35,
      reserve: 25,
      lockReserveToDown: false,
      careerOn: false,
      eduOn: true,
      eduTier: 0.35,
      eduKids: 2,
      eduMonth: 1,
      oneOffOn: false,
      rateOn: false,
    },
  },
  {
    id: 'chill_pro',
    emoji: '🏖️',
    name: '稳健上车派',
    vibe: '手握厚实应急垫，主打一个睡得香',
    sub: '240万 · 余钱厚实',
    tags: ['总价240万', '双薪3.0万', '现金160万'],
    accent: 'mint',
    patch: {
      price: 240,
      down: 90,
      cash: 160,
      extra: 20,
      fund: 80,
      type: 'mixed',
      method: 'annuity',
      years: 30,
      primaryInc: 1.8,
      spouseInc: 1.2,
      fundOffset: 0.54,
      mandatory: 0.65,
      flex: 0.3,
      reserve: 30,
      lockReserveToDown: false,
      careerOn: false,
      eduOn: false,
      oneOffOn: false,
      rateOn: false,
    },
  },
  {
    id: 'small_city',
    emoji: '🏡',
    name: '小城低压力',
    vibe: '总价温和节奏慢，买房不丢生活气',
    sub: '100万 · 双薪1.4万',
    tags: ['总价100万', '双薪1.4万', '现金48万'],
    accent: 'yellow',
    patch: {
      price: 100,
      down: 25,
      cash: 48,
      extra: 10,
      fund: 50,
      type: 'mixed',
      method: 'annuity',
      years: 25,
      primaryInc: 0.8,
      spouseInc: 0.6,
      fundOffset: 0.25,
      mandatory: 0.35,
      flex: 0.2,
      reserve: 10,
      lockReserveToDown: false,
      careerOn: false,
      eduOn: false,
      oneOffOn: false,
      rateOn: false,
    },
  },
]);

export const BLACK_SWAN_CARDS = Object.freeze([
  {
    id: 'paycut',
    emoji: '📉',
    title: '职场降薪',
    tag: '主收入 −40%',
    desc: '第6月起降薪打六折',
    group: 'career',
    drama: '老板画的大饼缩水了，主收入直接打六折！',
  },
  {
    id: 'layoff',
    emoji: '💀',
    title: '主力裁员',
    tag: '主收入归零',
    desc: '第3月起主力空窗断收',
    group: 'career',
    drama: '大礼包到账但月薪归零，全靠存款硬扛！',
  },
  {
    id: 'baby',
    emoji: '🍼',
    title: '吞金兽上线',
    tag: '+3500元/月',
    desc: '公办+兴趣班持续扣血',
    group: 'edu',
    drama: '四脚吞金兽驾到，每月固定多烧 3,500 元！',
  },
  {
    id: 'twokids',
    emoji: '🎓',
    title: '鸡娃暴击',
    tag: '+8000元/月',
    desc: '民办/双娃开销拉满',
    group: 'edu',
    drama: '学区+兴趣班双倍输出，现金流直接冒烟！',
  },
  {
    id: 'bill',
    emoji: '🏥',
    title: '突发大账单',
    tag: '急用 15 万',
    desc: '第12月生病/换车/兜底',
    group: 'oneOff',
    drama: '第12月突发 15 万大额支出，精准背刺存款！',
  },
  {
    id: 'rate',
    emoji: '📈',
    title: '利率刺客',
    tag: '商贷 +0.5%',
    desc: '第12月重定价月供上涨',
    group: 'rate',
    drama: 'LPR 突然反弹 +0.5%，银行每月多抽一笔！',
  },
]);

export const BUFF_CARDS = Object.freeze([
  {
    id: 'bargain',
    emoji: '🔪',
    title: '灵魂砍价',
    tag: '总价 −20万',
    desc: '谈价降一档，立减月供',
  },
  {
    id: 'parents',
    emoji: '🧧',
    title: '六个钱包',
    tag: '现金 +30万',
    desc: '家里支援子弹，血条暴涨',
  },
  {
    id: 'lock_reserve',
    emoji: '🔒',
    title: '锁死救命钱',
    tag: '首付护底线',
    desc: '少掏首付，保住应急现金',
  },
  {
    id: 'fund_shield',
    emoji: '🏦',
    title: '公积金护盾',
    tag: '按月薪抵月供',
    desc: '双边公积金冲还贷，立省实掏',
  },
]);

export const OFF_BALANCE_RISK_ITEMS = Object.freeze([
  {
    key: 'riskOtherDebts',
    emoji: '💳',
    title: '存量其他负债',
    desc: '车贷 / 消费贷 / 经营贷或担保',
    promptLabel: '存在车贷/消费贷/经营贷等存量非房贷负债',
  },
  {
    key: 'riskVolatileCash',
    emoji: '📉',
    title: '现金含波动资产',
    desc: '首付/应急钱含股票或基金',
    promptLabel: '手头现金中包含股票/基金等波动资产（需做折价压力测试）',
  },
  {
    key: 'riskSwapOldHome',
    emoji: '🔄',
    title: '涉及卖旧买新置换',
    desc: '需先卖旧房回笼资金或怕折价',
    promptLabel: '涉及卖旧买新置换（需核算旧房净回款、周期与负资产风险）',
  },
  {
    key: 'riskRolloverDebt',
    emoji: '⏳',
    title: '先息后本 / 需续贷',
    desc: '有 3–5 年内到期的大额续贷',
    promptLabel: '存在先息后本或 3–5 年需续贷/过桥融资（需测续贷失败缺口）',
  },
]);

export function getActiveOffBalanceRisks(rawInput) {
  const p = normalizeInput(rawInput);
  const list = [];
  for (let i = 0; i < OFF_BALANCE_RISK_ITEMS.length; i++) {
    const item = OFF_BALANCE_RISK_ITEMS[i];
    if (p[item.key]) {
      list.push(item);
    }
  }
  return list;
}

function roundFundWan(val) {
  return Math.round(Math.max(0, val) * 100) / 100;
}

export function estimateFundOffsetPresets(rawInput) {
  const cur = normalizeInput(rawInput);
  const totalInc = Math.max(0, (Number(cur.primaryInc) || 0) + (Number(cur.spouseInc) || 0));
  const earners = Number(cur.spouseInc) > 0 ? 2 : 1;
  const softCap = 0.85 * earners; // Soft cap for auto-presets (~8,500/person/month); manual input is uncapped

  const calc = (ratio) => {
    if (totalInc <= 0) return 0;
    return roundFundWan(Math.min(softCap, Math.max(0.05, totalInc * ratio)));
  };

  const baseVal = calc(0.1);
  const stdVal = calc(0.18);
  const maxVal = calc(0.25);

  return [
    { key: 'none', val: 0, yuan: 0, label: '不用', sub: '0元' },
    { key: 'base', val: baseVal, yuan: Math.round(baseVal * 10000), label: '基础≈10%', sub: `${formatYuan(baseVal * 10000)}元` },
    { key: 'std', val: stdVal, yuan: Math.round(stdVal * 10000), label: '常规≈18%', sub: `${formatYuan(stdVal * 10000)}元` },
    { key: 'max', val: maxVal, yuan: Math.round(maxVal * 10000), label: '高缴≈25%', sub: `${formatYuan(maxVal * 10000)}元` },
  ];
}

export function estimateDefaultFundOffset(rawInput) {
  const presets = estimateFundOffsetPresets(rawInput);
  const std = presets[2];
  return std && std.val > 0 ? std.val : 0.35;
}

function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerpScore(val, x0, y0, x1, y1) {
  if (x1 === x0) return y1;
  const t = clampNum((val - x0) / (x1 - x0), 0, 1);
  return y0 + t * (y1 - y0);
}

export function getActiveBlackSwanIds(rawInput) {
  const p = normalizeInput(rawInput);
  const ids = [];
  if (p.careerOn) {
    if (p.careerMode === 'primary0' || p.careerMode === 'drop60') {
      ids.push('layoff');
    } else {
      ids.push('paycut');
    }
  }
  if (p.eduOn) {
    const monthlyEdu = (Number(p.eduTier) || 0) * (Number(p.eduKids) || 1);
    if (monthlyEdu >= 0.65) {
      ids.push('twokids');
    } else {
      ids.push('baby');
    }
  }
  if (p.oneOffOn) ids.push('bill');
  if (p.rateOn) ids.push('rate');
  return ids;
}

export function applyBlackSwanCard(rawInput, cardId) {
  const cur = normalizeInput(rawInput);
  const activeIds = getActiveBlackSwanIds(cur);
  const alreadyOn = activeIds.indexOf(cardId) !== -1;
  const next = { ...cur };

  if (cardId === 'paycut') {
    if (alreadyOn) {
      next.careerOn = false;
    } else {
      next.careerOn = true;
      next.careerMode = 'drop40';
      next.careerMonth = 6;
    }
  } else if (cardId === 'layoff') {
    if (alreadyOn) {
      next.careerOn = false;
    } else {
      next.careerOn = true;
      next.careerMode = 'primary0';
      next.careerMonth = 3;
    }
  } else if (cardId === 'baby') {
    if (alreadyOn) {
      next.eduOn = false;
    } else {
      next.eduOn = true;
      next.eduTier = 0.35;
      next.eduKids = 1;
      next.eduMonth = 6;
    }
  } else if (cardId === 'twokids') {
    if (alreadyOn) {
      next.eduOn = false;
    } else {
      next.eduOn = true;
      next.eduTier = 0.8;
      next.eduKids = 1;
      next.eduMonth = 1;
    }
  } else if (cardId === 'bill') {
    if (alreadyOn) {
      next.oneOffOn = false;
    } else {
      next.oneOffOn = true;
      next.oneOffAmt = 15;
      next.oneOffMonth = 12;
    }
  } else if (cardId === 'rate') {
    if (alreadyOn) {
      next.rateOn = false;
    } else {
      next.rateOn = true;
      next.rateHike = 0.5;
      next.rateMonth = 12;
    }
  }

  return { nextInput: next, turnedOn: !alreadyOn };
}

export function applyBuffCard(rawInput, buffId) {
  const cur = normalizeInput(rawInput);
  const next = { ...cur };
  let note = '';

  if (buffId === 'bargain') {
    const rawOldPrice = Number(cur.price);
    const oldPrice = Number.isFinite(rawOldPrice) && rawOldPrice > 0 ? rawOldPrice : 300;
    const rawOldDown = Number(cur.down);
    const oldDown = Number.isFinite(rawOldDown) && rawOldDown >= 0 ? rawOldDown : Math.round(oldPrice * 0.3);
    if (oldPrice <= 50) {
      note = `总价已是 ${oldPrice} 万（≤50万地板线），再砍房东要报警啦`;
    } else {
      const newPrice = Math.max(50, Math.round(oldPrice - 20));
      const ratio = oldPrice > 0 ? Math.max(MIN_DOWN_RATIO, Math.min(1, oldDown / oldPrice)) : 0.3;
      next.price = newPrice;
      next.down = Math.min(newPrice, Math.max(Math.ceil(newPrice * MIN_DOWN_RATIO), Math.round((newPrice * ratio) / 5) * 5));
      note = `砍价成功！总价降到 ${newPrice} 万`;
    }
  } else if (buffId === 'parents') {
    const newCash = Math.min(5000, Math.round((Number(cur.cash) || 0) + 30));
    next.cash = newCash;
    note = `六个钱包支援 +30 万，现金来到 ${newCash} 万`;
  } else if (buffId === 'lock_reserve') {
    next.lockReserveToDown = !cur.lockReserveToDown;
    if (next.lockReserveToDown) {
      const priceNum = Number(cur.price) || 0;
      const downNum = Number(cur.down) || 0;
      const minDown = Math.ceil(priceNum * MIN_DOWN_RATIO);
      const rawSafeMax = Math.round((Number(cur.cash) || 0) - (Number(cur.extra) || 0) - (Number(cur.reserve) || 0));
      const clampedDown = Math.min(priceNum, Math.max(minDown, rawSafeMax));
      if (downNum > clampedDown) {
        note = `已锁死底线，首付自动下调至 ${clampedDown} 万护血`;
      } else if (rawSafeMax < minDown && downNum <= minDown) {
        note = '首付已在 15% 最低线，已开启防越线保护';
      } else {
        note = '已开启护底线保护（当前首付未超安全上限）';
      }
    } else {
      note = '已解除首付联动';
    }
  } else if (buffId === 'fund_shield') {
    const curOff = Number(cur.fundOffset) || 0;
    const totalLoan = Math.max(0, (Number(cur.price) || 0) - (Number(cur.down) || 0));
    const presets = estimateFundOffsetPresets(cur);
    const stdVal = presets[2] ? presets[2].val : 0;
    const maxVal = presets[3] ? presets[3].val : 0;
    if (totalLoan <= 0) {
      note = '当前全款无房贷，无需公积金冲还贷';
    } else if (maxVal <= 0) {
      note = '当前月收入为 0，无法按月薪估算公积金冲还贷';
    } else if (curOff < stdVal - 0.0005) {
      next.fundOffset = stdVal;
      note = `公积金护盾开启！按常规档每月少掏 ${formatYuan(stdVal * 10000)} 元`;
    } else if (curOff < maxVal - 0.0005) {
      next.fundOffset = maxVal;
      note = `公积金护盾升至高缴档！每月少掏 ${formatYuan(maxVal * 10000)} 元`;
    } else {
      next.fundOffset = 0;
      note = '已收起公积金冲还贷护盾（恢复纯现金还贷）';
    }
  }

  return { nextInput: next, note };
}

export function clearAllBlackSwans(rawInput) {
  const cur = normalizeInput(rawInput);
  return {
    ...cur,
    careerOn: false,
    eduOn: false,
    oneOffOn: false,
    rateOn: false,
  };
}

export function drawBlindBox(rawInput, rng) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const cur = normalizeInput(rawInput);

  // Pick 2 distinct groups for maximum drama without self-canceling cards
  const groupPool = [
    ['paycut', 'layoff'],
    ['baby', 'twokids'],
    ['bill'],
    ['rate'],
  ];

  const shuffled = groupPool.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  const chosenGroups = shuffled.slice(0, 2);
  let next = clearAllBlackSwans(cur);
  const drawnCards = [];

  for (let g = 0; g < chosenGroups.length; g++) {
    const options = chosenGroups[g];
    const pickedId = options[Math.floor(rand() * options.length)];
    const cardMeta = BLACK_SWAN_CARDS.find((c) => c.id === pickedId);
    const applied = applyBlackSwanCard(next, pickedId);
    next = applied.nextInput;
    if (cardMeta) drawnCards.push(cardMeta);
  }

  const titles = drawnCards.map((c) => `${c.emoji}${c.title}`);
  return {
    nextInput: next,
    drawnCards,
    drawnIds: drawnCards.map((c) => c.id),
    headline: `盲盒开出：${titles.join(' + ')}`,
  };
}

export function computeConfidenceScore(rawInput, vmOrNull) {
  const vm = vmOrNull && vmOrNull.result ? vmOrNull : buildViewModel(rawInput);
  if (!vm || !vm.ok || !vm.result) {
    return {
      ok: false,
      score: 0,
      rawScore: 0,
      capReason: '',
      tier: CONFIDENCE_TIERS[CONFIDENCE_TIERS.length - 1],
      mbtiCode: 'ROHF',
      mbtiTitle: '数据异常',
      mbtiTag: '请先检查输入数字',
      roast: vm && vm.error ? vm.error : '数字填得有点离谱，先改回正常范围再测底气！',
      prescription: '返回「改家底」修正数字，或「换人设」重新开局。',
      meters: [],
      hpBlocks: [],
      activeDebuffs: [],
      activeBuffs: [],
      activeDebuffCount: 0,
      isFairWeather: true,
      severeBreach: null,
      severeEnding: 0,
      severeHint: '',
      offBalanceRisks: [],
      offBalanceRiskCount: 0,
      offBalanceWarning: '',
    };
  }

  const r = vm.result;
  const input = vm.input;
  const reserveYuan = (Number(input.reserve) || 0) * 10000;
  const pNormal = r.paths[0];
  const pStress = r.paths[1];
  const pSevere = r.paths[2];

  // 1. Safety Cushion (0 - 35)
  let safety = 0;
  if (r.remaining > 0) {
    let runwayPts = 0;
    if (r.runwayMonths <= 3) {
      runwayPts = lerpScore(r.runwayMonths, 0, 0, 3, 6);
    } else if (r.runwayMonths <= 12) {
      runwayPts = lerpScore(r.runwayMonths, 3, 6, 12, 16);
    } else if (r.runwayMonths <= 24) {
      runwayPts = lerpScore(r.runwayMonths, 12, 16, 24, 21);
    } else {
      runwayPts = lerpScore(r.runwayMonths, 24, 21, 36, 23);
    }

    let reservePts = 0;
    if (reserveYuan <= 0) {
      reservePts = r.remaining >= 100000 ? 10 : lerpScore(r.remaining, 0, 2, 100000, 10);
    } else {
      const ratio = r.remaining / reserveYuan;
      if (ratio < 0.5) {
        reservePts = lerpScore(ratio, 0, 0, 0.5, 4);
      } else if (ratio < 1) {
        reservePts = lerpScore(ratio, 0.5, 4, 1, 8);
      } else if (ratio < 1.5) {
        reservePts = lerpScore(ratio, 1, 8, 1.5, 11);
      } else {
        reservePts = 12;
      }
    }
    safety = Math.round(clampNum(runwayPts + reservePts, 0, 35));
  }

  // 2. Payment Comfort (0 - 25)
  let pmtPts = 0;
  if (r.pmtShare <= 20) {
    pmtPts = 17;
  } else if (r.pmtShare <= 30) {
    pmtPts = lerpScore(r.pmtShare, 20, 17, 30, 14);
  } else if (r.pmtShare <= 40) {
    pmtPts = lerpScore(r.pmtShare, 30, 14, 40, 9);
  } else if (r.pmtShare <= 55) {
    pmtPts = lerpScore(r.pmtShare, 40, 9, 55, 3);
  } else {
    pmtPts = lerpScore(r.pmtShare, 55, 3, 75, 0);
  }

  let surplusPts = 0;
  if (r.monthlyNet > 0) {
    if (r.monthlyNet <= 5000) {
      surplusPts = lerpScore(r.monthlyNet, 0, 1, 5000, 4);
    } else if (r.monthlyNet <= 15000) {
      surplusPts = lerpScore(r.monthlyNet, 5000, 4, 15000, 7);
    } else {
      surplusPts = 8;
    }
  }
  const comfort = Math.round(clampNum(pmtPts + surplusPts, 0, 25));

  // 3. Shock Resilience (0 - 25, continuously sensitive to 36m stress cash, trough, drawdown & rate drag)
  const activeDebuffs = getActiveBlackSwanIds(input);
  const scaleYuan = Math.max(reserveYuan, 200000);
  const endCash = pStress.ending;
  let minStressCash = pStress.values[0];
  for (let m = 1; m < pStress.values.length; m++) {
    if (pStress.values[m] < minStressCash) minStressCash = pStress.values[m];
  }

  let endPts = 0;
  if (endCash > 0) {
    if (reserveYuan > 0 && endCash < reserveYuan) {
      endPts = lerpScore(endCash, 0, 0, reserveYuan, 4.5);
    } else {
      const aboveReserve = Math.max(0, endCash - reserveYuan);
      const ratio = aboveReserve / scaleYuan;
      endPts = 4.5 + 6.5 * Math.min(1, Math.log1p(ratio) / Math.log1p(10));
    }
  }

  let survivePts = 0;
  if (pStress.breach === null) {
    const troughMargin = Math.max(0, minStressCash - reserveYuan) / scaleYuan;
    survivePts = 6.2 + 1.8 * Math.min(1, Math.log1p(troughMargin) / Math.log1p(3));
  } else if (pStress.breach === 0) {
    const troughPts = minStressCash > 0 ? lerpScore(minStressCash, 0, 0, Math.max(reserveYuan, 100000), 2.5) : 0;
    const recoverPts = endCash > pStress.values[0] ? lerpScore(endCash - pStress.values[0], 0, 0, scaleYuan * 2, 1.5) : 0;
    survivePts = troughPts + recoverPts;
  } else {
    survivePts = lerpScore(pStress.breach, 1, 1.0, 36, 5.5);
    if (minStressCash < 0) {
      survivePts = Math.max(0, survivePts - lerpScore(Math.abs(minStressCash), 0, 0, scaleYuan * 2, 2.0));
    }
  }

  const drawdown = Math.max(0, pNormal.ending - pStress.ending);
  const drawdownBase = Math.max(scaleYuan, pNormal.ending > 0 ? pNormal.ending * 0.55 : scaleYuan);
  const rateDrag = r.rateExtraInterest ? r.rateExtraInterest : 0;
  const effectiveShock = drawdown + rateDrag;
  const integrityPts = 6 * Math.exp(-effectiveShock / (0.38 * drawdownBase));

  let resilienceRaw = endPts + survivePts + integrityPts;
  if (r.hasCollision) resilienceRaw = Math.max(0, resilienceRaw - 2.5);
  if (endCash < 0) {
    resilienceRaw = Math.max(0, resilienceRaw - lerpScore(Math.abs(endCash), 0, 1.5, scaleYuan * 2, 5.0));
  }
  const resilience = Math.round(clampNum(resilienceRaw, 0, 25));

  // 4. Income Independence (0 - 15)
  let independence = 0;
  const totalInc = (Number(input.primaryInc) || 0) + (Number(input.spouseInc) || 0);
  if (totalInc > 0) {
    if (r.highIncDep <= 55) independence = 15;
    else if (r.highIncDep <= 65) independence = 13;
    else if (r.highIncDep <= 75) independence = 10;
    else if (r.highIncDep <= 85) independence = 7;
    else if (r.highIncDep <= 95) independence = 5;
    else independence = r.runwayMonths >= 24 ? 9 : 4;
  } else if (r.total === 0 && r.remaining >= reserveYuan && r.monthlyNet >= 0) {
    independence = 15;
  }

  const rawScore = Math.round(clampNum(safety + comfort + resilience + independence, 0, 100));
  let score = rawScore;
  let capReason = '';

  const applyCap = (limit, reason) => {
    if (score > limit) {
      score = limit;
      capReason = reason;
    }
  };

  // Reality guards so score never contradicts hard insolvency or stress bankruptcy
  if (r.remaining < 0) {
    applyCap(22, '买完即倒欠现金，总分封顶 22 分');
  }
  if (Number(input.down) < r.minDown) {
    applyCap(28, `首付低于 15% 最低门槛（${r.minDown}万），总分封顶 28 分`);
  }
  if (r.monthlyNet < 0) {
    applyCap(38, '正常每月入不敷出，总分封顶 38 分');
  }
  if (endCash < 0) {
    const stressCap = Math.round(clampNum(54 - (Math.abs(endCash) / scaleYuan) * 8, 38, 54));
    applyCap(stressCap, `压力情景 3 年内现金见底（末期 ${formatWan(endCash)}），总分封顶 ${stressCap} 分`);
  }
  if (
    r.total === 0 &&
    r.remaining > 0 &&
    r.remaining >= reserveYuan &&
    r.monthlyNet >= 0 &&
    pNormal.breach === null &&
    pStress.breach === null &&
    drawdown === 0 &&
    rateDrag === 0
  ) {
    score = Math.max(score, 93);
  }

  let tier = CONFIDENCE_TIERS[CONFIDENCE_TIERS.length - 1];
  for (let i = 0; i < CONFIDENCE_TIERS.length; i++) {
    if (score >= CONFIDENCE_TIERS[i].min) {
      tier = CONFIDENCE_TIERS[i];
      break;
    }
  }

  // 4-Letter Buy-House MBTI Code
  const isFairWeather = activeDebuffs.length === 0;
  const ax1 = r.remaining >= reserveYuan && r.runwayMonths >= 12 ? 'S' : 'R';
  const ax2 = Number(input.spouseInc) > 0 && r.highIncDep < 75 ? 'D' : 'O';
  const ax3 = r.pmtShare <= 35 && r.monthlyNet >= 0 ? 'L' : 'H';
  const ax4 = pStress.breach === null && r.remaining >= reserveYuan ? 'A' : 'F';
  const mbtiCode = ax1 + ax2 + ax3 + ax4;
  const archetype = MBTI_ARCHETYPES[mbtiCode] || { title: '神秘买房人', tag: '稳住别慌' };
  const mbtiTag = isFairWeather && ax4 === 'A' ? archetype.tag.replace('抗造', '顺风未压测') : archetype.tag;

  const offBalanceRisks = getActiveOffBalanceRisks(input);
  const offBalanceRiskCount = offBalanceRisks.length;
  const offBalanceWarning =
    offBalanceRiskCount > 0
      ? `已勾选 ${offBalanceRiskCount} 项表外结构性风险（${offBalanceRisks.map((x) => x.title).join('、')}）：当前底气分仅按单笔新房贷现金流初筛，可能高估真实安全度，建议带数据做 AI 深度排雷。`
      : '';

  const severeHint =
    pSevere.breach === null
      ? `极端断收36个月未破底线（末期 ${formatWan(pSevere.ending)}）`
      : pSevere.breach === 0
        ? `极端断收买后即破底线（3年末 ${formatWan(pSevere.ending)}）`
        : `极端断收第 ${pSevere.breach} 个月破底线（3年末 ${formatWan(pSevere.ending)}）`;

  // Sharp, empathetic roast & prescription
  const runwayStr = r.remaining <= 0 ? '0.0' : r.runwayMonths > 60 ? '60+' : r.runwayMonths.toFixed(1);
  let roast = '';
  let prescription = '';

  if (r.remaining < 0) {
    roast = `首付+税装直接干穿钱包，还没拿到钥匙就倒欠 ${formatWan(Math.abs(r.remaining))}，这是打算靠光合作用交房租顺便还房贷？`;
    prescription = `快点下方「🔪灵魂砍价」或「🧧六个钱包」，把总价拉回 ${r.safeMaxPrice > 0 ? r.safeMaxPrice + ' 万以内' : '安全线'}！`;
  } else if (Number(input.down) < r.minDown) {
    roast = `首付连 15% 最低门槛（${r.minDown}万）都没够着，银行大门还没进就被保安礼貌请出来了。`;
    prescription = `先加点现金子弹，或点「🔪灵魂砍价」把总价降一档。`;
  } else if (r.monthlyNet < 0) {
    if (r.total === 0) {
      roast = `虽是全款无月供，但日常开销大于月收入，每月都在吃老本 ${formatWan(Math.abs(r.monthlyNet), 2)}，存款正在匀速蒸发。`;
      prescription = `当前没有房贷压力，重点是把日常开销压到月收入以内，或补充稳定现金流收入。`;
    } else {
      roast = `正常上班每月都在倒贴 ${formatWan(Math.abs(r.monthlyNet), 2)}，这不是买房，是给银行签了张每月自动放血契约。`;
      prescription = `月供太重了！试试砍价 20 万、点亮「🏦公积金护盾」或把日常开销收紧一点。`;
    }
  } else if (r.hasCollision && pStress.breach !== null) {
    const breachPhrase = pStress.breach === 0 ? '买后当月底线就直接破防' : `第 ${pStress.breach} 个月底线直接破防`;
    roast = `两年内买房叠加多件大事撞车，现金流正在演《速度与激情》，${breachPhrase}！`;
    prescription = `千万别把买房、养娃和大额消费挤在同一年，先点「🔒锁死救命钱」厚植现金垫。`;
  } else if (r.runwayMonths < 6) {
    roast = `一旦停薪只能硬撑 ${runwayStr} 个月，老板画的饼你连吐都不敢吐，钱包薄得像刚贴完的钢化膜。`;
    prescription = `安全线至少留够 12 个月救命钱！试试点「🔒锁死救命钱」或调低首付比例。`;
  } else if (r.remaining < reserveYuan) {
    roast =
      activeDebuffs.length > 0
        ? `买完当月余钱（${formatWan(r.remaining)}）就已跌穿 ${input.reserve} 万救命底线，又叠加 ${activeDebuffs.length} 项黑天鹅，属于开局残血硬刚 Boss！`
        : `还没等黑天鹅飞过来，买完当月余钱（${formatWan(r.remaining)}）就已经跌穿 ${input.reserve} 万救命底线，属于开局残血进副本！`;
    prescription = r.safeMaxDown >= r.minDown && Number(input.down) > r.safeMaxDown
      ? `点下方「🔒锁死救命钱」把首付压回 ${r.safeMaxDown} 万，先把应急血条补满！`
      : r.safeMaxPrice > 0 && r.safeMaxPrice < Number(input.price)
        ? `安全总价上限约 ${r.safeMaxPrice} 万，点「🔪灵魂砍价」或「🧧六个钱包」立马拉回安全线。`
        : `先点「🧧六个钱包」补厚现金，或把应急底线调到更贴近现状的档位。`;
  } else if (pStress.breach !== null && pStress.breach <= 12) {
    roast = `表面风平浪静，一吃黑天鹅暴击第 ${pStress.breach} 个月就破防！这套房容错率偏低，经不起半点职场闪失。`;
    prescription = r.safeMaxPrice > 0 && r.safeMaxPrice < Number(input.price)
      ? `按你现在家底，安全看房上限约 ${r.safeMaxPrice} 万；砍一刀预算底气立马回血。`
      : `试试点下方「🏦公积金护盾」或「🔪灵魂砍价」，给现金流多垫一层防弹衣。`;
  } else if (endCash < 0) {
    const breachHint = pStress.breach === 0 ? '买后当月就低于底线' : `第 ${pStress.breach} 个月跌破底线`;
    roast = `黑天鹅一砸下来，${breachHint}，3 年内现金彻底见底（末期 ${formatWan(endCash)}），抗风险能力告急！`;
    prescription = `先点「🔪灵魂砍价」或「🧧六个钱包」垫厚安全垫，别让一场意外击穿家庭现金流。`;
  } else if (r.pmtShare > 45) {
    roast = `月供一口吞掉全家 ${r.pmtShare}% 收入，发薪日还没捂热就进了银行口袋，喝杯奶茶都要做思想斗争。`;
    prescription = `把自掏月供压到收入 35% 以内才舒服，试试「🏦公积金护盾」或降低总价。`;
  } else if (r.highIncDep >= 80 && score < 75) {
    roast = `全家 ${r.highIncDep}% 靠一人输出，主力连感冒发烧请假都像在高空走钢丝，安全垫必须比双职工更厚。`;
    prescription =
      r.runwayMonths < 18
        ? `单核扛房建议至少备足 18 个月断收应急金，别把现金全砸进首付。`
        : `虽然当前断收能撑 ${runwayStr} 个月，但单核收入依赖过高，建议继续压低月供占比或备足 24 个月以上安全垫。`;
  } else if (score >= 90) {
    roast = isFairWeather
      ? `顺风初筛下月供仅占收入 ${r.pmtShare}%，停薪可撑 ${runwayStr} 个月——单笔房贷现金流底气很足，但尚未经过降薪、利率或大账单实测。`
      : `叠加 ${activeDebuffs.length} 项黑天鹅后月供仍仅占收入 ${r.pmtShare}%，停薪还能撑 ${runwayStr} 个月——连压力测试都砸不穿，主打一个硬核松弛！`;
    prescription = isFairWeather
      ? '顺风局过关！点「🎲抽命运盲盒」叠加两张黑天鹅，并在下方核对表外风险验验成色。'
      : '连黑天鹅都砸不穿你的血条，这套方案可以安心谈价（别忘了核对表外负债与保障）。';
  } else if (score >= 75) {
    roast = isFairWeather
      ? `顺风初筛下口袋留得住、月供咬得稳，初步现金流过关；但还没测过降薪、大账单或表外负债，别把顺风当稳赢。`
      : `口袋留得厚、月供咬得住，扛住 ${activeDebuffs.length} 项黑天鹅后仍能淡定续命，属于经受住压力测试的稳健配置。`;
    prescription = isFairWeather
      ? '顺风局过关！点一下「🎲抽命运盲盒」，测测职场变故或大账单下扛不扛得住。'
      : `当前已扛住 ${activeDebuffs.length} 项黑天鹅考验，可以点「+ 存进PK擂台」对比下一套房。`;
  } else if (score >= 60) {
    roast = `能上车，但别飘！平时紧平衡刚好够花，最怕买完突然遇上降薪或大账单——先留好后路再签字。`;
    prescription = `安全看房上限约 ${r.safeMaxPrice} 万，点下方回血 Buff 看看哪一招最省力。`;
  } else {
    roast = `底气只剩 ${score} 分，买完基本在财务钢丝上跳舞，生活品质会被房贷按在地上摩擦。`;
    prescription = `强烈建议点下方「🔪灵魂砍价」把总价降到 ${r.safeMaxPrice > 0 ? r.safeMaxPrice + ' 万左右' : '更轻档位'}再测！`;
  }

  // 4-Dimension visual meters
  const meters = [
    {
      key: 'safety',
      label: '安全垫血量',
      val: safety,
      max: 35,
      pct: Math.round((safety / 35) * 100),
      hint: `断收撑 ${runwayStr} 月`,
      tone: safety >= 26 ? 'mint' : safety >= 16 ? 'yellow' : 'coral',
    },
    {
      key: 'comfort',
      label: '月供松弛度',
      val: comfort,
      max: 25,
      pct: Math.round((comfort / 25) * 100),
      hint: `月供占收入 ${r.pmtShare}%`,
      tone: comfort >= 19 ? 'mint' : comfort >= 12 ? 'yellow' : 'coral',
    },
    {
      key: 'resilience',
      label: '抗暴击韧性',
      val: resilience,
      max: 25,
      pct: Math.round((resilience / 25) * 100),
      hint:
        pStress.breach === null
          ? isFairWeather
            ? '未叠黑天鹅（顺风初筛）'
            : '36月稳住不破防'
          : pStress.breach === 0
            ? '买后即破底线'
            : `第 ${pStress.breach} 月破防`,
      tone: resilience >= 19 ? 'mint' : resilience >= 11 ? 'yellow' : 'coral',
    },
    {
      key: 'independence',
      label: '抗单点依赖',
      val: independence,
      max: 15,
      pct: Math.round((independence / 15) * 100),
      hint: `主收入占比 ${r.highIncDep}%`,
      tone: independence >= 11 ? 'mint' : independence >= 7 ? 'yellow' : 'coral',
    },
  ];

  // 10-block RPG HP bar
  const filledBlocks = Math.round(score / 10);
  const hpBlocks = [];
  for (let b = 0; b < 10; b++) {
    hpBlocks.push({ idx: b, filled: b < filledBlocks });
  }

  const activeBuffs = [];
  if (input.lockReserveToDown) activeBuffs.push('lock_reserve');
  if (Number(input.fundOffset) > 0) activeBuffs.push('fund_shield');

  return {
    ok: true,
    score,
    rawScore,
    capReason,
    tier,
    mbtiCode,
    mbtiTitle: archetype.title,
    mbtiTag,
    roast,
    prescription,
    meters,
    hpBlocks,
    activeDebuffs,
    activeBuffs,
    activeDebuffCount: activeDebuffs.length,
    isFairWeather,
    severeBreach: pSevere.breach,
    severeEnding: pSevere.ending,
    severeHint,
    offBalanceRisks,
    offBalanceRiskCount,
    offBalanceWarning,
  };
}

export function buildShareTitle(rawInput, vmOrNull, confOrNull) {
  const vm = vmOrNull && vmOrNull.display ? vmOrNull : buildViewModel(rawInput);
  if (!vm || !vm.ok) return `${APP_NAME} · 测测你的买房底气有几分`;
  const conf = confOrNull && confOrNull.ok ? confOrNull : computeConfidenceScore(vm.input, vm);
  return `买房底气 ${conf.score} 分【${conf.mbtiCode}·${conf.mbtiTitle}】断收能撑 ${vm.display.runwayText}，敢来测吗？`;
}

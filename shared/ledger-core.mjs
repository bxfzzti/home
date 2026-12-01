export const DEFAULT_INPUT = Object.freeze({
  price: 300,
  down: 100,
  cash: 150,
  fees: 6,
  renovation: 20,
  type: 'mixed',
  method: 'annuity',
  fund: 80,
  years: 30,
  bankRate: 3.1,
  fundRate: 2.6,
  income: 2.5,
  expenses: 1,
  reserve: 20,
  drop: 50,
  fundMonthlyOffset: 0,
  pendingFundWithdraw: 0,
  tradeInEnabled: false,
  oldHomeValue: 0,
  oldHomeLoan: 0,
  oldHomeSellFee: 0,
  oldHomeDiscount: 0,
  eventEnabled: false,
  eventStartMonth: 6,
  eventDurationMonths: 12,
  eventIncomeDrop: 0,
  eventExpenseAdd: 0,
  eventOneTimeCost: 0,
  prepayEnabled: false,
  prepayMonth: 24,
  prepayAmount: 20,
});

export const LOAN_TYPES = Object.freeze([
  { value: 'mixed', label: '组合贷款' },
  { value: 'bank', label: '商业贷款' },
  { value: 'fund', label: '公积金贷款' },
]);

export const REPAY_METHODS = Object.freeze([
  { value: 'annuity', label: '等额本息' },
  { value: 'principal', label: '等额本金' },
]);

export const FIELD_LABELS = Object.freeze({
  price: '房屋总价（万元）',
  down: '首付（万元）',
  cash: '已到账现金（万元）',
  fees: '全部交易税费（万元）',
  renovation: '装修家具家电（万元）',
  fund: '公积金贷款（万元）',
  bankRate: '商贷年利率（%）',
  fundRate: '公积金年利率（%）',
  years: '贷款年限',
  income: '税后月收入（万元）',
  expenses: '买后其他月支出（万元）',
  reserve: '现金底线（万元）',
  drop: '收入降幅（%）',
});

export const SCENARIO_COLORS = Object.freeze(['#0071e3', '#bd7d25', '#9b739b']);

const BASE_SHARE_KEYS = [
  'price',
  'down',
  'cash',
  'fees',
  'renovation',
  'type',
  'method',
  'fund',
  'years',
  'bankRate',
  'fundRate',
  'income',
  'expenses',
  'reserve',
  'drop',
];

const EXTRA_SHARE_KEYS = [
  'fundMonthlyOffset',
  'pendingFundWithdraw',
  'tradeInEnabled',
  'oldHomeValue',
  'oldHomeLoan',
  'oldHomeSellFee',
  'oldHomeDiscount',
  'eventEnabled',
  'eventStartMonth',
  'eventDurationMonths',
  'eventIncomeDrop',
  'eventExpenseAdd',
  'eventOneTimeCost',
  'prepayEnabled',
  'prepayMonth',
  'prepayAmount',
];

const BOOL_KEYS = ['tradeInEnabled', 'eventEnabled', 'prepayEnabled'];

function toBool(v) {
  return v === true || v === 'true' || v === '1' || v === 1;
}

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

export function formatWan(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0 万';
  const wan = num / 10000;
  const fixed = Math.abs(wan).toFixed(2).replace(/\.?0+$/, '');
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

function loanByMonths(principal, annualRatePct, months, method = 'annuity') {
  if (months === 0 || principal <= 0) {
    return { payments: Array.from({ length: months }, () => ({ payment: 0, interest: 0, principal: 0, balance: 0 })), interest: 0 };
  }
  const rate = number(annualRatePct, '利率', 100) / 100 / 12;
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

function loanShortenTerm(principal, annualRatePct, origPayment, origPrincipalStep, method) {
  if (principal <= 0.01) {
    return { months: 0, interest: 0, firstPayment: 0 };
  }
  const rate = number(annualRatePct, '利率', 100) / 100 / 12;
  let balance = principal;
  let interest = 0;
  let months = 0;
  let firstPayment = 0;
  while (balance > 0.01 && months < 600) {
    const fee = balance * rate;
    let capital;
    if (method === 'principal') {
      capital = Math.min(balance, origPrincipalStep > 0 ? origPrincipalStep : balance);
    } else {
      const targetPay = origPayment > fee + 0.01 ? origPayment : balance + fee;
      capital = Math.min(balance, targetPay - fee);
    }
    const pay = capital + fee;
    if (months === 0) firstPayment = pay;
    balance = Math.max(0, balance - capital);
    interest += fee;
    months++;
  }
  return { months, interest, firstPayment };
}

export function loan(principal, rate, years, method = 'annuity') {
  principal = number(principal, '贷款');
  number(rate, '利率', 100);
  const months = number(years, '年限', 50) * 12;
  if (!Number.isInteger(months) || months < 1) {
    throw Error('贷款期限须为1至600个整月');
  }
  if (method !== 'annuity' && method !== 'principal') {
    throw Error('还款方式无效');
  }
  if (principal === 0) {
    return {
      payments: Array.from({ length: months }, () => ({
        payment: 0,
        interest: 0,
        principal: 0,
        balance: 0,
      })),
      interest: 0,
    };
  }
  return loanByMonths(principal, rate, months, method);
}

export function normalizeInput(raw = {}) {
  const p = { ...DEFAULT_INPUT, ...raw };
  for (const bk of BOOL_KEYS) {
    p[bk] = toBool(p[bk]);
  }
  const total = Number(p.price) - Number(p.down);
  if (p.type === 'bank') {
    p.fund = 0;
    p.fundRate = 0;
  } else if (p.type === 'fund') {
    p.fund = Number.isFinite(total) ? Math.max(0, total) : 0;
    p.bankRate = 0;
  }
  return p;
}

export function calculate(rawInput) {
  const input = normalizeInput(rawInput);
  const names = {
    price: '房屋总价',
    cash: '已到账现金',
    down: '首付',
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
    fundMonthlyOffset: '每月公积金冲还',
    pendingFundWithdraw: '计划提取公积金',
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

  let tradeInNet = 0;
  if (input.tradeInEnabled) {
    const oldVal = number(input.oldHomeValue, '旧房估值');
    const oldLoan = number(input.oldHomeLoan, '旧房剩余贷款');
    const oldFee = number(input.oldHomeSellFee, '卖房税费与中介费');
    const oldDisc = number(input.oldHomeDiscount, '降价压力幅', 100);
    tradeInNet = (oldVal * (1 - oldDisc / 100) - oldLoan - oldFee) * 10000;
  }

  let evStart = 1;
  let evDur = 0;
  let evDrop = 0;
  let evAdd = 0;
  let evOneTime = 0;
  if (input.eventEnabled) {
    evStart = number(input.eventStartMonth, '变化开始月份', 36);
    if (!Number.isInteger(evStart) || evStart < 1) {
      throw Error('变化开始月份须为1至36的整数');
    }
    evDur = number(input.eventDurationMonths, '变化持续月数', 36);
    if (!Number.isInteger(evDur) || evDur < 1) {
      throw Error('变化持续月数须为1至36的整数');
    }
    evDrop = number(input.eventIncomeDrop, '阶段月收入减少');
    evAdd = number(input.eventExpenseAdd, '阶段月支出增加');
    evOneTime = number(input.eventOneTimeCost, '阶段一次性大额支出');
  }

  const fundLoan = loan(p.fund * 10000, p.fundRate, p.years, input.method);
  const bankLoan = loan((total - p.fund) * 10000, p.bankRate, p.years, input.method);
  const payments = bankLoan.payments.map((x, i) => x.payment + fundLoan.payments[i].payment);
  const fundPayments = fundLoan.payments;
  const bankPayments = bankLoan.payments;

  const remaining = (p.cash - p.down - p.fees - p.renovation) * 10000 + tradeInNet;
  const remainingAfterPending = remaining + p.pendingFundWithdraw * 10000;
  const first = payments[0];
  const last = payments[payments.length - 1];
  const effectiveFirstOffset = Math.min(first, p.fundMonthlyOffset);
  const outOfPocketFirst = Math.max(0, first - p.fundMonthlyOffset);
  const outOfPocketLast = Math.max(0, last - p.fundMonthlyOffset);
  const monthlyNet = (p.income - p.expenses) * 10000 - outOfPocketFirst;

  const horizon = 36;
  const paths = [0, p.drop, 100].map((drop) => {
    let cash = remaining;
    const values = [cash];
    let breach = cash < p.reserve * 10000 ? 0 : null;
    for (let i = 0; i < horizon; i++) {
      const m = i + 1;
      const rawPay = payments[i] ?? 0;
      const payOut = rawPay > 0 ? Math.max(0, rawPay - p.fundMonthlyOffset) : 0;
      let monthIncome = p.income * (1 - drop / 100) * 10000;
      let monthExpense = p.expenses * 10000;
      if (input.eventEnabled && m >= evStart && m < evStart + evDur) {
        if (drop < 100) {
          monthIncome = Math.max(0, monthIncome - evDrop);
        }
        monthExpense += evAdd;
      }
      if (input.eventEnabled && m === evStart) {
        cash -= evOneTime * 10000;
      }
      cash += monthIncome - monthExpense - payOut;
      values.push(cash);
      if (breach === null && cash < p.reserve * 10000) breach = m;
    }
    return { drop, values, breach, ending: cash };
  });

  return {
    remaining,
    remainingAfterPending,
    tradeInNet,
    total: total * 10000,
    bank: (total - p.fund) * 10000,
    first,
    last,
    effectiveFirstOffset,
    outOfPocketFirst,
    outOfPocketLast,
    interest: fundLoan.interest + bankLoan.interest,
    monthlyNet,
    paths,
    payments,
    fundPayments,
    bankPayments,
  };
}

export function simulateTradeInStress(rawInput) {
  const input = normalizeInput(rawInput);
  if (!input.tradeInEnabled) return [];
  const oldVal = number(input.oldHomeValue, '旧房估值');
  const discounts = [0, 5, 10];
  return discounts.map((discount) => {
    const sim = calculate({ ...input, oldHomeDiscount: discount });
    return {
      discount,
      sellPriceWan: Math.round(oldVal * (1 - discount / 100) * 10) / 10,
      netProceeds: sim.tradeInNet,
      remaining: sim.remaining,
      remainingAfterPending: sim.remainingAfterPending,
      shortCash: sim.remaining < 0,
    };
  });
}

export function simulatePrepayment(rawInput) {
  const input = normalizeInput(rawInput);
  if (!input.prepayEnabled) return null;
  let month;
  let amountWan;
  try {
    month = number(input.prepayMonth, '提前还款月份', 600);
    amountWan = number(input.prepayAmount, '提前还款金额');
  } catch (e) {
    return { ok: false, error: e.message };
  }
  if (!Number.isInteger(month) || month < 1) {
    return { ok: false, error: '提前还款月份须为正整数' };
  }
  if (amountWan <= 0) {
    return { ok: false, error: '提前还款金额须大于0' };
  }
  const base = calculate(input);
  const totalMonths = base.payments.length;
  if (base.total <= 0) {
    return { ok: false, error: '当前无贷款，无需提前还款' };
  }
  if (month >= totalMonths) {
    return { ok: false, error: '提前还款月份须早于贷款总期数（第 ' + totalMonths + ' 个月）' };
  }

  const idx = month - 1;
  const remBank = base.bankPayments[idx].balance;
  const remFund = base.fundPayments[idx].balance;
  const remTotal = remBank + remFund;
  if (remTotal <= 0.01) {
    return { ok: false, error: '到该月份时贷款已还清' };
  }

  let paidInterest = 0;
  for (let i = 0; i <= idx; i++) {
    paidInterest +=
      (base.bankPayments[i].interest || 0) + (base.fundPayments[i].interest || 0);
  }
  const origRemInterest = Math.max(0, base.interest - paidInterest);
  const remMonths = totalMonths - month;

  const prepayYuan = Math.min(remTotal, amountWan * 10000);
  const bankPay = Math.min(remBank, prepayYuan);
  const fundPay = Math.min(remFund, prepayYuan - bankPay);
  const newBankBal = Math.max(0, remBank - bankPay);
  const newFundBal = Math.max(0, remFund - fundPay);

  const bankRed = loanByMonths(newBankBal, input.bankRate, remMonths, input.method);
  const fundRed = loanByMonths(newFundBal, input.fundRate, remMonths, input.method);
  const reduceInterest = bankRed.interest + fundRed.interest;
  const reduceFirst =
    (bankRed.payments[0]?.payment || 0) + (fundRed.payments[0]?.payment || 0);
  const nextOrigPayment = base.payments[month] || 0;

  const origBankPay = base.bankPayments[idx]?.payment || 0;
  const origFundPay = base.fundPayments[idx]?.payment || 0;
  const origBankStep =
    input.method === 'principal' && totalMonths > 0
      ? base.bank / totalMonths
      : 0;
  const origFundStep =
    input.method === 'principal' && totalMonths > 0
      ? (base.total - base.bank) / totalMonths
      : 0;

  const bankShort = loanShortenTerm(
    newBankBal,
    input.bankRate,
    origBankPay,
    origBankStep,
    input.method
  );
  const fundShort = loanShortenTerm(
    newFundBal,
    input.fundRate,
    origFundPay,
    origFundStep,
    input.method
  );
  const shortenInterest = bankShort.interest + fundShort.interest;
  const shortenRemMonths = Math.max(bankShort.months, fundShort.months);
  const shortenFirst = bankShort.firstPayment + fundShort.firstPayment;
  const bankMonthsReduced = remBank > 0 && bankPay > 0 ? Math.max(0, remMonths - bankShort.months) : 0;
  const fundMonthsReduced = remFund > 0 && fundPay > 0 ? Math.max(0, remMonths - fundShort.months) : 0;
  const bankOnlyShortened = bankPay > 0 && fundPay === 0 && remFund > 0;
  const effectiveMonthsReduced = bankOnlyShortened
    ? bankMonthsReduced
    : Math.max(0, remMonths - shortenRemMonths);
  const effectiveNewTotalMonths =
    month + (bankOnlyShortened ? bankShort.months : shortenRemMonths);

  let cashAtMonth = null;
  let cashAfterPrepay = null;
  let breachesReserve = false;
  if (month <= 36) {
    cashAtMonth = base.paths[0].values[month];
    cashAfterPrepay = cashAtMonth - prepayYuan;
    breachesReserve = cashAfterPrepay < Number(input.reserve) * 10000;
  }

  return {
    ok: true,
    prepayMonth: month,
    actualPrepayYuan: prepayYuan,
    remainingPrincipalBefore: remTotal,
    remainingPrincipalAfter: Math.max(0, remTotal - prepayYuan),
    reducePayment: {
      savedInterest: Math.max(0, origRemInterest - reduceInterest),
      newMonthlyPayment: reduceFirst,
      monthlyReduction: Math.max(0, nextOrigPayment - reduceFirst),
      newTotalMonths: totalMonths,
    },
    shortenTerm: {
      savedInterest: Math.max(0, origRemInterest - shortenInterest),
      newMonthlyPayment: shortenFirst,
      monthsReduced: effectiveMonthsReduced,
      newTotalMonths: effectiveNewTotalMonths,
      bankOnlyShortened,
      bankMonthsReduced,
      fundMonthsReduced,
    },
    cashAtMonth,
    cashAfterPrepay,
    breachesReserve,
  };
}

export function estimateTaxesAndFees(params = {}) {
  const price = number(params.price, '房屋总价');
  const isFirstHome = params.isFirstHome !== false && params.isFirstHome !== 'false';
  const isOver140 = params.isOver140 === true || params.isOver140 === 'true';
  const agentPct = number(params.agentPct !== undefined ? params.agentPct : 1, '中介费比例', 10);
  const miscWan = number(params.miscWan !== undefined ? params.miscWan : 0.5, '杂费', 50);

  let deedTaxRatePct = 1;
  if (isOver140) {
    deedTaxRatePct = isFirstHome ? 1.5 : 2;
  }
  const deedTaxWan = Math.round(price * (deedTaxRatePct / 100) * 100) / 100;
  const agentFeeWan = Math.round(price * (agentPct / 100) * 100) / 100;
  const totalWan = Math.round((deedTaxWan + agentFeeWan + miscWan) * 10) / 10;

  return {
    deedTaxRatePct,
    deedTaxWan,
    agentFeeWan,
    miscWan,
    totalWan,
  };
}

export function estimateMaxBudget(rawParams = {}) {
  try {
    const cash = number(rawParams.cash, '可用现金');
    const renovation = number(rawParams.renovation !== undefined ? rawParams.renovation : 20, '装修费用');
    const reserve = number(rawParams.reserve !== undefined ? rawParams.reserve : 20, '现金底线');
    const maxOut = number(
      rawParams.maxMonthlyOutOfPocket !== undefined ? rawParams.maxMonthlyOutOfPocket : 8000,
      '月供自掏上限'
    );
    const fundMonthlyOffset = number(
      rawParams.fundMonthlyOffset !== undefined ? rawParams.fundMonthlyOffset : 0,
      '每月公积金冲还'
    );
    const type = rawParams.type || 'mixed';
    const method = rawParams.method || 'annuity';
    const fundCap = number(rawParams.fund !== undefined ? rawParams.fund : 80, '公积金可贷额度');
    const bankRate = number(rawParams.bankRate !== undefined ? rawParams.bankRate : 3.1, '商贷利率', 100);
    const fundRate = number(rawParams.fundRate !== undefined ? rawParams.fundRate : 2.6, '公积金利率', 100);
    const years = number(rawParams.years !== undefined ? rawParams.years : 30, '贷款年限', 50);
    if (!Number.isInteger(years * 12) || years < 1) {
      throw Error('贷款年限须为1至50年');
    }
    const feesRatePct = number(rawParams.feesRatePct !== undefined ? rawParams.feesRatePct : 2, '税费比例', 30);
    const minDownRatioPct = number(
      rawParams.minDownRatioPct !== undefined ? rawParams.minDownRatioPct : 15,
      '最低首付比例',
      100
    );

    const netCashForDownAndFees = cash - renovation - reserve;
    if (netCashForDownAndFees <= 0) {
      return {
        ok: false,
        error: '可用现金扣除装修和现金底线后不足，无法反推总价；请调低装修/底线或增加现金。',
      };
    }

    const evaluatePrice = (price) => {
      if (price <= 0) return { feasible: false };
      const fees = price * (feesRatePct / 100);
      const minDown = price * (minDownRatioPct / 100);
      const maxDownFromCash = netCashForDownAndFees - fees;
      if (maxDownFromCash < minDown) {
        return { feasible: false, cashFail: true, payFail: false };
      }
      const down = Math.min(price, maxDownFromCash);
      const totalLoan = Math.max(0, price - down);
      let fundLoanWan = 0;
      if (type === 'fund') {
        if (fundCap > 0 && totalLoan > fundCap) {
          return { feasible: false, cashFail: false, payFail: true, fundCapFail: true };
        }
        fundLoanWan = totalLoan;
      } else if (type === 'mixed') {
        fundLoanWan = Math.min(fundCap, totalLoan);
      }
      const bankLoanWan = Math.max(0, totalLoan - fundLoanWan);
      const fundSch = loan(fundLoanWan * 10000, fundRate, years, method);
      const bankSch = loan(bankLoanWan * 10000, bankRate, years, method);
      const firstPayment = (fundSch.payments[0]?.payment || 0) + (bankSch.payments[0]?.payment || 0);
      const outOfPocketFirst = Math.max(0, firstPayment - fundMonthlyOffset);
      if (outOfPocketFirst > maxOut + 0.5) {
        return { feasible: false, cashFail: false, payFail: true };
      }
      return {
        feasible: true,
        price,
        down: Math.round(down * 10) / 10,
        fees: Math.round(fees * 10) / 10,
        totalLoan: Math.round(totalLoan * 10) / 10,
        fundLoan: Math.round(fundLoanWan * 10) / 10,
        firstPayment,
        outOfPocketFirst,
        remainingCash: (cash - down - fees - renovation) * 10000,
      };
    };

    let lo = 0;
    let hi = 10000;
    for (let i = 0; i < 45; i++) {
      const mid = (lo + hi) / 2;
      if (evaluatePrice(mid).feasible) lo = mid;
      else hi = mid;
    }

    const maxPrice = Math.floor(lo);
    const best = evaluatePrice(maxPrice);
    if (!best.feasible || maxPrice <= 0) {
      return {
        ok: false,
        error: '按当前现金、底线和月供上限无法匹配有效购房方案，请适当放宽条件。',
      };
    }

    const probe = evaluatePrice(maxPrice + 2);
    let limitingFactor = '现金与月供均已接近上限';
    if (probe.fundCapFail) {
      limitingFactor = '纯公积金可贷额度上限（' + fundCap + ' 万）';
    } else if (probe.cashFail && !probe.payFail) {
      limitingFactor = '首付+税费+装修后可用现金（卡在现金底线）';
    } else if (probe.payFail && !probe.cashFail) {
      limitingFactor = '可接受每月自掏月供上限（' + formatYuan(maxOut) + ' 元）';
    }

    const tiers = [
      { label: '稳健留余（85%）', ratio: 0.85 },
      { label: '均衡看房（92%）', ratio: 0.92 },
      { label: '预算上限（100%）', ratio: 1.0 },
    ].map((t) => {
      const tierPrice = Math.max(1, Math.floor(maxPrice * t.ratio));
      const fees = tierPrice * (feesRatePct / 100);
      const minDown = tierPrice * (minDownRatioPct / 100);
      const maxLoanAllow =
        type === 'fund' && fundCap > 0
          ? Math.min(fundCap, tierPrice - minDown)
          : Math.max(0, tierPrice - minDown);
      const preferredDown = Math.min(
        tierPrice,
        Math.max(minDown, Math.min(netCashForDownAndFees - fees, tierPrice - maxLoanAllow))
      );
      const ev = evaluatePrice(tierPrice);
      const downUsed = ev.feasible ? ev.down : Math.round(preferredDown * 10) / 10;
      const loanUsed = Math.max(0, Math.round((tierPrice - downUsed) * 10) / 10);
      const fundUsed =
        type === 'bank' ? 0 : type === 'fund' ? loanUsed : Math.min(fundCap, loanUsed);
      const f1 = loan(fundUsed * 10000, fundRate, years, method).payments[0]?.payment || 0;
      const b1 = loan(Math.max(0, loanUsed - fundUsed) * 10000, bankRate, years, method).payments[0]?.payment || 0;
      const pay = f1 + b1;
      return {
        label: t.label,
        price: tierPrice,
        down: downUsed,
        totalLoan: loanUsed,
        firstPayment: pay,
        outOfPocketFirst: Math.max(0, pay - fundMonthlyOffset),
        remainingCash: (cash - downUsed - fees - renovation) * 10000,
      };
    });

    return {
      ok: true,
      maxPrice,
      recommendedDown: best.down,
      maxLoan: best.totalLoan,
      fundLoan: best.fundLoan,
      estimatedFees: best.fees,
      firstPayment: best.firstPayment,
      outOfPocketFirst: best.outOfPocketFirst,
      remainingCash: best.remainingCash,
      limitingFactor,
      tiers,
    };
  } catch (e) {
    return {
      ok: false,
      error: e && e.message ? e.message : '预算参数有误',
    };
  }
}

export function buildViewModel(rawInput) {
  const input = normalizeInput(rawInput);
  try {
    const result = calculate(input);
    const reserveYuan = Number(input.reserve) * 10000;
    const gap = result.remaining - reserveYuan;
    const cashNote =
      result.remaining < 0
        ? '当前现金不足：支付首付和费用还差 ' +
          formatWan(-result.remaining) +
          '。此方案尚未资金闭合，以下曲线仅展示缺口演变。'
        : gap < 0
          ? '买后现金比你设定的底线少 ' +
            formatWan(-gap) +
            '，可比较更低首付或更低总价。'
          : '买后现金高于你设定的底线 ' +
            formatWan(gap) +
            '。现金底线尚未从余额中扣除。';

    const labels = ['正常收入', '收入下降 ' + input.drop + '%', '零收入'];
    const scenarioNotes = result.paths.map((s, i) => ({
      label: labels[i],
      color: SCENARIO_COLORS[i],
      text:
        labels[i] +
        '：3年后 ' +
        formatWan(s.ending) +
        '；' +
        (s.breach === null
          ? '36个月内未低于所设底线'
          : s.breach === 0
            ? '买后立即低于所设底线'
            : '第 ' + s.breach + ' 个月低于所设底线'),
    }));

    const hasOffset = Number(input.fundMonthlyOffset) > 0;
    const hasPending = Number(input.pendingFundWithdraw) > 0;

    const comparisons = [-10, 0, 10].map((delta) => {
      const down = Number(input.down) + delta;
      const card = {
        delta,
        isCurrent: delta === 0,
        eyebrow: delta === 0 ? '当前方案' : delta < 0 ? '少付 10 万首付' : '多付 10 万首付',
        title: '首付 ' + down + ' 万',
        ok: false,
        rows: [],
        warning: '',
        error: '',
      };
      try {
        const total = Number(input.price) - down;
        const fund =
          input.type === 'bank'
            ? 0
            : input.type === 'fund'
              ? total
              : Math.min(Number(input.fund), Math.max(0, total));
        const comp = calculate({ ...input, down, fund });
        card.ok = true;
        card.rows = [
          { label: '首月还款', value: formatYuan(comp.first) + ' 元' },
          ...(hasOffset
            ? [{ label: '实际自掏', value: formatYuan(comp.outOfPocketFirst) + ' 元' }]
            : []),
          {
            label: hasPending ? '提取前现金' : '买后现金',
            value: formatWan(comp.remaining),
          },
          ...(hasPending
            ? [{ label: '提取后现金', value: formatWan(comp.remainingAfterPending) }]
            : []),
          { label: '全期利息', value: formatWan(comp.interest) },
        ];
        if (comp.remaining < 0) {
          card.warning = '现金不足，方案有资金缺口';
        }
      } catch {
        card.error = '该首付超出房价或有效范围';
      }
      return card;
    });

    const allValues = result.paths.reduce((acc, s) => acc.concat(s.values), [reserveYuan, 0]);
    const minVal = Math.min.apply(null, allValues);
    const maxVal = Math.max.apply(null, allValues);

    const tradeInStress = input.tradeInEnabled ? simulateTradeInStress(input) : [];
    const prepay = input.prepayEnabled ? simulatePrepayment(input) : null;
    const eventWindow = input.eventEnabled
      ? {
          start: Number(input.eventStartMonth),
          end: Math.min(
            36,
            Number(input.eventStartMonth) + Number(input.eventDurationMonths) - 1
          ),
        }
      : null;

    return {
      ok: true,
      error: '',
      input,
      result,
      display: {
        paymentTitle:
          input.method === 'principal' ? '首月还款 · 此后逐月递减' : '每月还款 · 等额本息',
        monthlyText: formatYuan(result.first),
        loanDetail:
          '商业贷款 ' +
          formatWan(result.bank) +
          ' · 公积金 ' +
          formatWan(Number(input.fund) * 10000) +
          (input.method === 'principal' ? ' · 末月 ' + formatYuan(result.last) + ' 元' : ''),
        remainingText: formatWan(result.remaining),
        surplusText: formatWan(result.monthlyNet),
        totalText: formatWan(result.total),
        interestText: formatWan(result.interest),
        cashNote,
        cashNoteWarning: gap < 0,
        dropLabel: '收入下降 ' + input.drop + '%',
        scenarioNotes,
      },
      advanced: {
        hasOffset,
        hasPending,
        hasTradeIn: input.tradeInEnabled,
        hasEvent: input.eventEnabled,
        hasPrepay: input.prepayEnabled,
        outOfPocketText: formatYuan(result.outOfPocketFirst),
        offsetUsedText: formatYuan(result.effectiveFirstOffset),
        remainingAfterPendingText: formatWan(result.remainingAfterPending),
        tradeInNetText: formatWan(result.tradeInNet),
        tradeInStress,
        prepay,
        eventWindow,
      },
      comparisons,
      chart: {
        reserve: reserveYuan,
        minVal,
        maxVal,
        span: maxVal - minVal || 1,
        eventWindow,
        paths: result.paths.map((s, i) => ({
          label: labels[i],
          color: SCENARIO_COLORS[i],
          values: s.values,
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
      advanced: null,
      comparisons: [],
      chart: null,
    };
  }
}

export function buildSummaryText(rawInput, result, options = {}) {
  const input = normalizeInput(rawInput);
  const platform = options.platform === 'miniprogram' ? '小程序' : '网页';
  const now = options.timestamp || new Date().toLocaleString('zh-CN');
  const lines = [
    '买房小账本 · 条件测算',
    now,
    ...Object.entries(FIELD_LABELS).map(([k, v]) => v + '：' + input[k]),
    '还款方式：' + (input.method === 'annuity' ? '等额本息' : '等额本金'),
    '银行总月供：' + formatYuan(result.first) + '元',
  ];
  if (Number(input.fundMonthlyOffset) > 0) {
    lines.push('每月公积金冲还：' + formatYuan(input.fundMonthlyOffset) + '元（工资卡实际自掏 ' + formatYuan(result.outOfPocketFirst) + '元）');
  }
  lines.push('全期利息：' + formatWan(result.interest));
  if (input.tradeInEnabled) {
    lines.push(
      '卖旧买新净得款：' +
        formatWan(result.tradeInNet) +
        '（旧房估值 ' +
        input.oldHomeValue +
        '万 / 降价压力 ' +
        input.oldHomeDiscount +
        '% / 旧贷 ' +
        input.oldHomeLoan +
        '万 / 卖房税费 ' +
        input.oldHomeSellFee +
        '万）'
    );
  }
  if (Number(input.pendingFundWithdraw) > 0) {
    lines.push(
      '提取到账前剩余现金：' +
        formatWan(result.remaining) +
        '；计划提取 ' +
        input.pendingFundWithdraw +
        '万到账后：' +
        formatWan(result.remainingAfterPending)
    );
  } else {
    lines.push('买后现金：' + formatWan(result.remaining));
  }
  if (input.eventEnabled) {
    lines.push(
      '未来3年阶段事件：第 ' +
        input.eventStartMonth +
        ' 个月起持续 ' +
        input.eventDurationMonths +
        ' 个月，月收入减少 ' +
        formatYuan(input.eventIncomeDrop) +
        '元、月支出增加 ' +
        formatYuan(input.eventExpenseAdd) +
        '元、一次性支出 ' +
        input.eventOneTimeCost +
        '万'
    );
  }
  lines.push(
    ...result.paths.map(
      (s) =>
        '收入下降' +
        s.drop +
        '%：36个月后现金' +
        formatWan(s.ending) +
        '；低于底线月份：' +
        (s.breach ?? '期间未触及')
    )
  );
  if (input.prepayEnabled) {
    const prepay = simulatePrepayment(input);
    if (prepay && prepay.ok) {
      lines.push(
        '提前还款模拟（第 ' +
          prepay.prepayMonth +
          ' 个月还 ' +
          formatWan(prepay.actualPrepayYuan) +
          '）：缩短年限省息 ' +
          formatWan(prepay.shortenTerm.savedInterest) +
          '（少还 ' +
          prepay.shortenTerm.monthsReduced +
          ' 个月）；减少月供省息 ' +
          formatWan(prepay.reducePayment.savedInterest) +
          '（月供降至 ' +
          formatYuan(prepay.reducePayment.newMonthlyPayment) +
          '元）'
      );
    }
  }
  lines.push(
    '按给定固定利率、固定其他收支、零投资收益测算。银行实际按日计息及舍入可能不同。未核实审批额度和当地政策。' +
      platform +
      '测算不代表完整家庭规划或买卖建议。'
  );
  return lines.join('\n');
}

export function buildAiPromptText(rawInput, vm) {
  const input = normalizeInput(rawInput);
  if (!vm || !vm.ok) return '';
  const r = vm.result;
  const adv = vm.advanced || {};
  const facts = [
    `- 房屋总价：${input.price} 万元，首付：${input.down} 万元，已到账可用现金：${input.cash} 万元，交易税费：${input.fees} 万元，装修家具家电：${input.renovation} 万元`,
    `- 贷款结构：${input.type === 'mixed' ? '组合贷' : input.type === 'bank' ? '纯商贷' : '纯公积金'} / ${input.method === 'annuity' ? '等额本息' : '等额本金'}，${input.years} 年，商贷 ${formatWan(r.bank)}（${input.bankRate}%），公积金 ${formatWan(Number(input.fund) * 10000)}（${input.fundRate}%）`,
    `- 银行首月总月供：${formatYuan(r.first)} 元` +
      (adv.hasOffset ? `；每月公积金冲还 ${formatYuan(input.fundMonthlyOffset)} 元，实际工资卡自掏 ${adv.outOfPocketText} 元` : ''),
    `- 买后剩余现金：${formatWan(r.remaining)}` +
      (adv.hasPending ? `（另有计划提取公积金 ${input.pendingFundWithdraw} 万元，到账后 ${adv.remainingAfterPendingText}）` : ''),
    `- 家庭税后月收入：${input.income} 万元，买后其他月支出：${input.expenses} 万元，设定现金底线：${input.reserve} 万元`,
    ...vm.display.scenarioNotes.map((s) => `- ${s.text}`),
  ];
  if (adv.hasTradeIn) {
    facts.push(
      `- 卖旧买新置换：旧房估值 ${input.oldHomeValue} 万、剩余旧贷 ${input.oldHomeLoan} 万、卖房费用 ${input.oldHomeSellFee} 万、按降价 ${input.oldHomeDiscount}% 计净得 ${adv.tradeInNetText}`
    );
  }
  if (adv.hasEvent) {
    facts.push(
      `- 阶段性收支变化：第 ${input.eventStartMonth} 个月起持续 ${input.eventDurationMonths} 个月，月收入减 ${input.eventIncomeDrop} 元、月支出加 ${input.eventExpenseAdd} 元、起始一次性支出 ${input.eventOneTimeCost} 万元`
    );
  }
  if (adv.hasPrepay && adv.prepay && adv.prepay.ok) {
    facts.push(
      `- 提前还款计划：第 ${adv.prepay.prepayMonth} 个月还 ${formatWan(adv.prepay.actualPrepayYuan)}，缩短年限可省息 ${formatWan(adv.prepay.shortenTerm.savedInterest)}，减少月供可省息 ${formatWan(adv.prepay.reducePayment.savedInterest)}`
    );
  }

  return [
    '请你作为「家庭重大决策规划助手（不焦虑、重现金流与选择权）」，结合下面我刚用「买房小账本」算出的条件数据进行深度分析：',
    '',
    '【我的当前测算数据】',
    ...facts,
    '',
    '【请遵循以下分析要求】',
    '1. 不要直接给我“可以买/不能买”的买卖建议，也不要套用“月供不能超收入 50%”这种一刀切比例。',
    '2. 请复用以上已知数字，如果还需要补充关键家庭条件（如：换房最想解决的核心问题、配偶收入稳定性、未来 3 年子女入学或养老节点、高收入安全窗口还有几年），请只追问最多 3 个最影响结论的问题；可以先按已知数字给一版条件化判断。',
    '3. 请明确指出：在什么条件下这个方案是稳妥的？最脆弱的现金流时间窗口是第几个月？首付多付/少付或等待置换时应该看哪条红线？',
  ].join('\n');
}

export function encodeShareQuery(rawInput) {
  const input = normalizeInput(rawInput);
  const parts = BASE_SHARE_KEYS.map(
    (k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(input[k]))
  );
  for (const k of EXTRA_SHARE_KEYS) {
    const val = input[k];
    if (val !== DEFAULT_INPUT[k]) {
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(BOOL_KEYS.includes(k) ? (val ? '1' : '0') : String(val)));
    }
  }
  return parts.join('&');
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
  for (const k of BASE_SHARE_KEYS.concat(EXTRA_SHARE_KEYS)) {
    if (map[k] !== undefined && map[k] !== '') {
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
      } else if (BOOL_KEYS.includes(k)) {
        out[k] = toBool(map[k]);
        matched++;
      } else {
        const n = Number(map[k]);
        if (Number.isFinite(n) && n >= 0) {
          out[k] = n;
          matched++;
        }
      }
    }
  }
  return matched > 0 ? { ...DEFAULT_INPUT, ...out } : null;
}

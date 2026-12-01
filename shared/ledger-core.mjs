export const APP_NAME = '房贷现金流计算器';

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
  income: 2.5,
  mandatory: 0.7,
  flex: 0.3,
  expenses: 1,
  reserve: 20,
  drop: 40,
  lockReserveToDown: false,
  careerOn: true,
  careerMode: 'drop40', // 'drop40' | 'drop60' | 'spouse0'
  careerMonth: 1,
  eduOn: false,
  eduTier: 0.35, // 0.15 | 0.35 | 0.80
  eduKids: 1,
  eduMonth: 1,
  oneOffOn: false,
  oneOffAmt: 10,
  oneOffMonth: 12,
  rateOn: false,
  rateHike: 0.5,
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
  'mandatory',
  'flex',
  'reserve',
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
];

const BOOL_KEYS = new Set(['lockReserveToDown', 'careerOn', 'eduOn', 'oneOffOn', 'rateOn']);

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

  // Support both legacy (fees + renovation, income, expenses) and v7 split fields
  if (raw.extra === undefined && (raw.fees !== undefined || raw.renovation !== undefined)) {
    p.extra = (Number(raw.fees ?? p.fees) || 0) + (Number(raw.renovation ?? p.renovation) || 0);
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
  const cashNum = Number(p.cash);
  const extraNum = Number(p.extra);
  const reserveNum = Number(p.reserve);

  if (p.lockReserveToDown && Number.isFinite(priceNum) && Number.isFinite(cashNum)) {
    const safeMaxDown = Math.max(
      0,
      Math.min(priceNum, Math.round(cashNum - (Number.isFinite(extraNum) ? extraNum : 0) - (Number.isFinite(reserveNum) ? reserveNum : 0)))
    );
    p.down = safeMaxDown;
  }

  const total = Number(p.price) - Number(p.down);
  if (p.type === 'bank') {
    p.fund = 0;
    p.fundRate = 0;
  } else if (p.type === 'fund') {
    p.fund = Number.isFinite(total) ? Math.max(0, total) : 0;
    p.bankRate = 0;
  } else if (Number.isFinite(total) && Number(p.fund) > Math.max(0, total)) {
    p.fund = Math.max(0, total);
  }

  p.income = (Number(p.primaryInc) || 0) + (Number(p.spouseInc) || 0);
  p.expenses = (Number(p.mandatory) || 0) + (Number(p.flex) || 0);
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
      cash += (p.income * (1 - drop / 100) - p.expenses) * 10000 - (payments[i] ?? 0);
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

export function buildViewModel(rawInput) {
  const input = normalizeInput(rawInput);
  try {
    const price = number(input.price, '房屋总价');
    const down = number(input.down, '首付金额');
    const years = number(input.years, '贷款年限', 50);
    const bankRate = number(input.bankRate, '商贷利率', 100);
    const fundRate = number(input.fundRate, '公积金利率', 100);
    const cash = number(input.cash, '手头可用现金');
    const extra = number(input.extra, '税费与装修');
    const primaryInc = number(input.primaryInc, '主收入');
    const spouseInc = number(input.spouseInc, '伴侣/其他月收入');
    const mandatory = number(input.mandatory, '固定月支出');
    const flex = number(input.flex, '日常浮动支出');
    const reserve = number(input.reserve, '应急现金底线');

    if (price <= 0) throw Error('房屋总价须大于 0');
    if (down > price) throw Error('首付金额不能超过房屋总价');

    const totalLoan = Math.max(0, price - down);
    const fundLoan =
      input.type === 'bank'
        ? 0
        : input.type === 'fund'
          ? totalLoan
          : Math.min(totalLoan, number(input.fund, '公积金贷款'));
    const bankLoan = totalLoan - fundLoan;

    const fundRes = loan(fundLoan * 10000, input.type === 'bank' ? 0 : fundRate, years, input.method);
    const bankRes = loan(bankLoan * 10000, input.type === 'fund' ? 0 : bankRate, years, input.method);
    const payments = bankRes.payments.map((x, i) => x.payment + fundRes.payments[i].payment);
    const firstPmt = payments[0] || 0;
    const lastPmt = payments[payments.length - 1] || 0;
    const interest = fundRes.interest + bankRes.interest;

    const altMethod = input.method === 'annuity' ? 'principal' : 'annuity';
    const altFund = loan(fundLoan * 10000, input.type === 'bank' ? 0 : fundRate, years, altMethod);
    const altBank = loan(bankLoan * 10000, input.type === 'fund' ? 0 : bankRate, years, altMethod);
    const altFirst = (altFund.payments[0]?.payment || 0) + (altBank.payments[0]?.payment || 0);

    const remaining = (cash - down - extra) * 10000;
    const totalInc = primaryInc + spouseInc;
    const eduTier = Number(input.eduTier) || 0.35;
    const eduKids = Math.max(1, Math.round(Number(input.eduKids) || 1));
    const eduMonth = Math.max(1, Math.round(Number(input.eduMonth) || 1));
    const eduMonthly = eduTier * eduKids;
    const baseEduMonth = input.eduOn && eduMonth === 1 ? eduMonthly : 0;

    const mandatoryMonthly = (mandatory + baseEduMonth) * 10000 + firstPmt;
    const totalSpendMonthly = (mandatory + flex + baseEduMonth) * 10000 + firstPmt;
    const monthlySurplus = totalInc * 10000 - totalSpendMonthly;
    const runwayMonths = mandatoryMonthly > 0 ? Math.max(0, remaining / mandatoryMonthly) : 99;
    const highIncDep = totalInc > 0 ? Math.round((Math.max(primaryInc, spouseInc) / totalInc) * 100) : 0;
    const pmtShare = totalInc > 0 ? Math.round((firstPmt / (totalInc * 10000)) * 100) : 100;
    const reserveYuan = reserve * 10000;
    const safeMaxDown = Math.max(0, Math.min(price, Math.round(cash - extra - reserve)));
    const overSafeDown = Math.max(0, Math.round(down - safeMaxDown));

    // Career / OneOff / Rate hike shocks
    const careerMonth = Math.max(1, Math.round(Number(input.careerMonth) || 1));
    const oneOffAmt = Math.max(0, Number(input.oneOffAmt) || 10);
    const oneOffMonth = Math.max(1, Math.round(Number(input.oneOffMonth) || 12));
    const rateHike = Math.max(0, Number(input.rateHike) || 0.5);

    const fHike = loan(fundLoan * 10000, input.type === 'bank' ? 0 : fundRate, years, input.method);
    const bHike = loan(bankLoan * 10000, input.type === 'fund' ? 0 : bankRate + (input.rateOn ? rateHike : 0), years, input.method);

    function simPath(kind) {
      let c = remaining;
      const values = [c];
      let breach = c < reserveYuan ? 0 : null;
      for (let m = 1; m <= 36; m++) {
        let inc = totalInc;
        let spend = mandatory + flex;
        let pmt = payments[m - 1] ?? 0;
        let oneOff = 0;

        if (input.eduOn && m >= eduMonth) spend += eduMonthly;

        if (kind === 'STRESS') {
          if (input.careerOn && m >= careerMonth) {
            if (input.careerMode === 'drop40') inc -= primaryInc * 0.4;
            else if (input.careerMode === 'drop60') inc -= primaryInc * 0.6;
            else inc -= spouseInc > 0 ? spouseInc : primaryInc * 0.5;
          }
          inc = Math.max(0, inc);
          if (input.rateOn) pmt = (fHike.payments[m - 1]?.payment || 0) + (bHike.payments[m - 1]?.payment || 0);
          if (input.oneOffOn && m === oneOffMonth) oneOff = oneOffAmt * 10000;
        } else if (kind === 'SEVERE') {
          inc = 0;
          spend = mandatory + (input.eduOn && m >= eduMonth ? eduMonthly : 0);
          if (input.rateOn) pmt = (fHike.payments[m - 1]?.payment || 0) + (bHike.payments[m - 1]?.payment || 0);
          if (input.oneOffOn && m === oneOffMonth) oneOff = oneOffAmt * 10000;
        }

        c += (inc - spend) * 10000 - pmt - oneOff;
        values.push(c);
        if (breach === null && c < reserveYuan) breach = m;
      }
      return { kind, values, breach, ending: c };
    }

    const pNormal = simPath('NORMAL');
    const pStress = simPath('STRESS');
    const pSevere = simPath('SEVERE');
    const rawPaths = [pNormal, pStress, pSevere];

    const cModeText =
      input.careerMode === 'drop40'
        ? '主收入降 40%'
        : input.careerMode === 'drop60'
          ? '主收入降 60%'
          : '一方收入归零';
    const eTierName =
      eduTier <= 0.16 ? '基础公办' : eduTier <= 0.4 ? '公办+兴趣' : '民办/国际';

    const events24m = ['买房大额支出'];
    if (input.careerOn && careerMonth <= 24) events24m.push(`${cModeText}（第${careerMonth}月）`);
    if (input.eduOn && eduMonth <= 24) events24m.push(`教育开销上升（第${eduMonth}月）`);
    if (input.oneOffOn && oneOffMonth <= 24) events24m.push(`大额支出${oneOffAmt}万（第${oneOffMonth}月）`);
    const hasCollision = events24m.length >= 3;

    const activeCount = [input.careerOn, input.eduOn, input.oneOffOn, input.rateOn].filter(Boolean).length;

    let risk = 'safe';
    let riskText = '风险可控';
    if (remaining < 0 || monthlySurplus < 0 || runwayMonths < 6) {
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
      : monthlySurplus < 0
        ? '告急'
        : pStress.breach !== null && pStress.breach <= 18
          ? '偏紧'
          : '充裕';

    const checkup = [
      { label: '应急资金安全度', level: liqLvl, detail: `断收能撑 ${runwayMonths.toFixed(1)} 个月` },
      {
        label: '抗降薪/变故能力',
        level: jobLvl,
        detail: pStress.breach === null ? '3年内未破底线' : `第 ${pStress.breach} 个月触底`,
      },
      { label: '月供轻松度', level: houseLvl, detail: `占全家收入 ${pmtShare}%` },
      {
        label: '教育预算承受度',
        level: eduLvl,
        detail: input.eduOn ? `${eduMonthly.toFixed(2)}万/月` : '未开启',
      },
    ];

    const replanNote =
      remaining < reserveYuan
        ? `重算提醒：当前买完手里余钱低于底线 ${reserve} 万，可点上方「一键把首付调至 ${safeMaxDown} 万」或打开「联动首付」自动平衡。`
        : pStress.breach !== null
          ? `重算提醒：在叠加所选风险后，第 ${pStress.breach} 个月会跌破应急底线；如需做更细致的换房、多孩或多年期规划，建议点下方「带当前数据问 AI」。`
          : `当前方案通过 36 个月压力测试：如需结合卖旧买新、学区或 3–10 年长期规划，可一键复制当前数据让 AI 接着分析。`;

    const allValues = rawPaths.reduce((acc, s) => acc.concat(s.values), [reserveYuan, 0]);
    const minVal = Math.min.apply(null, allValues);
    const maxVal = Math.max.apply(null, allValues);

    return {
      ok: true,
      error: '',
      input,
      result: {
        remaining,
        total: totalLoan * 10000,
        bank: bankLoan * 10000,
        fund: fundLoan * 10000,
        first: firstPmt,
        last: lastPmt,
        interest,
        monthlyNet: monthlySurplus,
        runwayMonths,
        highIncDep,
        pmtShare,
        safeMaxDown,
        overSafeDown,
        hasCollision,
        events24m,
        risk,
        riskText,
        paths: rawPaths,
      },
      display: {
        payLabel: `${input.method === 'principal' ? '首月还款 · 等额本金' : '每月还款 · 等额本息'} · ${years}年`,
        monthlyText: formatYuan(firstPmt),
        heroSub:
          input.method === 'annuity'
            ? `贷款 ${totalLoan} 万（${splitText}）· 换等额本金首月 ${formatYuan(altFirst)} 元`
            : `贷款 ${totalLoan} 万（${splitText}）· 末月递减至 ${formatYuan(lastPmt)} 元`,
        totalLoanText: `贷款本金 ${totalLoan} 万`,
        interestText: `全期利息 ${formatWan(interest)}`,
        principalPct: Number(principalPct.toFixed(1)),
        interestPct: Number((100 - principalPct).toFixed(1)),
        downPct,
        extraPctText: price > 0 ? `约${((extra / price) * 100).toFixed(1)}%` : '',
        maxDownHint: `按此底线，最多可掏首付 ${safeMaxDown} 万（现金 ${cash} − 税装 ${extra} − 底线 ${reserve}）`,
        showAlignDown: !input.lockReserveToDown && overSafeDown > 0,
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
        surplusFormula: `月供占全家收入 ${pmtShare}%`,
        surplusState: monthlySurplus < 0 ? 'bad' : 'normal',
        bridgeResult: `买完手里还剩 ${formatWan(remaining)} · 没收入能撑 ${runwayMonths.toFixed(1)}个月 · ${riskText}`,
        careerSub: input.careerOn ? `${cModeText} · 第 ${careerMonth} 月起` : '未启用 · 点亮测降薪或一方停薪的影响',
        eduSub: input.eduOn
          ? `${eTierName} × ${eduKids}孩（+${eduMonthly.toFixed(2)}万/月）· 第 ${eduMonth} 月起`
          : '未启用 · 点亮可选公办/兴趣/民办国际三档',
        oneOffSub: input.oneOffOn
          ? `第 ${oneOffMonth} 月单次支出 ${oneOffAmt} 万`
          : '未启用 · 点亮测单次大额现金流出',
        rateSub: input.rateOn ? `商贷利率上浮 +${rateHike}%` : '未启用 · 点亮测未来利率上涨对月供的影响',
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
    `贷款方式：${input.type === 'bank' ? '商贷' : input.type === 'fund' ? '公积金' : '组合贷'} · ${input.method === 'annuity' ? '等额本息' : '等额本金'} · ${input.years}年（商贷${input.bankRate}% / 公积金${input.fundRate}%）`,
    `${display.payLabel}：${display.monthlyText} 元/月 · 全期利息：${formatWan(result.interest)}`,
    `手头现金：${input.cash}万 · 税费装修：${input.extra}万 · 买完手里还剩：${display.remainingText}`,
    `家庭月收入：主${input.primaryInc}万 + 伴侣${input.spouseInc}万 · 固定支出${input.mandatory}万 + 浮动${input.flex}万`,
    `完全没收入能撑：${display.runwayText} · 主收入占比：${display.depText} · 综合判定：${display.riskText}`,
    ...display.scenarioNotes.map((s) => s.text),
    `以上为${platform}纯本地条件测算，不构成银行审批承诺或购房建议。`,
  ].join('\n');
}

export function buildAiSkillPrompt(rawInput, vmOrResult, options = {}) {
  const vm = vmOrResult && vmOrResult.display ? vmOrResult : buildViewModel(rawInput);
  const { input, display } = vm;
  const includeUrl = options.platform !== 'miniprogram';
  const activeShocks = [];
  if (input.careerOn) activeShocks.push(display ? display.careerSub : '降薪/脱产');
  if (input.eduOn) activeShocks.push(display ? display.eduSub : '孩子教育投入');
  if (input.oneOffOn) activeShocks.push(display ? display.oneOffSub : '大额支出');
  if (input.rateOn) activeShocks.push(display ? display.rateSub : '房贷利率上浮');

  const lines = [
    includeUrl
      ? '请加载家庭重大决策规划助手（family-freedom-planner Skill，开源仓库 github.com/bxfzzti/mortgage-cashflow，路径 skills/family-freedom-planner），完整读取 SKILL.md 后基于我下方刚算出的买房数据帮我做 3–10 年深度规划：'
      : '请用「家庭重大决策规划助手（family-freedom-planner）」的渐进问诊与多维压力测试框架，基于我下方刚算出的买房数据帮我做 3–10 年深度分析：',
    '',
    '【我的当前测算数据】',
    `- 房屋总价：${input.price} 万元，首付：${input.down} 万元，贷款：${Math.max(0, Number(input.price) - Number(input.down))} 万元（${input.type === 'bank' ? '纯商贷' : input.type === 'fund' ? '纯公积金' : `组合贷，其中公积金 ${input.fund} 万`}）`,
    `- 期限与利率：${input.years} 年，${input.method === 'annuity' ? '等额本息' : '等额本金'}，商贷 ${input.bankRate}% / 公积金 ${input.fundRate}%`,
    display ? `- 当前测算月供：${display.monthlyText} 元/月，买完手里还剩：${display.remainingText}，断收可撑：${display.runwayText}` : '',
    `- 手头可用现金：${input.cash} 万元，税费与装修预算：${input.extra} 万元，想留应急底线：${input.reserve} 万元`,
    `- 家庭税后月收入：主收入 ${input.primaryInc} 万/月 + 伴侣/其他 ${input.spouseInc} 万/月`,
    `- 每月其他支出（不含新房贷）：固定支出 ${input.mandatory} 万/月 + 浮动支出 ${input.flex} 万/月`,
    `- 我关注的风险场景：${activeShocks.length ? activeShocks.join('；') : '暂无额外叠加，请帮我识别潜在盲区'}`,
    '',
    '请先复述已知事实与潜在矛盾，每轮最多补充问 3 个关键项（如是否涉及卖旧买新、孩子年龄与学区、职业拐点等），帮我做正常/压力/严重情景与多套可行方案对比，不要直接替我拍板买卖。',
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
      if (map[k] === 'drop40' || map[k] === 'drop60' || map[k] === 'spouse0') {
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

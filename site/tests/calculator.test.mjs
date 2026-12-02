import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  APP_NAME,
  loan,
  calculate,
  buildViewModel,
  buildBudgetGuide,
  buildCompareSnapshot,
  buildSummaryText,
  buildAiSkillPrompt,
  formatWan,
  formatYuan,
  encodeShareQuery,
  decodeShareQuery,
  DEFAULT_INPUT,
} from '../calculator.mjs';

const require = createRequire(import.meta.url);
const mpCore = require('../../miniprogram/utils/ledger-core.js');

const p = {
  price: 300,
  cash: 150,
  down: 100,
  fees: 6,
  renovation: 20,
  fund: 80,
  bankRate: 3.1,
  fundRate: 2.6,
  years: 30,
  income: 2.5,
  expenses: 1,
  reserve: 20,
  drop: 50,
  method: 'annuity',
};

test('zero interest pays exactly principal', () => {
  const r = loan(120000, 0, 1);
  assert.equal(r.payments[0].payment, 10000);
  assert.equal(r.interest, 0);
});

test('known annuity and principal conservation', () => {
  const r = loan(1000000, 3, 30);
  assert.ok(Math.abs(r.payments[0].payment - 4216.04) < 0.01);
  assert.ok(Math.abs(r.payments.reduce((a, x) => a + x.principal, 0) - 1000000) < 0.001);
  assert.equal(r.payments[r.payments.length - 1].balance, 0);
});

test('equal principal decreases and pays full principal', () => {
  const r = loan(120000, 12, 1, 'principal');
  assert.equal(r.payments[0].payment, 11200);
  assert.equal(r.payments[r.payments.length - 1].payment, 10100);
  assert.equal(r.interest, 7800);
});

test('combined loans and initial cash close', () => {
  const r = calculate(p);
  assert.equal(r.remaining, 240000);
  assert.equal(r.total, 2000000);
  assert.equal(r.bank, 1200000);
  assert.ok(
    Math.abs(
      r.first -
        loan(1200000, 3.1, 30).payments[0].payment -
        loan(800000, 2.6, 30).payments[0].payment
    ) < 0.001
  );
});

test('zero income path, reserve and cash gaps remain visible', () => {
  const r = calculate(p);
  assert.ok(r.paths[2].ending < 0);
  assert.ok(r.paths[2].breach > 0);
  const short = calculate({ ...p, cash: 90 });
  assert.equal(short.remaining, -360000);
  assert.equal(short.paths[0].breach, 0);
});

test('mortgage ends during 36 month horizon', () => {
  const r = calculate({ ...p, years: 1 });
  assert.equal(r.payments.length, 12);
  assert.equal(Math.round(r.paths[0].values[13] - r.paths[0].values[12]), 15000);
});

test('reject blank, negative, nonfinite, invalid funding and fractional months', () => {
  for (const bad of [
    { price: '' },
    { cash: -1 },
    { income: Infinity },
    { down: 301 },
    { fund: 201 },
    { drop: 101 },
    { years: 0 },
    { years: 1.01 },
  ]) {
    assert.throws(() => calculate({ ...p, ...bad }));
  }
});

test('all cash purchase has no interest or mortgage', () => {
  const r = calculate({ ...p, down: 300, cash: 400, fund: 0 });
  assert.equal(r.first, 0);
  assert.equal(r.interest, 0);
  assert.equal(r.remaining, 740000);
});

test('formatting helpers are deterministic without Intl', () => {
  assert.equal(formatYuan(8326.4), '8,326');
  assert.equal(formatYuan(-1200.6), '-1,201');
  assert.equal(formatWan(240000), '24 万');
  assert.equal(formatWan(1025600, 2), '102.56 万');
  assert.equal(formatWan(-360000), '-36 万');
});

test('reserve-to-down linkage clamps down payment to safe maximum', () => {
  const unlocked = buildViewModel({ ...DEFAULT_INPUT, cash: 150, extra: 26, down: 100, reserve: 40, lockReserveToDown: false });
  assert.equal(unlocked.result.safeMaxDown, 84);
  assert.equal(unlocked.result.overSafeDown, 16);
  assert.equal(unlocked.display.showAlignDown, true);

  const locked = buildViewModel({ ...DEFAULT_INPUT, cash: 150, extra: 26, down: 100, reserve: 40, lockReserveToDown: true });
  assert.equal(locked.input.down, 84);
  assert.equal(locked.result.remaining, 400000);
  assert.equal(locked.display.showAlignDown, false);
});

test('modular risk shocks and risk clustering trigger accurately', () => {
  const vm = buildViewModel({
    ...DEFAULT_INPUT,
    careerOn: true,
    careerMode: 'spouse0',
    careerMonth: 6,
    eduOn: true,
    eduTier: 0.35,
    eduKids: 2,
    eduMonth: 12,
    oneOffOn: true,
    oneOffAmt: 10,
    oneOffMonth: 12,
    rateOn: true,
    rateHike: 0.5,
  });
  assert.equal(vm.ok, true);
  assert.equal(vm.result.hasCollision, true);
  assert.ok(vm.display.collisionText.includes('风险扎堆提醒'));
  assert.equal(vm.display.checkup[3].label, '教育预算承受度');
  assert.notEqual(vm.display.checkup[3].level, '未开启');
});

test('AI prompt packs current numbers and omits URL on miniprogram', () => {
  const vm = buildViewModel(DEFAULT_INPUT);
  const webPrompt = buildAiSkillPrompt(DEFAULT_INPUT, vm, { platform: 'web' });
  const mpPrompt = buildAiSkillPrompt(DEFAULT_INPUT, vm, { platform: 'miniprogram' });
  assert.ok(webPrompt.includes('github.com/bxfzzti/home'));
  assert.ok(!mpPrompt.includes('http://') && !mpPrompt.includes('https://') && !mpPrompt.includes('github.com'));
  assert.ok(mpPrompt.includes('房屋总价：300 万元'));
  assert.equal(APP_NAME, '房贷现金流计算器');
});

test('P0-1: primary0 vs spouse0 deduct exact earner without false safety', () => {
  const base = { ...DEFAULT_INPUT, primaryInc: 2.0, spouseInc: 0.5, careerOn: true };
  const drop40 = buildViewModel({ ...base, careerMode: 'drop40' });
  const spouse0 = buildViewModel({ ...base, careerMode: 'spouse0' });
  const primary0 = buildViewModel({ ...base, careerMode: 'primary0' });
  // Dropping primary completely must be strictly worse than dropping 40% of primary
  assert.ok(primary0.result.paths[1].ending < drop40.result.paths[1].ending);
  // Single earner (spouseInc=0) selecting spouse0 falls back to primary0
  const single = buildViewModel({ ...base, spouseInc: 0, careerMode: 'spouse0' });
  assert.equal(single.input.careerMode, 'primary0');
  assert.equal(single.display.hasSpouse, false);
  assert.ok(spouse0.result.paths[1].ending > drop40.result.paths[1].ending);
});

test('P0-2: 15% minimum down payment floor blocks invalid 5% suggestion', () => {
  const vm = buildViewModel({ ...DEFAULT_INPUT, price: 300, cash: 60, extra: 26, reserve: 20, down: 45, lockReserveToDown: false });
  assert.equal(vm.result.minDown, 45);
  assert.equal(vm.result.belowMinDown, true);
  assert.equal(vm.display.showAlignDown, false);
  // Even with lockReserveToDown enabled, down payment never drops below 15% (45w)
  const locked = buildViewModel({ ...DEFAULT_INPUT, price: 300, cash: 60, extra: 26, reserve: 20, down: 45, lockReserveToDown: true });
  assert.equal(locked.input.down, 45);
});

test('P0-3: enabling only education shock separates NORMAL and STRESS curves', () => {
  const vm = buildViewModel({
    ...DEFAULT_INPUT,
    careerOn: false,
    eduOn: true,
    eduTier: 0.35,
    eduKids: 1,
    eduMonth: 1,
    oneOffOn: false,
    rateOn: false,
  });
  const [pNormal, pStress] = vm.result.paths;
  assert.ok(Math.abs((pNormal.ending - pStress.ending) - 0.35 * 10000 * 36) < 1);
});

test('P1 & P2: fundOffset, rateMonth=12, safeMaxPrice, and optional AI anchors', () => {
  const noOffset = buildViewModel({ ...DEFAULT_INPUT, fundOffset: 0 });
  const withOffset = buildViewModel({ ...DEFAULT_INPUT, fundOffset: 0.4 });
  assert.ok(Math.abs((noOffset.result.effectiveFirstPmt - withOffset.result.effectiveFirstPmt) - 4000) < 1);

  const hikeM1 = buildViewModel({ ...DEFAULT_INPUT, careerOn: false, rateOn: true, rateHike: 0.5, rateMonth: 1 });
  const hikeM12 = buildViewModel({ ...DEFAULT_INPUT, careerOn: false, rateOn: true, rateHike: 0.5, rateMonth: 12 });
  assert.ok(hikeM12.result.paths[1].ending > hikeM1.result.paths[1].ending);

  assert.ok(noOffset.result.safeMaxPrice >= 150 && noOffset.result.safeMaxPrice <= 400);

  const aiPrompt = buildAiSkillPrompt({ ...DEFAULT_INPUT, currentRent: '5500', annualBonus: '12' }, null, { platform: 'miniprogram' });
  assert.ok(aiPrompt.includes('5500 元/月'));
  assert.ok(aiPrompt.includes('12 万元/年'));
});

test('share query round-trip restores full v7 scenario', () => {
  const custom = {
    ...DEFAULT_INPUT,
    price: 420,
    down: 140,
    type: 'bank',
    method: 'principal',
    eduOn: true,
    eduTier: 0.8,
    eduKids: 2,
    oneOffOn: true,
    oneOffAmt: 20,
  };
  const qs = encodeShareQuery(custom);
  const decoded = decodeShareQuery(qs);
  assert.equal(Number(decoded.price), 420);
  assert.equal(Number(decoded.down), 140);
  assert.equal(decoded.type, 'bank');
  assert.equal(decoded.method, 'principal');
  assert.equal(decoded.eduOn, true);
  assert.equal(Number(decoded.eduTier), 0.8);
  assert.equal(Number(decoded.eduKids), 2);
  assert.equal(decoded.oneOffOn, true);
  assert.equal(Number(decoded.oneOffAmt), 20);
});

test('web and miniprogram cores produce identical v7 view models and summaries', () => {
  for (const scenario of [
    DEFAULT_INPUT,
    { ...DEFAULT_INPUT, type: 'bank', method: 'principal', down: 80, reserve: 40, lockReserveToDown: true },
    { ...DEFAULT_INPUT, type: 'fund', price: 150, down: 50, eduOn: true, eduTier: 0.35, eduKids: 2 },
    { ...DEFAULT_INPUT, cash: 90, oneOffOn: true, oneOffAmt: 10, rateOn: true, rateHike: 1.0 },
    { ...DEFAULT_INPUT, price: '' },
  ]) {
    const webVm = buildViewModel(scenario);
    const mpVm = mpCore.buildViewModel(scenario);
    assert.deepEqual(webVm, mpVm);
    if (webVm.ok) {
      const ts = '2026/12/02 00:20:00';
      assert.equal(
        buildSummaryText(webVm.input, webVm, { platform: 'miniprogram', timestamp: ts }),
        mpCore.buildSummaryText(mpVm.input, mpVm, { platform: 'miniprogram', timestamp: ts })
      );
      assert.equal(
        buildAiSkillPrompt(webVm.input, webVm, { platform: 'miniprogram' }),
        mpCore.buildAiSkillPrompt(mpVm.input, mpVm, { platform: 'miniprogram' })
      );
    }
  }
});


test('v8: fundQuota=0 does not fall back to 80w', () => {
  const mixedZero = buildViewModel({ ...DEFAULT_INPUT, type: 'mixed', fund: 0 });
  const pureBank = buildViewModel({ ...DEFAULT_INPUT, type: 'bank' });
  assert.equal(mixedZero.result.fund, 0);
  assert.equal(mixedZero.result.bank, 2000000);
  assert.ok(Math.abs(mixedZero.result.first - pureBank.result.first) < 0.01);
});

test('v8: 5-year early-exit truth sums to total loan principal', () => {
  const vm = buildViewModel(DEFAULT_INPUT);
  assert.ok(Math.abs((vm.result.principalPaid5y + vm.result.remainingDebt5y) - vm.result.total) < 1);
  assert.ok(vm.display.fiveYearTruth.includes('若 5 年后换房卖房，届时仍欠银行约'));
  assert.ok(vm.display.fiveYearTruth.includes('前 5 年仅还本金'));
});

test('v8: buildBudgetGuide uses fixed user extra (including 0) without percentage scaling', () => {
  const withZeroExtra = buildBudgetGuide({ ...DEFAULT_INPUT, cash: 150, extra: 0, reserve: 20 });
  const withThirtyExtra = buildBudgetGuide({ ...DEFAULT_INPUT, cash: 150, extra: 30, reserve: 20 });
  assert.equal(withZeroExtra.estExtra, 0);
  assert.equal(withThirtyExtra.estExtra, 30);
  assert.equal(withZeroExtra.maxSafeDown, 130);
  assert.equal(withThirtyExtra.maxSafeDown, 100);
  assert.ok(withZeroExtra.safeMaxPrice >= withThirtyExtra.safeMaxPrice);
});

test('v8: buildBudgetGuide and buildCompareSnapshot match across web and miniprogram', () => {
  const webGuide = buildBudgetGuide({ ...DEFAULT_INPUT, cash: 150, primaryInc: 1.6, spouseInc: 0.9, reserve: 20 });
  const mpGuide = mpCore.buildBudgetGuide({ ...DEFAULT_INPUT, cash: 150, primaryInc: 1.6, spouseInc: 0.9, reserve: 20 });
  assert.deepEqual(webGuide, mpGuide);
  assert.equal(webGuide.feasible, true);
  assert.ok(webGuide.safeMaxPrice >= 200 && webGuide.safeMaxPrice <= 400);

  const lowCash = buildBudgetGuide({ ...DEFAULT_INPUT, cash: 20, reserve: 20 });
  assert.equal(lowCash.feasible, false);

  const snap = buildCompareSnapshot(DEFAULT_INPUT);
  assert.ok(snap.priceDownText.includes('300万'));
  assert.ok(snap.monthlyText.includes('8,327元'));
  const restored = decodeShareQuery(snap.query);
  assert.equal(Number(restored.price), 300);
  assert.equal(Number(restored.down), 100);
});

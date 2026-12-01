import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import * as web from '../calculator.mjs';

const require = createRequire(import.meta.url);
const mp = require('../../miniprogram/utils/ledger-core.js');

test('fundMonthlyOffset reduces monthly out-of-pocket without creating negative payments', () => {
  const base = web.calculate({ ...web.DEFAULT_INPUT, fundMonthlyOffset: 0, pendingFundWithdraw: 0 });
  const offset = web.calculate({ ...web.DEFAULT_INPUT, fundMonthlyOffset: 3000, pendingFundWithdraw: 15 });

  assert.equal(offset.effectiveFirstOffset, 3000);
  assert.ok(Math.abs(offset.outOfPocketFirst - (base.first - 3000)) < 0.01);
  assert.ok(Math.abs(offset.remainingAfterPending - (base.remaining + 150000)) < 0.01);
  assert.ok(offset.paths[0].ending > base.paths[0].ending);

  // Huge offset capped at actual payment (never negative payment)
  const hugeOffset = web.calculate({ ...web.DEFAULT_INPUT, fundMonthlyOffset: 50000 });
  assert.equal(hugeOffset.outOfPocketFirst, 0);
  assert.ok(Math.abs(hugeOffset.effectiveFirstOffset - base.first) < 0.01);
});

test('tradeInEnabled adds net proceeds and stress tests 0% / -5% / -10% discounts', () => {
  const vm = web.buildViewModel({
    ...web.DEFAULT_INPUT,
    price: 450,
    down: 180,
    cash: 60,
    tradeInEnabled: true,
    oldHomeValue: 200,
    oldHomeLoan: 50,
    oldHomeSellFee: 5,
    oldHomeDiscount: 0,
  });

  assert.equal(vm.ok, true);
  assert.equal(vm.advanced.hasTradeIn, true);
  // 200 - 50 - 5 = 145万 net proceeds -> 60 - 180 - 6 - 20 + 145 = -1万 (-10000)
  assert.equal(vm.result.tradeInNet, 1450000);
  assert.equal(vm.advanced.tradeInStress.length, 3);
  assert.equal(vm.advanced.tradeInStress[0].discount, 0);
  assert.equal(vm.advanced.tradeInStress[1].discount, 5);
  assert.equal(vm.advanced.tradeInStress[2].discount, 10);
  assert.ok(vm.advanced.tradeInStress[0].remaining > vm.advanced.tradeInStress[1].remaining);
  assert.ok(vm.advanced.tradeInStress[1].remaining > vm.advanced.tradeInStress[2].remaining);
});

test('life event shock affects baseline/drop paths without double-subtracting income on 0-income path', () => {
  const common = {
    ...web.DEFAULT_INPUT,
    price: 300,
    down: 100,
    cash: 150,
    fees: 6,
    renovation: 20,
    income: 2.5,
    expenses: 1.0,
    drop: 40,
  };
  const noEvent = web.calculate({ ...common, eventEnabled: false });
  const withIncomeDropOnly = web.calculate({
    ...common,
    eventEnabled: true,
    eventStartMonth: 3,
    eventDurationMonths: 6,
    eventIncomeDrop: 5000,
    eventExpenseAdd: 0,
    eventOneTimeCost: 0,
  });

  // Zero-income path (index 2) must stay identical when only eventIncomeDrop > 0
  assert.deepEqual(withIncomeDropOnly.paths[2].values, noEvent.paths[2].values);
  // Baseline & drop40 paths must lose 6 * 5000 = 30000 by month 36
  assert.ok(Math.abs((noEvent.paths[0].ending - withIncomeDropOnly.paths[0].ending) - 30000) < 1);

  const vm = web.buildViewModel({
    ...common,
    eventEnabled: true,
    eventStartMonth: 6,
    eventDurationMonths: 12,
    eventExpenseAdd: 2000,
    eventOneTimeCost: 3,
  });
  assert.deepEqual(vm.chart.eventWindow, { start: 6, end: 17 });
  // One-time cost + expenseAdd affect zero-income path too
  assert.ok(vm.result.paths[2].ending < noEvent.paths[2].ending);
});

test('simulatePrepayment compares shortenTerm vs reducePayment and checks reserve breach', () => {
  const prepay = web.simulatePrepayment({
    ...web.DEFAULT_INPUT,
    prepayEnabled: true,
    prepayMonth: 12,
    prepayAmount: 30,
  });

  assert.equal(prepay.ok, true);
  assert.equal(prepay.prepayMonth, 12);
  assert.equal(prepay.actualPrepayYuan, 300000);
  assert.ok(prepay.shortenTerm.savedInterest > prepay.reducePayment.savedInterest);
  assert.ok(prepay.shortenTerm.monthsReduced > 0);
  assert.ok(prepay.reducePayment.monthlyReduction > 0);
  assert.equal(typeof prepay.breachesReserve, 'boolean');

  // Huge prepay triggering reserve breach at month 1
  const risky = web.simulatePrepayment({
    ...web.DEFAULT_INPUT,
    cash: 150,
    reserve: 25,
    prepayEnabled: true,
    prepayMonth: 1,
    prepayAmount: 50,
  });
  assert.equal(risky.ok, true);
  assert.equal(risky.breachesReserve, true);
});

test('estimateTaxesAndFees follows Chinese deed tax brackets (1% / 1.5% / 2%)', () => {
  const smallFirst = web.estimateTaxesAndFees({ price: 400, isFirstHome: true, isOver140: false, agentPct: 1, miscWan: 0.5 });
  assert.equal(smallFirst.deedTaxRatePct, 1);
  assert.equal(smallFirst.deedTaxWan, 4);
  assert.equal(smallFirst.agentFeeWan, 4);
  assert.equal(smallFirst.totalWan, 8.5);

  const bigFirst = web.estimateTaxesAndFees({ price: 400, isFirstHome: true, isOver140: true, agentPct: 1, miscWan: 0.5 });
  assert.equal(bigFirst.deedTaxRatePct, 1.5);
  assert.equal(bigFirst.deedTaxWan, 6);

  const bigSecond = web.estimateTaxesAndFees({ price: 400, isFirstHome: false, isOver140: true, agentPct: 1, miscWan: 0.5 });
  assert.equal(bigSecond.deedTaxRatePct, 2);
  assert.equal(bigSecond.deedTaxWan, 8);
});

test('estimateMaxBudget binary-searches cash/payment/fund ceilings cleanly', () => {
  // Insufficient net cash
  const fail = web.estimateMaxBudget({ cash: 40, renovation: 20, reserve: 30, maxMonthlyOutOfPocket: 8000 });
  assert.equal(fail.ok, false);

  // Payment-limited scenario (plenty of cash, tight monthly budget)
  const payLtd = web.estimateMaxBudget({
    cash: 250,
    renovation: 20,
    reserve: 30,
    maxMonthlyOutOfPocket: 5000,
    fundMonthlyOffset: 0,
    type: 'bank',
    years: 30,
    bankRate: 3.1,
    feesRatePct: 2,
    minDownRatioPct: 15,
  });
  assert.equal(payLtd.ok, true);
  assert.equal(payLtd.tiers.length, 3);
  assert.ok(payLtd.outOfPocketFirst <= 5001);
  assert.match(payLtd.limitingFactor, /月供|偿付/);

  // Cash-limited scenario (tight cash, generous monthly budget)
  const cashLtd = web.estimateMaxBudget({
    cash: 110,
    renovation: 15,
    reserve: 20,
    maxMonthlyOutOfPocket: 25000,
    fundMonthlyOffset: 4000,
    type: 'mixed',
    fund: 80,
    years: 30,
    bankRate: 3.1,
    fundRate: 2.6,
    feesRatePct: 2,
    minDownRatioPct: 15,
  });
  assert.equal(cashLtd.ok, true);
  assert.ok(cashLtd.maxPrice > 300);
  assert.match(cashLtd.limitingFactor, /现金|首付/);
});

test('encodeShareQuery/decodeShareQuery & buildAiPromptText preserve v2 fields and parity with Mini Program', () => {
  const complex = {
    ...web.DEFAULT_INPUT,
    price: 420,
    down: 140,
    cash: 180,
    fundMonthlyOffset: 2800,
    pendingFundWithdraw: 12,
    tradeInEnabled: true,
    oldHomeValue: 160,
    oldHomeLoan: 40,
    oldHomeSellFee: 4,
    oldHomeDiscount: 5,
    eventEnabled: true,
    eventStartMonth: 8,
    eventDurationMonths: 6,
    eventIncomeDrop: 3000,
    eventExpenseAdd: 1500,
    eventOneTimeCost: 2,
    prepayEnabled: true,
    prepayMonth: 18,
    prepayAmount: 25,
  };

  const qs = web.encodeShareQuery(complex);
  const decodedWeb = web.decodeShareQuery('?' + qs);
  const decodedMp = mp.decodeShareQuery(qs);

  assert.equal(decodedWeb.tradeInEnabled, true);
  assert.equal(decodedWeb.eventEnabled, true);
  assert.equal(decodedWeb.prepayEnabled, true);
  assert.equal(decodedWeb.fundMonthlyOffset, 2800);
  assert.deepEqual(decodedWeb, decodedMp);

  const vmWeb = web.buildViewModel(complex);
  const vmMp = mp.buildViewModel(complex);
  assert.equal(vmWeb.ok, true);
  assert.deepEqual(vmWeb.result, vmMp.result);
  assert.deepEqual(vmWeb.advanced.prepay, vmMp.advanced.prepay);

  const prompt = web.buildAiPromptText(complex, vmWeb);
  assert.match(prompt, /420 万/);
  assert.match(prompt, /每月公积金冲还/);
  assert.match(prompt, /卖旧买新/);
});

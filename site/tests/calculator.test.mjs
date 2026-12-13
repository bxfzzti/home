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
  PERSONA_DECK,
  BLACK_SWAN_CARDS,
  BUFF_CARDS,
  OFF_BALANCE_RISK_ITEMS,
  getActiveOffBalanceRisks,
  applyBlackSwanCard,
  applyBuffCard,
  clearAllBlackSwans,
  drawBlindBox,
  computeConfidenceScore,
  buildShareTitle,
  estimateFundOffsetPresets,
  estimateDefaultFundOffset,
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
  assert.equal(APP_NAME, '买房底气测算');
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
  assert.equal(typeof snap.score, 'number');
  assert.equal(snap.mbtiCode.length, 4);
});

test('v9: computeConfidenceScore scales realistically and enforces insolvency caps', () => {
  const allCash = computeConfidenceScore({
    ...DEFAULT_INPUT,
    price: 200,
    down: 200,
    cash: 280,
    extra: 15,
    reserve: 20,
    careerOn: false,
  });
  assert.equal(allCash.ok, true);
  assert.ok(allCash.score >= 90);
  assert.equal(allCash.tier.grade, 'S');
  assert.equal(allCash.mbtiCode.length, 4);
  assert.equal(allCash.meters.length, 4);
  assert.equal(allCash.hpBlocks.length, 10);

  const broke = computeConfidenceScore({
    ...DEFAULT_INPUT,
    price: 400,
    down: 120,
    cash: 80,
    extra: 25,
  });
  assert.equal(broke.ok, true);
  assert.ok(broke.score <= 22);
  assert.equal(broke.tier.grade, 'F');
  assert.ok(broke.roast.includes('倒欠'));

  const deficit = computeConfidenceScore({
    ...DEFAULT_INPUT,
    price: 400,
    down: 100,
    cash: 200,
    extra: 20,
    primaryInc: 0.9,
    spouseInc: 0,
    mandatory: 0.5,
    flex: 0.2,
  });
  assert.ok(deficit.score <= 38);
});

test('v9: Black Swan cards drop score, Buff cards rescue score, and blind box draws 2 cards', () => {
  const calm = clearAllBlackSwans(DEFAULT_INPUT);
  const baseConf = computeConfidenceScore(calm);

  // Apply layoff shock
  const hit = applyBlackSwanCard(calm, 'layoff');
  assert.equal(hit.turnedOn, true);
  const hitConf = computeConfidenceScore(hit.nextInput);
  assert.ok(hitConf.score < baseConf.score);
  assert.ok(hitConf.activeDebuffs.includes('layoff'));

  // Toggle same card off
  const undo = applyBlackSwanCard(hit.nextInput, 'layoff');
  assert.equal(undo.turnedOn, false);
  assert.equal(undo.nextInput.careerOn, false);

  // Rescue buffs improve score on tight scenario
  const tight = { ...calm, price: 360, down: 110, cash: 140, extra: 25, reserve: 25 };
  const tightConf = computeConfidenceScore(tight);
  const bargained = applyBuffCard(tight, 'bargain');
  const funded = applyBuffCard(bargained.nextInput, 'parents');
  const rescuedConf = computeConfidenceScore(funded.nextInput);
  assert.ok(rescuedConf.score > tightConf.score);

  // Seeded blind box draws 2 distinct cards
  let seed = 0.23;
  const rng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const drawn = drawBlindBox(calm, rng);
  assert.equal(drawn.drawnIds.length, 2);
  assert.notEqual(drawn.drawnIds[0], drawn.drawnIds[1]);
  assert.ok(drawn.headline.includes('盲盒开出'));
});

test('v9: all personas valid and web/miniprogram confidence cores match identically', () => {
  assert.equal(BLACK_SWAN_CARDS.length, 6);
  assert.equal(BUFF_CARDS.length, 4);
  for (const persona of PERSONA_DECK) {
    const scenario = { ...DEFAULT_INPUT, ...persona.patch };
    const webConf = computeConfidenceScore(scenario);
    const mpConf = mpCore.computeConfidenceScore(scenario);
    assert.equal(webConf.ok, true);
    assert.deepEqual(webConf, mpConf);
    assert.equal(buildShareTitle(scenario), mpCore.buildShareTitle(scenario));
  }
});

test('v9.1: fundOffset presets scale dynamically with after-tax salary and earner count', () => {
  const lowSolo = estimateFundOffsetPresets({ ...DEFAULT_INPUT, primaryInc: 1.5, spouseInc: 0 });
  const highDual = estimateFundOffsetPresets({ ...DEFAULT_INPUT, primaryInc: 3.0, spouseInc: 2.0 });
  assert.equal(lowSolo.length, 4);
  assert.equal(lowSolo[0].val, 0);
  assert.ok(highDual[2].val > lowSolo[2].val);
  assert.ok(highDual[3].val >= 1.2); // 5w dual income -> 25% = 1.25w/month (12,500元)
  assert.equal(estimateDefaultFundOffset({ ...DEFAULT_INPUT, primaryInc: 3.0, spouseInc: 2.0 }), highDual[2].val);
  assert.deepEqual(highDual, mpCore.estimateFundOffsetPresets({ ...DEFAULT_INPUT, primaryInc: 3.0, spouseInc: 2.0 }));
});

test('v2.1.4 P0: all 5 personas + custom starter align with std fundOffset and react to every Black Swan', () => {
  const customStarter = {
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
  };

  const entries = [
    ...PERSONA_DECK.map((x) => ({ id: x.id, form: { ...DEFAULT_INPUT, ...x.patch } })),
    { id: 'custom_starter', form: customStarter },
  ];

  for (const entry of entries) {
    const vm = buildViewModel(entry.form);
    assert.equal(vm.ok, true, `${entry.id} must be valid`);
    assert.equal(vm.result.paths[0].breach, null, `${entry.id} should not start below reserve`);
    const stdVal = estimateFundOffsetPresets(entry.form)[2].val;
    assert.equal(entry.form.fundOffset, stdVal, `${entry.id} fundOffset should match std preset`);

    const baseConf = computeConfidenceScore(entry.form, vm);
    assert.equal(baseConf.capReason, '');
    assert.deepEqual(baseConf, mpCore.computeConfidenceScore(entry.form));

    for (const card of BLACK_SWAN_CARDS) {
      const applied = applyBlackSwanCard(entry.form, card.id);
      const nextConf = computeConfidenceScore(applied.nextInput);
      if (entry.id === 'two_kids' && (card.id === 'twokids' || card.id === 'baby')) {
        // two_kids starts with twokids active; toggling twokids off or downgrading to baby improves score
        assert.ok(nextConf.score > baseConf.score, `two_kids ${card.id} should improve score`);
      } else {
        assert.ok(
          nextConf.score < baseConf.score,
          `${entry.id} tapping ${card.id} should strictly drop score (${baseConf.score} -> ${nextConf.score})`
        );
      }
    }

    // All 4 Black Swans combined: any persona with negative 36m stress ending cash must be capped with capReason
    let all4 = entry.form;
    for (const id of ['layoff', 'twokids', 'bill', 'rate']) {
      const ap = applyBlackSwanCard(all4, id);
      if (ap.turnedOn) all4 = ap.nextInput;
    }
    const vm4 = buildViewModel(all4);
    const conf4 = computeConfidenceScore(all4, vm4);
    assert.ok(conf4.score < baseConf.score - 15, `${entry.id} all4 should drop strongly`);
    if (vm4.result.paths[1].ending < 0) {
      assert.ok(conf4.score <= 54, `${entry.id} negative stress ending should be capped <= 54, got ${conf4.score}`);
      assert.ok(conf4.capReason.length > 0, `${entry.id} negative stress ending must expose capReason`);
    }
  }
});

test('v2.1.4 P0: sub-reserve scenarios stay sensitive to shocks and avoid第0月/contradictory copy', () => {
  const sub = { ...DEFAULT_INPUT, ...PERSONA_DECK[0].patch, cash: 170 }; // remaining 17w < reserve 25w
  const vm0 = buildViewModel(sub);
  assert.equal(vm0.result.paths[0].breach, 0);
  assert.equal(vm0.display.checkup[1].detail, '买后即低于底线');

  const c0 = computeConfidenceScore(sub, vm0);
  assert.ok(c0.meters[2].val > 0, 'resilience must not flat-zero when pNormal.breach === 0');
  assert.equal(c0.meters[2].hint, '买后即破底线');

  const cPaycut = computeConfidenceScore(applyBlackSwanCard(sub, 'paycut').nextInput);
  assert.ok(cPaycut.score < c0.score, 'Black Swan must still reduce score when starting below reserve');
  assert.ok(!cPaycut.roast.includes('还没等黑天鹅飞过来'), 'roast must not claim no Black Swan when active');

  // Collision copy on breach === 0 must not say 第 0 个月
  let collided = applyBlackSwanCard(sub, 'layoff').nextInput;
  collided = applyBlackSwanCard(collided, 'bill').nextInput;
  const cCollided = computeConfidenceScore(collided);
  assert.ok(!cCollided.roast.includes('第 0 个月'));
});

test('v2.1.4 P0: small_city high reserve does not trigger -61pt crash; actual down < 15% does cap', () => {
  const sc30 = computeConfidenceScore({ ...DEFAULT_INPUT, ...PERSONA_DECK[4].patch, reserve: 30 });
  assert.equal(sc30.ok, true);
  assert.ok(sc30.score >= 60, `small_city reserve=30 should not crash to 28, got ${sc30.score}`);
  assert.equal(sc30.capReason, '');

  const lowDown = computeConfidenceScore({ ...DEFAULT_INPUT, ...PERSONA_DECK[4].patch, down: 10 });
  assert.ok(lowDown.score <= 28);
  assert.ok(lowDown.capReason.includes('15%'));
});

test('v2.1.4 P0: zero-mortgage pmtShare and all-cash deficit guard + roast copy', () => {
  const allCashZeroIncZeroExp = {
    ...DEFAULT_INPUT,
    price: 200,
    down: 200,
    cash: 280,
    extra: 15,
    reserve: 20,
    primaryInc: 0,
    spouseInc: 0,
    mandatory: 0,
    flex: 0,
    careerOn: false,
  };
  const vm0 = buildViewModel(allCashZeroIncZeroExp);
  assert.equal(vm0.result.pmtShare, 0);
  const c0 = computeConfidenceScore(allCashZeroIncZeroExp, vm0);
  assert.ok(c0.score >= 93);

  const allCashDeficit = { ...allCashZeroIncZeroExp, mandatory: 1 };
  const cDef = computeConfidenceScore(allCashDeficit);
  assert.ok(cDef.score <= 38, `all-cash monthly deficit must not get 93, got ${cDef.score}`);
  assert.ok(cDef.capReason.length > 0);
  assert.ok(!cDef.roast.includes('放血契约') && !cDef.prescription.includes('月供太重'));
});

test('v2.1.4 P0/P1: lockReserveToDown clamps downward only and never swallows +30w parents buff', () => {
  const base = { ...DEFAULT_INPUT, ...PERSONA_DECK[0].patch }; // cash 180, down 125, extra 28, reserve 25 -> safeMax 127
  const locked = buildViewModel({ ...base, lockReserveToDown: true });
  assert.equal(locked.input.down, 125, 'must not raise down from 125 to 127');

  const withParents = applyBuffCard(locked.input, 'parents');
  const afterParents = buildViewModel(withParents.nextInput);
  assert.equal(afterParents.input.down, 125, 'parents +30w must not be swallowed into down');
  assert.equal(afterParents.result.remaining - locked.result.remaining, 300000);

  // Share query round-trip preserves lockReserveToDown
  const qs = encodeShareQuery({ ...base, lockReserveToDown: true });
  const decoded = decodeShareQuery(qs);
  assert.equal(decoded.lockReserveToDown, true);
});

test('v2.1.4 P1: normalizeInput preserves inactive rates and fund quota across loan type switches', () => {
  const bankVm = buildViewModel({ ...DEFAULT_INPUT, type: 'bank', bankRate: 3.3, fundRate: 2.6, fund: 100 });
  assert.equal(bankVm.input.fundRate, 2.6);
  assert.equal(bankVm.input.fund, 100);
  assert.equal(bankVm.result.fund, 0);

  const fundVm = buildViewModel({ ...DEFAULT_INPUT, type: 'fund', bankRate: 3.3, fundRate: 2.6, fund: 100 });
  assert.equal(fundVm.input.bankRate, 3.3);
  assert.equal(fundVm.result.bank, 0);

  const smallMixed = buildViewModel({ ...DEFAULT_INPUT, type: 'mixed', price: 150, down: 100, fund: 100 });
  assert.equal(smallMixed.input.fund, 100, 'raw fund quota preserved in input');
  assert.equal(smallMixed.result.fund, 500000, 'effective fund loan clamped to total loan in result');
});

test('v2.1.4 P2: buildBudgetGuide caps by expenses, supports 0% rates, and preserves fundQuota on blank price', () => {
  const lowExp = buildBudgetGuide({ ...DEFAULT_INPUT, primaryInc: 2.5, spouseInc: 0, mandatory: 0.8, flex: 0 });
  const highExp = buildBudgetGuide({ ...DEFAULT_INPUT, primaryInc: 2.5, spouseInc: 0, mandatory: 2.3, flex: 0 });
  assert.equal(highExp.monthlyCap, 2000);
  assert.ok(highExp.safeMaxPrice < lowExp.safeMaxPrice);

  const zeroRate = buildBudgetGuide({ ...DEFAULT_INPUT, bankRate: 0, fundRate: 0, cash: 150, primaryInc: 2.5, spouseInc: 0 });
  const stdRate = buildBudgetGuide({ ...DEFAULT_INPUT, bankRate: 3.1, fundRate: 2.6, cash: 150, primaryInc: 2.5, spouseInc: 0 });
  assert.ok(zeroRate.safeMaxPrice > stdRate.safeMaxPrice);

  const blankPrice = buildBudgetGuide({ ...DEFAULT_INPUT, price: '', fund: 120, type: 'mixed' });
  const normalPrice = buildBudgetGuide({ ...DEFAULT_INPUT, price: 300, fund: 120, type: 'mixed' });
  assert.deepEqual(blankPrice, normalPrice);
});

test('v2.1.4 P2: fund_shield upgrades instead of hurting, bargain respects <=50w and down=0, rate on pure fund', () => {
  const tier1 = { ...DEFAULT_INPUT, ...PERSONA_DECK[0].patch };
  const baseC = computeConfidenceScore(tier1);
  const up1 = applyBuffCard(tier1, 'fund_shield');
  assert.ok(up1.nextInput.fundOffset > tier1.fundOffset, 'fund_shield should upgrade from std to max');
  const up1C = computeConfidenceScore(up1.nextInput);
  assert.ok(up1C.score >= baseC.score, 'upgrading fund_shield must not hurt score');

  const off2 = applyBuffCard(up1.nextInput, 'fund_shield');
  assert.equal(off2.nextInput.fundOffset, 0, 'tapping fund_shield when already at max toggles off');

  // Bargain on price <= 50 must not increase price
  const cheap = { ...DEFAULT_INPUT, price: 30, down: 10, cash: 30, extra: 2, reserve: 5 };
  const bCheap = applyBuffCard(cheap, 'bargain');
  assert.equal(bCheap.nextInput.price, 30);

  // Bargain with down=0 must not snap to all-cash
  const zeroDown = { ...DEFAULT_INPUT, price: 100, down: 0, cash: 50, extra: 5, reserve: 10 };
  const bZero = applyBuffCard(zeroDown, 'bargain');
  assert.equal(bZero.nextInput.price, 80);
  assert.equal(bZero.nextInput.down, 12);

  // Rate hike on pure fund loan has zero score penalty and clear rateSub
  const pureFund = { ...DEFAULT_INPUT, type: 'fund', price: 150, down: 50, careerOn: false };
  const pfBase = computeConfidenceScore(pureFund);
  const pfRate = applyBlackSwanCard(pureFund, 'rate').nextInput;
  const pfRateVm = buildViewModel(pfRate);
  const pfRateC = computeConfidenceScore(pfRate, pfRateVm);
  assert.equal(pfRateC.score, pfBase.score);
  assert.ok(pfRateVm.display.rateSub.includes('无商贷'));
});

test('v2.1.4 audit: all-cash rate immunity, zero-remaining runway guard, solo runway copy, and mixed zero-bank rate', () => {
  // Single-earner all-cash buyer tapping rate hike must suffer 0 score loss
  const allCashSolo = {
    ...DEFAULT_INPUT,
    price: 200,
    down: 200,
    cash: 260,
    extra: 10,
    reserve: 20,
    primaryInc: 2,
    spouseInc: 0,
    mandatory: 0.5,
    flex: 0.2,
    careerOn: false,
  };
  const soloBase = computeConfidenceScore(allCashSolo);
  const soloRate = computeConfidenceScore(applyBlackSwanCard(allCashSolo, 'rate').nextInput);
  assert.equal(soloRate.score, soloBase.score, 'all-cash solo must not lose points on rate hike');

  // All-cash fund_shield buff gives honest no-mortgage message
  const shieldAllCash = applyBuffCard(allCashSolo, 'fund_shield');
  assert.ok(shieldAllCash.note.includes('全款无房贷'));
  assert.equal(shieldAllCash.nextInput.fundOffset, allCashSolo.fundOffset);

  // All-cash with zero remaining cash & zero expenses must have runwayMonths === 0 and not falsely score 93
  const zeroLeft = {
    ...DEFAULT_INPUT,
    price: 200,
    down: 200,
    cash: 200,
    extra: 0,
    reserve: 0,
    primaryInc: 0,
    spouseInc: 0,
    mandatory: 0,
    flex: 0,
    careerOn: false,
  };
  const zeroLeftVm = buildViewModel(zeroLeft);
  assert.equal(zeroLeftVm.result.runwayMonths, 0);
  const zeroLeftConf = computeConfidenceScore(zeroLeft, zeroLeftVm);
  assert.ok(zeroLeftConf.score < 60, `zero-cash-left should not get 93, got ${zeroLeftConf.score}`);
  assert.ok(!zeroLeftConf.roast.includes('60+'));

  // Solo persona with runway >= 18m must not be told to prepare 18m
  const soloNew1 = computeConfidenceScore({ ...DEFAULT_INPUT, ...PERSONA_DECK[1].patch });
  assert.ok(!soloNew1.prescription.includes('备足 18 个月'));

  // Mixed loan where fund quota covers entire loan (bank === 0) has zero rate-hike penalty
  const mixedNoBank = { ...DEFAULT_INPUT, type: 'mixed', price: 150, down: 80, fund: 80, careerOn: false };
  const mbBase = computeConfidenceScore(mixedNoBank);
  const mbRateInput = applyBlackSwanCard(mixedNoBank, 'rate').nextInput;
  const mbRateVm = buildViewModel(mbRateInput);
  const mbRate = computeConfidenceScore(mbRateInput, mbRateVm);
  assert.equal(mbRateVm.result.bank, 0);
  assert.equal(mbRate.score, mbBase.score);
  assert.ok(mbRateVm.display.rateSub.includes('无商贷'));
  assert.deepEqual(mbRate, mpCore.computeConfidenceScore(mbRateInput));
});

test('Step 1: fair-weather de-illusion, severeHint surfacing, off-balance risk toggles & upgraded AI prompt', () => {
  // 1. Fair-weather check (chill_pro has no active debuffs, high score >= 75)
  const calmPro = { ...DEFAULT_INPUT, ...PERSONA_DECK[3].patch };
  const calmConf = computeConfidenceScore(calmPro);
  assert.equal(calmConf.ok, true);
  assert.equal(calmConf.isFairWeather, true);
  assert.ok(!calmConf.roast.includes('哪怕挨一记职场暴击也能淡定续命'), 'must not claim shock survival in fair weather');
  assert.ok(calmConf.roast.includes('顺风初筛'), 'fair-weather roast must frame as preliminary fair-weather check');
  assert.equal(calmConf.meters[2].hint, '未叠黑天鹅（顺风初筛）');
  assert.ok(calmConf.mbtiTag.includes('顺风未压测'), 'fair-weather MBTI A must surface untested status');
  assert.ok(calmConf.severeHint.includes('极端断收'), 'must surface pSevere summary');
  assert.equal(calmConf.offBalanceRiskCount, 0);
  assert.equal(calmConf.offBalanceWarning, '');

  // When a Black Swan is enabled and survived, isFairWeather flips false and resilience hint/MBTI reflect tested status
  const testedInput = applyBlackSwanCard(calmPro, 'rate').nextInput;
  const testedConf = computeConfidenceScore(testedInput);
  assert.equal(testedConf.isFairWeather, false);
  assert.equal(testedConf.meters[2].hint, '36月稳住不破防');
  assert.ok(testedConf.mbtiTag.includes('抗造'));
  assert.ok(!testedConf.mbtiTag.includes('顺风未压测'));

  // 2. Off-balance-sheet risk toggles
  assert.equal(OFF_BALANCE_RISK_ITEMS.length, 4);
  const flagged = {
    ...calmPro,
    riskOtherDebts: true,
    riskVolatileCash: true,
    riskSwapOldHome: false,
    riskRolloverDebt: true,
  };
  const activeRisks = getActiveOffBalanceRisks(flagged);
  assert.equal(activeRisks.length, 3);
  const flaggedConf = computeConfidenceScore(flagged);
  assert.equal(flaggedConf.offBalanceRiskCount, 3);
  assert.ok(flaggedConf.offBalanceWarning.includes('3 项表外结构性风险'));
  assert.ok(flaggedConf.offBalanceWarning.includes('存量其他负债'));
  assert.deepEqual(flaggedConf, mpCore.computeConfidenceScore(flagged));

  // Share query round-trip preserves all 4 off-balance risk toggles
  const qs = encodeShareQuery(flagged);
  const decoded = decodeShareQuery(qs);
  assert.equal(decoded.riskOtherDebts, true);
  assert.equal(decoded.riskVolatileCash, true);
  assert.equal(decoded.riskSwapOldHome, false);
  assert.equal(decoded.riskRolloverDebt, true);

  // 3. Upgraded AI prompt includes provenance tags, checked risks, pSevere, and dual deliverables
  const webPrompt = buildAiSkillPrompt(flagged, null, { platform: 'web' });
  const mpPrompt = buildAiSkillPrompt(flagged, null, { platform: 'miniprogram' });
  assert.ok(webPrompt.includes('[USER_EXACT]'));
  assert.ok(webPrompt.includes('[MODEL_ASSUMPTION]'));
  assert.ok(webPrompt.includes('[UNKNOWN]'));
  assert.ok(webPrompt.includes('已勾选的表外结构性风险'));
  assert.ok(webPrompt.includes('存在车贷/消费贷/经营贷等存量非房贷负债'));
  assert.ok(webPrompt.includes('手头现金中包含股票/基金等波动资产'));
  assert.ok(webPrompt.includes('先息后本或 3–5 年需续贷'));
  assert.ok(webPrompt.includes('极端断收'));
  assert.ok(webPrompt.includes('五维自由度规划'));
  assert.ok(webPrompt.includes('风险修正底气分'));
  assert.ok(!mpPrompt.includes('http://') && !mpPrompt.includes('https://') && !mpPrompt.includes('github.com'));
  assert.equal(mpPrompt, mpCore.buildAiSkillPrompt(flagged, null, { platform: 'miniprogram' }));
});

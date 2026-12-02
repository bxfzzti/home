import test from 'node:test';
import assert from 'node:assert/strict';
import { AppleSpring, VelocityTracker, project, rubberband } from '../spring.mjs';

test('project() matches Apple exponential decay formula', () => {
  const v = 1000; // 1000 px/s
  const d = 0.992;
  const expected = ((v / 1000) * d) / (1 - d);
  assert.ok(Math.abs(project(v, d) - expected) < 1e-9);
  assert.equal(project(0), 0);
  assert.ok(project(-800) < 0);
});

test('rubberband() applies progressive resistance and stays bounded', () => {
  const dim = 400;
  const small = rubberband(-20, dim, 0.55);
  const big = rubberband(-400, dim, 0.55);
  const huge = rubberband(-4000, dim, 0.55);
  // Strictly monotonic negative resistance
  assert.ok(small < 0 && big < small && huge < big);
  // Progressive damping: ratio shrinks as overshoot grows
  assert.ok(Math.abs(big / -400) < Math.abs(small / -20));
  // Never exceeds dimension
  assert.ok(Math.abs(huge) < dim);
});

test('VelocityTracker computes release velocity over ~90ms window', () => {
  const vt = new VelocityTracker(90);
  vt.reset(0, 1000);
  vt.add(50, 1050);
  vt.add(100, 1100);
  // Last 90ms window: samples at 1050 (50) and 1100 (100) -> 50px / 0.05s = 1000 px/s
  const v = vt.getVelocity(1110);
  assert.ok(Math.abs(v - 1000) < 1);
  // Stale pause (>70ms since last move) returns 0
  assert.equal(vt.getVelocity(1200), 0);
});

test('AppleSpring physics step converges smoothly without overshoot when damping=1.0', () => {
  const sp = new AppleSpring({ value: 0, damping: 1.0, response: 0.34 });
  sp.target = 100;
  let maxVal = 0;
  for (let i = 0; i < 60; i++) {
    sp._stepPhysics(1 / 60);
    if (sp.value > maxVal) maxVal = sp.value;
  }
  assert.ok(Math.abs(sp.value - 100) < 0.5, `expected near 100, got ${sp.value}`);
  assert.ok(maxVal <= 100.1, `critically damped spring should not overshoot, max=${maxVal}`);
});

test('AppleSpring underdamped (damping=0.82) overshoots gently on momentum', () => {
  const sp = new AppleSpring({ value: 0, damping: 0.82, response: 0.34 });
  sp.target = 100;
  sp.velocity = 1200; // flick velocity handoff
  let maxVal = 0;
  for (let i = 0; i < 60; i++) {
    sp._stepPhysics(1 / 60);
    if (sp.value > maxVal) maxVal = sp.value;
  }
  assert.ok(maxVal > 100.5, `expected gentle momentum overshoot, max=${maxVal}`);
  assert.ok(Math.abs(sp.value - 100) < 1.5);
});

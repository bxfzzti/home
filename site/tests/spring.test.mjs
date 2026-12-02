import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AppleSpring,
  VelocityTracker,
  project,
  rubberband,
} from '../spring.mjs';

test('project matches Apple exponential deceleration formula', () => {
  const v = 1000; // px/s
  const projected = project(v, 0.992);
  assert.ok(Math.abs(projected - 124) < 1e-6);
  assert.equal(project(0, 0.992), 0);
  assert.ok(project(-1000, 0.992) < 0);
});

test('rubberband applies progressive diminishing resistance preserving sign', () => {
  const dim = 400;
  const rSmall = rubberband(-40, dim, 0.55);
  const rLarge = rubberband(-400, dim, 0.55);
  const rHuge = rubberband(-4000, dim, 0.55);

  assert.ok(rSmall < 0 && Math.abs(rSmall) < 40);
  assert.ok(Math.abs(rLarge) > Math.abs(rSmall));
  assert.ok(Math.abs(rHuge) > Math.abs(rLarge));
  // Progressive damping: ratio shrinks as overshoot grows
  assert.ok(Math.abs(rLarge / -400) < Math.abs(rSmall / -40));
  // Asymptotically bounded below dim
  assert.ok(Math.abs(rHuge) < dim);
});

test('VelocityTracker computes velocity over recent window and resets after pause', () => {
  const tracker = new VelocityTracker(90);
  tracker.reset(0, 1000);
  tracker.add(60, 1030);
  tracker.add(120, 1060);
  const v = tracker.getVelocity(1070);
  assert.ok(Math.abs(v - 2000) < 1);

  // If pointer pauses > 70ms before release, velocity drops to 0
  assert.equal(tracker.getVelocity(1150), 0);
});

test('AppleSpring converges without overshoot at damping=1.0 and preserves velocity on retarget', () => {
  const spring = new AppleSpring({ value: 0, damping: 1.0, response: 0.34 });
  spring.target = 300;
  for (let i = 0; i < 60; i++) {
    spring._stepPhysics(1 / 60);
    // Critically damped: should not significantly overshoot target 300
    assert.ok(spring.value <= 300.5, `unexpected overshoot: ${spring.value}`);
  }
  assert.ok(Math.abs(spring.value - 300) < 1);

  // Mid-flight re-target continues from live position and velocity seamlessly
  const liveSpring = new AppleSpring({ value: 400, damping: 1.0, response: 0.34 });
  liveSpring.target = 0;
  for (let i = 0; i < 6; i++) liveSpring._stepPhysics(1 / 60);
  const posAtInterrupt = liveSpring.value;
  const velAtInterrupt = liveSpring.velocity;
  assert.ok(posAtInterrupt > 0 && posAtInterrupt < 400);
  assert.ok(velAtInterrupt < 0);

  // Re-target back to 400 without resetting value or velocity
  liveSpring.target = 400;
  assert.equal(liveSpring.value, posAtInterrupt);
  assert.equal(liveSpring.velocity, velAtInterrupt);
  for (let i = 0; i < 60; i++) liveSpring._stepPhysics(1 / 60);
  assert.ok(Math.abs(liveSpring.value - 400) < 1);
});

test('AppleSpring underdamped (damping=0.82) overshoots gently on flick momentum', () => {
  const sp = new AppleSpring({ value: 0, damping: 0.82, response: 0.34 });
  sp.target = 100;
  sp.velocity = 1200;
  let maxVal = 0;
  for (let i = 0; i < 60; i++) {
    sp._stepPhysics(1 / 60);
    if (sp.value > maxVal) maxVal = sp.value;
  }
  assert.ok(maxVal > 100.5, `expected gentle momentum overshoot, got max=${maxVal}`);
  assert.ok(Math.abs(sp.value - 100) < 1.5);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANATOMICAL_TOE_SPECS,
  BAREFOOT_SOLE_LOCAL_Y,
  BUST_SHAPE_PRESETS,
  HEEL_OUTSOLE_LOCAL_Y,
  PERINEUM_APERTURE,
  PERINEUM_TEAR_V_STOP,
  STUDIO_FLOOR_Y,
  TORSO_HEIGHT,
  braEdgeBounds,
  briefsDeformedSurfacePoint,
  briefsLowerEdgeY,
  briefsUpperEdgeY,
  computeBreastSoftness,
  computeElasticSnapLimit,
  computeFleshRippleDisplacement,
  computeFootGroundOffsetY,
  computeLegPoseOffset,
  computeOpticalDensity,
  computePerineumPressTarget,
  computeThighSoftness,
  evaluateArmCenter,
  evaluateFootSurfacePoint,
  evaluateLegPoint,
  evaluateShirtTorsoPoint,
  evaluateToePlacement,
  foldDepth,
  isPerineumCameraAllowed,
  pelvicSurfacePoint,
  pleatAmount,
  resolvePerineumCamera,
  resolveSkirtLiftLock,
  sampleLegProfile,
  upperTorsoSurfacePoint,
} from './anatomyMath';
import {
  LegDamageStore,
  computeIntegrityFromBuffer,
  createIntactDamageBuffer,
  mergeDamageMonotonic,
  remapDamageMaskVertical,
} from './stockingDamage';

test('Hermite leg spline profile is smooth, positive, and widens from ankle to thigh', () => {
  const ankleWidth = sampleLegProfile(0.05, 1);
  const calfWidth = sampleLegProfile(0.9, 1);
  const kneeWidth = sampleLegProfile(1.6, 1);
  const thighWidth = sampleLegProfile(3.15, 1);

  assert.ok(ankleWidth > 0.1 && ankleWidth < 0.2, `unexpected ankle width ${ankleWidth}`);
  assert.ok(calfWidth > ankleWidth, 'calf should be wider than ankle');
  assert.ok(kneeWidth < calfWidth, 'knee narrows slightly above calf peak');
  assert.ok(thighWidth > calfWidth, 'upper thigh should be wider than calf');
});

test('evaluateLegPoint keeps left and right legs cleanly separated on opposite sides', () => {
  const leftKnee = evaluateLegPoint(0.5, 1.62 / TORSO_HEIGHT, -1);
  const rightKnee = evaluateLegPoint(0.5, 1.62 / TORSO_HEIGHT, 1);

  assert.ok(leftKnee.x < -0.2, `left knee should be negative X, got ${leftKnee.x}`);
  assert.ok(rightKnee.x > 0.2, `right knee should be positive X, got ${rightKnee.x}`);
  assert.ok(Number.isFinite(leftKnee.z) && Number.isFinite(rightKnee.z));
});

test('knife-pleat foldDepth stays normalized in [0, 1] and pleatAmount fades toward waist', () => {
  for (let i = 0; i <= 20; i++) {
    const d = foldDepth(i / 20);
    assert.ok(d >= 0 && d <= 1, `foldDepth out of range: ${d}`);
  }
  assert.ok(pleatAmount(0.0) > pleatAmount(0.9), 'pleats should be deeper at hem than at waist');
});

test('elastic snap threshold increases with denier and elasticity', () => {
  const fragile = computeElasticSnapLimit(15, 20);
  const medium = computeElasticSnapLimit(15, 65);
  const tough = computeElasticSnapLimit(15, 100);
  const thickLimit = computeElasticSnapLimit(80, 65);

  assert.ok(medium > fragile, 'higher elasticity should withstand more pull before snapping');
  assert.ok(tough > medium, 'maximum elasticity should allow deepest stretch');
  assert.ok(thickLimit > medium, 'higher denier should withstand more pull before snapping');
});

test('Beer-Lambert optical density darkens at grazing angle and thins under live stretch', () => {
  const centerSheer = computeOpticalDensity(15, 1.0, 0);
  const grazingEdge = computeOpticalDensity(15, 0.25, 0);
  const stretched = computeOpticalDensity(15, 1.0, 0.65);

  assert.ok(grazingEdge > centerSheer, 'grazing edges should appear denser than front-facing center');
  assert.ok(stretched < centerSheer, 'stretching nylon should thin optical coverage');
});

test('computeLegPoseOffset vanishes above hip seam and separates legs naturally across poses', () => {
  for (const pose of ['stand', 'sway', 'step', 'crossed'] as const) {
    const hipL = computeLegPoseOffset(3.05, -1, pose);
    const hipR = computeLegPoseOffset(3.05, 1, pose);
    assert.equal(hipL.dx, 0, `${pose} must preserve welded left hip X`);
    assert.equal(hipL.dz, 0, `${pose} must preserve welded left hip Z`);
    assert.equal(hipR.dx, 0, `${pose} must preserve welded right hip X`);
    assert.equal(hipR.dz, 0, `${pose} must preserve welded right hip Z`);
  }

  const stepR = computeLegPoseOffset(1.0, 1, 'step');
  const stepL = computeLegPoseOffset(1.0, -1, 'step');
  assert.ok(stepR.dz > 0.15 && stepL.dz < -0.1, 'step pose should move right leg forward and left back');

  const crossR = computeLegPoseOffset(1.0, 1, 'crossed');
  const crossL = computeLegPoseOffset(1.0, -1, 'crossed');
  assert.ok(crossR.dx < -0.1 && crossL.dx > 0.1, 'crossed pose should bring legs gracefully inward');
  assert.ok(crossR.dz > 0.1 && crossL.dz < -0.05, 'crossed pose should stagger depth cleanly without collision');
});

test('briefs anatomical contour maintains positive height band and differentiates full_back vs high_cut', () => {
  const frontLow = briefsLowerEdgeY(0, 1);
  const hipLow = briefsLowerEdgeY(1, 0);
  const frontHigh = briefsUpperEdgeY(0, 1);
  const hipHigh = briefsUpperEdgeY(1, 0);

  assert.ok(hipLow > frontLow + 0.35, 'high-cut leg opening should arch cleanly upward at outer hip');
  assert.ok(frontHigh > frontLow + 0.5, 'front briefs coverage should span full pelvic rise');
  assert.ok(hipHigh > hipLow + 0.18, 'side hip strap should maintain clean structural width');

  // Posterior coverage check: high_cut lifts over cheeks while keeping center perineum anchored
  const fullCheek = briefsLowerEdgeY(0.5, -Math.sqrt(0.75), 'full_back');
  const highCheek = briefsLowerEdgeY(0.5, -Math.sqrt(0.75), 'high_cut');
  const fullCenter = briefsLowerEdgeY(0, -1, 'full_back');
  const highCenter = briefsLowerEdgeY(0, -1, 'high_cut');
  assert.ok(highCheek > fullCheek + 0.14, `high_cut cheek edge (${highCheek}) should sit visibly above full_back (${fullCheek})`);
  assert.ok(Math.abs(highCenter - fullCenter) < 0.03, 'center perineum gusset anchor must remain covered in both cuts');
});

test('posterior natal cleft is recessed relative to gluteal peaks and opens laterally under cleftSpread', () => {
  const yMid = 3.44;
  const cleftRest = pelvicSurfacePoint(yMid, 0, -1, { cleftSpread: 0 });
  const cheekRest = pelvicSurfacePoint(yMid, 0.38, -Math.sqrt(1 - 0.38 * 0.38), { cleftSpread: 0 });
  const cheekSpread = pelvicSurfacePoint(yMid, 0.38, -Math.sqrt(1 - 0.38 * 0.38), { cleftSpread: 0.75 });

  assert.ok(
    cleftRest.z > cheekRest.z + 0.06,
    `natal cleft center z (${cleftRest.z}) must recess forward relative to gluteal peak z (${cheekRest.z})`
  );
  assert.ok(
    cheekSpread.x > cheekRest.x + 0.015,
    `cleftSpread should part inner cheek outward (rest x=${cheekRest.x}, spread x=${cheekSpread.x})`
  );
});

test('upper torso welds seamlessly at iliac crest and locks breast IMF with zero drift', () => {
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const pPelvis = pelvicSurfacePoint(3.96, Math.sin(a), Math.cos(a));
    const pUpper = upperTorsoSurfacePoint(3.96, Math.sin(a), Math.cos(a), 'balanced');
    assert.ok(Math.abs(pPelvis.x - pUpper.x) < 1e-6, 'iliac weld X mismatch');
    assert.ok(Math.abs(pPelvis.y - pUpper.y) < 1e-6, 'iliac weld Y mismatch');
    assert.ok(Math.abs(pPelvis.z - pUpper.z) < 1e-6, 'iliac weld Z mismatch');
  }

  for (const preset of ['petite', 'balanced', 'full'] as const) {
    const b = BUST_SHAPE_PRESETS[preset];
    assert.equal(
      computeBreastSoftness(b.centerX, b.imfY, 0.95, preset),
      0,
      `${preset} IMF must maintain strict zero-drift`
    );
    assert.ok(
      computeBreastSoftness(b.centerX + 0.04, b.apexY - 0.05, 0.92, preset) > 0.45,
      `${preset} lower-outer breast quadrant should have active soft-tissue weight`
    );
    const bra = braEdgeBounds(0.45, 0.89, preset);
    assert.ok(bra.yHigh > bra.yLow + 0.25, `${preset} bra cup height should be positive`);
  }
});

test('white button-up shirt stops cleanly above IMF in hem_up and opens front plackets cleanly', () => {
  const b = BUST_SHAPE_PRESETS.balanced;
  const drapedHem = evaluateShirtTorsoPoint(0.02, 0.0, 'balanced', { hemUp: 0, open: 0 });
  const liftedHem = evaluateShirtTorsoPoint(0.02, 0.0, 'balanced', { hemUp: 1, open: 0 });
  assert.ok(drapedHem.y < 3.96, `draped hem should tuck to skirt waist, got ${drapedHem.y}`);
  assert.ok(
    liftedHem.y > b.imfY + 0.08,
    `hem_up front stop (${liftedHem.y}) should clear above IMF (${b.imfY})`
  );

  const closedR = evaluateShirtTorsoPoint(0.0, 0.45, 'balanced', { hemUp: 0, open: 0 });
  const closedL = evaluateShirtTorsoPoint(1.0, 0.45, 'balanced', { hemUp: 0, open: 0 });
  const openR = evaluateShirtTorsoPoint(0.0, 0.45, 'balanced', { hemUp: 0, open: 1 });
  const openL = evaluateShirtTorsoPoint(1.0, 0.45, 'balanced', { hemUp: 0, open: 1 });
  assert.ok(
    openR.x - openL.x > closedR.x - closedL.x + 0.35,
    `open shirt should part front plackets widely (closed gap=${(closedR.x - closedL.x).toFixed(3)}, open gap=${(openR.x - openL.x).toFixed(3)})`
  );

  const armAtHip = evaluateArmCenter(0.75, 1);
  assert.ok(armAtHip.x > 0.9, `relaxed arm should clear hip/skirt cleanly, got x=${armAtHip.x}`);
});

test('thigh soft-tissue compliance peaks on fleshy upper thigh and ripple decays smoothly', () => {
  const ankleSoft = computeThighSoftness(0.3, 0.5, 1);
  const kneeSoft = computeThighSoftness(1.5, 0.5, 1);
  const thighSoft = computeThighSoftness(2.55, 0.35, 1);
  const waistSoft = computeThighSoftness(3.85, 0.5, 1);

  assert.equal(ankleSoft, 0, 'ankle bone should have zero soft-tissue jiggle');
  assert.equal(kneeSoft, 0, 'knee bone should have zero soft-tissue jiggle');
  assert.ok(thighSoft > 0.65, `upper thigh should have strong soft-tissue compliance, got ${thighSoft}`);
  assert.equal(waistSoft, 0, 'upper iliac waist should stay firm');

  const peakWave = Math.abs(computeFleshRippleDisplacement(0.05, 0.04, 1.0));
  const lateWave = Math.abs(computeFleshRippleDisplacement(0.05, 0.85, 1.0));
  const settled = computeFleshRippleDisplacement(0.05, 1.5, 1.0);
  assert.ok(peakWave > lateWave * 3, 'flesh ripple should damp naturally over time');
  assert.equal(settled, 0, 'flesh ripple should settle identically to zero');
});

test('resolveSkirtLiftLock maps upward skirt hem drag height to side_lift, full_lift, or draped', () => {
  assert.equal(resolveSkirtLiftLock(0.08, 'draped'), 'draped');
  assert.equal(resolveSkirtLiftLock(0.26, 'draped'), 'side_lift');
  assert.equal(resolveSkirtLiftLock(0.46, 'draped'), 'full_lift');
  assert.equal(resolveSkirtLiftLock(-0.12, 'full_lift'), 'draped');
  assert.equal(resolveSkirtLiftLock(0.5, 'hidden'), 'hidden');
});

test('mergeDamageMonotonic never heals open holes and preserves fray monotonically', () => {
  const target = createIntactDamageBuffer(8, 8);
  const holeDelta = createIntactDamageBuffer(8, 8);
  // Open hole at pixel (2, 2): R=0, G=0, B=90
  const idx = (2 * 8 + 2) * 4;
  holeDelta[idx] = 0;
  holeDelta[idx + 1] = 0;
  holeDelta[idx + 2] = 90;

  assert.equal(mergeDamageMonotonic(target, holeDelta), true);
  assert.equal(target[idx], 0);
  assert.equal(target[idx + 1], 0);
  assert.equal(target[idx + 2], 90);

  // Overlapping ladder run or yarn bridge trying to paint R=145, G=230, B=160 over the open hole
  const runDelta = createIntactDamageBuffer(8, 8);
  runDelta[idx] = 145;
  runDelta[idx + 1] = 230;
  runDelta[idx + 2] = 160;
  mergeDamageMonotonic(target, runDelta);

  assert.equal(target[idx], 0, 'open hole R=0 must never heal back to 145');
  assert.equal(target[idx + 1], 0, 'open hole G=0 must never heal back to 230');
  assert.equal(target[idx + 2], 160, 'fray channel B should monotonically increase to max');

  // Store undo/reset lifecycle
  const store = new LegDamageStore(16, 16);
  const snap = store.cloneBuffer();
  const tear = createIntactDamageBuffer(16, 16);
  for (let i = 0; i < tear.length; i += 4) {
    tear[i] = 0;
    tear[i + 1] = 0;
    tear[i + 2] = 120;
  }
  store.mergeDelta(tear);
  store.snagGraph.push({ u: 0.5, v: 0.5, rx: 0.1, ry: 0.1, seed: 1 });
  assert.ok(store.computeIntegrity() < 10, 'torn store integrity should drop');
  store.restore(snap, [], []);
  assert.equal(store.computeIntegrity(), 100, 'restored snapshot should recover prior state');
  store.mergeDelta(tear);
  store.snagGraph.push({ u: 0.5, v: 0.5, rx: 0.1, ry: 0.1, seed: 1 });
  store.reset();
  assert.equal(store.computeIntegrity(), 100, 'explicit reset should restore intact stockings');
});

test('remapDamageMaskVertical preserves prior tear band when UV range expands', () => {
  const w = 8;
  const h = 16;
  const src = createIntactDamageBuffer(w, h);
  // Tear row at y=8 (vNorm = 1 - 8/15 ≈ 0.4667 in old range [0, 0.75] -> worldV = 0.35)
  for (let x = 0; x < w; x++) {
    const k = (8 * w + x) * 4;
    src[k] = 0;
    src[k + 1] = 0;
    src[k + 2] = 140;
  }
  const remapped = remapDamageMaskVertical(src, w, h, [0, 0.75], [0, 1.0]);
  // In new range [0, 1.0], worldV = 0.35 maps near y = round((1 - 0.35) * 15) = 10
  let foundHoleRow = false;
  for (let y = 0; y < h; y++) {
    if (remapped[(y * w + 3) * 4 + 1] === 0) {
      foundHoleRow = true;
      break;
    }
  }
  assert.ok(foundHoleRow, 'remapped damage mask must retain the prior tear hole');
  assert.ok(computeIntegrityFromBuffer(remapped, w, h, 1) < 100);
});

test('perineum surface is continuous and closed (zero aperture), and camera gating enforces skirt state', () => {
  assert.equal(PERINEUM_APERTURE, 0, 'perineum must never cut an open cavity');
  assert.ok(PERINEUM_TEAR_V_STOP > 0.65 && PERINEUM_TEAR_V_STOP < 0.85);

  assert.equal(computePerineumPressTarget('on'), 1.0);
  assert.equal(computePerineumPressTarget('off'), 0.0);
  assert.ok(computePerineumPressTarget('peel_side') < 1.0 && computePerineumPressTarget('peel_side') > 0);

  // Perineum rebound changes surface subtly when briefs leave (perineumPress 1 -> 0)
  const pressedFront = pelvicSurfacePoint(3.14, 0.08, 0.996, { perineumPress: 1 });
  const releasedFront = pelvicSurfacePoint(3.14, 0.08, 0.996, { perineumPress: 0 });
  assert.ok(releasedFront.z > pressedFront.z + 0.005, 'uncovered perineum should rebound gently outward');

  // Strict perineum camera gating
  assert.equal(isPerineumCameraAllowed('draped', 'on'), false);
  assert.equal(isPerineumCameraAllowed('draped', 'off'), false);
  assert.equal(isPerineumCameraAllowed('side_lift', 'off'), false);
  assert.equal(isPerineumCameraAllowed('full_lift', 'on'), true);
  assert.equal(isPerineumCameraAllowed('hidden', 'off'), true);

  assert.equal(resolvePerineumCamera('draped', 'off'), null);
  assert.equal(resolvePerineumCamera('full_lift', 'on'), 'perineum_gusset');
  assert.equal(resolvePerineumCamera('full_lift', 'peel_side'), 'perineum_release');
  assert.equal(resolvePerineumCamera('full_lift', 'mid_thigh'), 'perineum_release');
  assert.equal(resolvePerineumCamera('full_lift', 'off'), 'perineum_bare');
});

test('briefsDeformedSurfacePoint clearly differentiates on, peel_side, and mid_thigh states', () => {
  const ptOn = briefsDeformedSurfacePoint(0.05, 0.15, {
    coverage: 'full_back',
    peelProgress: 0,
    dropProgress: 0,
    peelSide: 1,
  });
  const ptPeel = briefsDeformedSurfacePoint(0.05, 0.15, {
    coverage: 'full_back',
    peelProgress: 1,
    dropProgress: 0,
    peelSide: 1,
  });
  const ptDrop = briefsDeformedSurfacePoint(0.5, 0.5, {
    coverage: 'full_back',
    peelProgress: 0,
    dropProgress: 1,
    peelSide: 1,
  });

  assert.ok(Math.hypot(ptPeel.x - ptOn.x, ptPeel.z - ptOn.z) > 0.12, 'peel_side must shift gusset aside');
  assert.ok(ptDrop.y < 2.8, `mid_thigh band should sit on mid-thigh (y=${ptDrop.y})`);
});

test('anatomical 5-toe foot math grounds both heels and barefoot flush on studio floor', () => {
  assert.equal(ANATOMICAL_TOE_SPECS.length, 5, 'must model all 5 anatomical toes');
  // Hallux (medial) should be widest and sit most medially, tapering smoothly to 5th toe
  for (let i = 1; i < ANATOMICAL_TOE_SPECS.length; i++) {
    assert.ok(
      ANATOMICAL_TOE_SPECS[i].xOffset > ANATOMICAL_TOE_SPECS[i - 1].xOffset,
      'toes must progress strictly medial-to-lateral'
    );
    assert.ok(
      ANATOMICAL_TOE_SPECS[i].rx < ANATOMICAL_TOE_SPECS[i - 1].rx,
      'toe widths must graduate naturally from hallux to 5th toe'
    );
  }

  // Exact floor grounding at STUDIO_FLOOR_Y (-0.25) for both heelPitch=0 and heelPitch=1
  const bareOffset = computeFootGroundOffsetY(0);
  const heelOffset = computeFootGroundOffsetY(1);
  assert.ok(
    Math.abs(BAREFOOT_SOLE_LOCAL_Y + bareOffset - STUDIO_FLOOR_Y) < 1e-6,
    'barefoot sole must land flush on STUDIO_FLOOR_Y'
  );
  assert.ok(
    Math.abs(HEEL_OUTSOLE_LOCAL_Y + heelOffset - STUDIO_FLOOR_Y) < 1e-6,
    'stiletto outsole must land flush on STUDIO_FLOOR_Y'
  );

  // Barefoot medial arch (u=0.75, v=0.45 -> sinA=-1 medial, cosA=0) lifts above flat lateral sole
  const bareSoleHeel = evaluateFootSurfacePoint(0.5, 0.12, 1, 0);
  const bareArchMedial = evaluateFootSurfacePoint(0.62, 0.45, 1, 0);
  const heelForefoot = evaluateFootSurfacePoint(0.5, 0.80, 1, 1);
  assert.ok(
    bareArchMedial.y > bareSoleHeel.y + 0.015,
    `barefoot medial arch (${bareArchMedial.y}) should rise cleanly above heel sole (${bareSoleHeel.y})`
  );
  assert.ok(
    heelForefoot.y < bareSoleHeel.y - 0.08,
    `heel-pitched forefoot (${heelForefoot.y}) should plantar-flex cleanly downward`
  );

  // Mirror symmetry between left (-1) and right (+1) feet & toes
  const rightHallux = evaluateToePlacement(ANATOMICAL_TOE_SPECS[0], 1, 0);
  const leftHallux = evaluateToePlacement(ANATOMICAL_TOE_SPECS[0], -1, 0);
  assert.ok(Math.abs(rightHallux.x + leftHallux.x) < 1e-6, 'left and right hallux must mirror across X=0');
  assert.ok(
    Math.abs(rightHallux.y - rightHallux.ry + bareOffset - STUDIO_FLOOR_Y) < 0.01,
    'barefoot toes must rest cleanly near the floor plane'
  );
});




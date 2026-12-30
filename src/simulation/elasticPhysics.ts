import * as THREE from 'three';
import {
  DEFAULT_CLEFT_CONFIG,
  PERINEUM_TEAR_V_STOP,
  TAU,
  TORSO_HEIGHT,
  clamp,
  computeElasticSnapLimit,
  computeFleshRippleDisplacement,
  computeLegPoseOffset,
  computePerineumPressTarget,
  computeThighSoftness,
  resolveSkirtLiftLock,
  sampleLegProfile,
  smooth,
  type BraModeId,
  type BriefsCoverageId,
  type BriefsDeformState,
  type BriefsModeId,
  type BustPresetId,
  type ShirtWeights,
  type SkirtLiftMode,
  type TopLiftMode,
  type UpperBodyMotion,
} from './anatomyMath';
import type { FootwearMode, PosePresetId, TearStageId, TearToolId } from './hosieryCatalog';
import {
  LegDamageStore,
  type StockingDamageSnapshot,
} from './stockingDamage';
import {
  closeNormalSeam,
  type AnatomicalFigure,
  type LegMeshBundle,
} from '../three/anatomicalFigure';

export interface IntegrityStats {
  left: number;
  right: number;
  overall: number;
  tearCount: number;
  damageVersion: number;
}

interface ElasticPatchNode {
  index: number;
  weight: number;
  nx: number;
  ny: number;
  nz: number;
  dx: number;
  dy: number;
  dz: number;
  vx: number;
  vy: number;
  vz: number;
  nb: number[];
}

interface ActiveGrab {
  legIndex: 0 | 1;
  leg: LegMeshBundle;
  uv: THREE.Vector2;
  worldOrigin: THREE.Vector3;
  targetLocal: THREE.Vector3;
  nodes: ElasticPatchNode[];
  apexNodeIndex: number;
  held: boolean;
  age: number;
  tension: number;
}

export interface ActivePinchInfo {
  active: boolean;
  worldPos: THREE.Vector3;
  outwardNormal: THREE.Vector3;
  pullDir: THREE.Vector3;
  tension: number;
}

interface SkirtGrab {
  held: boolean;
  anchorCol: number;
  anchorRow: number;
  anchorU: number;
  peakLiftY: number;
  targetOffset: THREE.Vector3;
  worldOrigin: THREE.Vector3;
}

interface CleftGrab {
  side: 1 | -1;
  worldOrigin: THREE.Vector3;
  pullSpread: number;
}

interface BriefsPeelGrab {
  side: 1 | -1;
  worldOrigin: THREE.Vector3;
  peakPeel: number;
  startMode: BriefsModeId;
}

interface FleshImpulse {
  legIndex: 0 | 1;
  localPos: THREE.Vector3;
  age: number;
  strength: number;
}

function makeSeededRandom(seedInput: number): (salt: number) => number {
  return (salt: number) => {
    const x = Math.sin((seedInput + salt) * 12.9898 + salt * 78.233) * 43758.5453123;
    return x - Math.floor(x);
  };
}

/**
 * Computes blurred 2D opening relief field from a leg's 1024x1536 mask canvas
 * so torn holes gently release skin compression and curl the surrounding stocking rim in 3D.
 */
class TearReliefField {
  private readonly relW = 192;
  private readonly relH = 288;
  private readonly relCanvas: HTMLCanvasElement;
  private readonly relCtx: CanvasRenderingContext2D;

  constructor() {
    this.relCanvas = document.createElement('canvas');
    this.relCanvas.width = this.relW;
    this.relCanvas.height = this.relH;
    this.relCtx = this.relCanvas.getContext('2d', { willReadFrequently: true })!;
  }

  compute(maskCanvas: HTMLCanvasElement): Float32Array {
    const { relW, relH, relCtx } = this;
    relCtx.drawImage(maskCanvas, 0, 0, relW, relH);
    const data = relCtx.getImageData(0, 0, relW, relH).data;
    const field = new Float32Array(relW * relH);
    for (let i = 0; i < field.length; i++) {
      // G channel = 255 intact, 0 open hole
      const lost = 1 - data[4 * i + 1] / 255;
      field[i] = lost * lost;
    }

    const tmp = new Float32Array(field.length);
    for (const rad of [2, 3]) {
      const n = 2 * rad + 1;
      for (let y = 0; y < relH; y++) {
        const row = y * relW;
        let sum = 0;
        for (let j = -rad; j <= rad; j++) sum += field[row + ((j + relW) % relW)];
        for (let x = 0; x < relW; x++) {
          tmp[row + x] = sum / n;
          sum +=
            field[row + ((x + rad + 1) % relW)] -
            field[row + ((x - rad + relW) % relW)];
        }
      }
      for (let x = 0; x < relW; x++) {
        let sum = 0;
        for (let j = -rad; j <= rad; j++) sum += tmp[Math.max(0, j) * relW + x];
        for (let y = 0; y < relH; y++) {
          field[y * relW + x] = sum / n;
          sum +=
            tmp[Math.min(relH - 1, y + rad + 1) * relW + x] -
            tmp[Math.max(0, y - rad) * relW + x];
        }
      }
    }
    return field;
  }

  sample(field: Float32Array | null, u: number, v: number): number {
    if (!field) return 0;
    const { relW, relH } = this;
    const x = ((u % 1) + 1) % 1 * relW - 0.5;
    const y = clamp((1 - v) * relH - 0.5, 0, relH - 1);
    const col = Math.floor(x);
    const row = Math.floor(y);
    const i = ((col % relW) + relW) % relW;
    const k = (i + 1) % relW;
    const fx = x - col;
    const fy = y - row;
    const a = row * relW;
    const b = Math.min(row + 1, relH - 1) * relW;
    const top = field[a + i] + (field[a + k] - field[a + i]) * fx;
    const bot = field[b + i] + (field[b + k] - field[b + i]) * fx;
    return clamp(top + (bot - top) * fy, 0, 1);
  }
}

export class FilamentPhysicsEngine {
  private readonly figure: AnatomicalFigure;
  private readonly relief = new TearReliefField();
  private readonly damageStores: [LegDamageStore, LegDamageStore];
  private readonly scratchCanvas: HTMLCanvasElement;
  private readonly scratchCtx: CanvasRenderingContext2D;
  private readonly history: StockingDamageSnapshot[] = [];
  private damageVersion = 0;

  private activeGrab: ActiveGrab | null = null;
  private settlingGrabs: ActiveGrab[] = [];
  private skirtGrab: SkirtGrab | null = null;
  private cleftGrab: CleftGrab | null = null;
  private briefsPeelGrab: BriefsPeelGrab | null = null;
  private windEnabled = true;
  private windPhase = 0;
  private tearCounter = 0;
  private denier = 18;
  private elasticity = 65;

  // Smooth multi-pose blending (stand / sway / step / crossed) + tactile snap recoil
  private targetPose: PosePresetId = 'stand';
  private poseWeights: Record<PosePresetId, number> = {
    stand: 1,
    sway: 0,
    step: 0,
    crossed: 0,
  };
  private poseDirty = false;
  private footwearMode: FootwearMode = 'heels';
  private heelPitch = 1.0;
  private heelPitchTarget = 1.0;
  private footwearDirty = false;
  private recoilSide: 0 | 1 = 1;
  private recoilAmp = 0;
  private recoilPhase = 0;
  private snapSkirtShock = 0;
  private fleshImpulses: FleshImpulse[] = [];

  // Interactive skirt lift-lock state
  private skirtLiftMode: SkirtLiftMode = 'draped';
  private skirtSideCenterU = 0.56;
  private skirtSettling = false;

  // Posterior natal cleft two-stage damped spread + 4-state briefs + perineum rebound
  private briefsCoverage: BriefsCoverageId = 'full_back';
  private briefsMode: BriefsModeId = 'on';
  private briefsPeel = 0;
  private briefsPeelTarget = 0;
  private briefsDrop = 0;
  private briefsDropTarget = 0;
  private briefsPeelSide: 1 | -1 = 1;
  private perineumPress = 1.0;
  private perineumPressTarget = 1.0;
  private perineumRecovery = 0.0; // 1..0 fades smoothly over 1.8s after briefs release (vascular/indentation trace)
  private cleftTarget = 0;
  private cleftFlesh = 0;
  private cleftFleshVel = 0;
  private cleftCloth = 0;
  private cleftClothVel = 0;
  private cleftDirty = false;

  // Upper-body bust preset, bra straps, 4-state white shirt & soft breathing/jiggle inertia
  private bustPreset: BustPresetId = 'balanced';
  private braMode: BraModeId = 'on';
  private braTraceFade = 1.0; // 1 when bra on/straps_down, smoothly fades over ~1.8s when bra off
  private topLiftMode: TopLiftMode = 'draped';
  private strapSlide = 0;
  private strapSlideTarget = 0;
  private shirtWeights: ShirtWeights = { hemUp: 0, open: 0 };
  private shirtTargetWeights: ShirtWeights = { hemUp: 0, open: 0 };
  private breathPhase = 0;
  private breastJiggleY = 0;
  private breastJiggleVelY = 0;
  private breastJiggleX = 0;
  private breastJiggleVelX = 0;
  private upperBodyDirty = false;

  // Reusable scratch vectors for zero-GC pinch hand & skirt target tracking
  private readonly pinchWorldPos = new THREE.Vector3();
  private readonly pinchNormal = new THREE.Vector3(0, 0, 1);
  private readonly pinchPullDir = new THREE.Vector3();
  private readonly skirtTargetScratch = new THREE.Vector3();

  private integrityCache: IntegrityStats = {
    left: 100,
    right: 100,
    overall: 100,
    tearCount: 0,
    damageVersion: 0,
  };

  constructor(figure: AnatomicalFigure) {
    this.figure = figure;
    const w = figure.legs[0].maskCanvas.width;
    const h = figure.legs[0].maskCanvas.height;
    this.damageStores = [new LegDamageStore(w, h), new LegDamageStore(w, h)];
    this.scratchCanvas = document.createElement('canvas');
    this.scratchCanvas.width = w;
    this.scratchCanvas.height = h;
    this.scratchCtx = this.scratchCanvas.getContext('2d', { willReadFrequently: true })!;
  }

  setDenier(denier: number): void {
    this.denier = denier;
  }

  setElasticity(elasticity: number): void {
    this.elasticity = clamp(elasticity, 20, 100);
  }

  setPose(pose: PosePresetId, instant = false): void {
    this.targetPose = pose;
    if (instant) {
      for (const k of ['stand', 'sway', 'step', 'crossed'] as const) {
        this.poseWeights[k] = k === pose ? 1 : 0;
      }
      this.applyPoseAndRecoilToLegs();
      this.poseDirty = false;
    } else {
      this.poseDirty = true;
      this.triggerBreastImpulse(0.28, pose === 'sway' ? 0.25 : -0.18);
    }
  }

  /**
   * Switches between sculpted stiletto heels and flat barefoot ground contact.
   * Strictly preserves the authoritative monotonic LegDamageStore without touching tear masks.
   */
  setFootwearMode(mode: FootwearMode, instant = false): void {
    this.footwearMode = mode;
    this.heelPitchTarget = mode === 'heels' ? 1.0 : 0.0;
    if (instant) {
      this.heelPitch = this.heelPitchTarget;
      this.figure.setFootwearPitch(this.heelPitch, mode === 'heels');
      this.footwearDirty = false;
    } else {
      this.figure.setFootwearPitch(this.heelPitch, mode === 'heels');
      this.footwearDirty = true;
    }
  }

  getFootwearMode(): FootwearMode {
    return this.footwearMode;
  }

  getHeelPitch(): number {
    return this.heelPitch;
  }

  setBriefsCoverage(coverage: BriefsCoverageId, instant = false): void {
    this.briefsCoverage = coverage;
    this.figure.briefs.rebuild(this.currentBriefsDeformState(), {
      ...DEFAULT_CLEFT_CONFIG,
      cleftSpread: this.cleftCloth,
      perineumPress: this.perineumPress,
    });
    if (!instant) {
      this.cleftDirty = true;
    }
  }

  setBriefsMode(mode: BriefsModeId, instant = false): void {
    const prevMode = this.briefsMode;
    this.briefsMode = mode;
    this.briefsPeelTarget = mode === 'peel_side' ? 1.0 : 0.0;
    this.briefsDropTarget = mode === 'mid_thigh' ? 1.0 : 0.0;
    this.perineumPressTarget = computePerineumPressTarget(mode);
    this.figure.briefs.setVisible(mode !== 'off');

    if (prevMode === 'on' && mode !== 'on') {
      // Freshly uncovered skin carries 1-2s shallow elastic indentation + ischemic-to-warm vascular rebound
      this.perineumRecovery = 1.0;
    } else if (mode === 'on') {
      this.perineumRecovery = 0.0;
    }

    if (instant) {
      this.briefsPeel = this.briefsPeelTarget;
      this.briefsDrop = this.briefsDropTarget;
      this.perineumPress = this.perineumPressTarget;
      if (mode !== 'on') {
        this.perineumRecovery = 0.65;
      }
      this.applyPosteriorCleftDeformation();
      this.cleftDirty = false;
    } else {
      this.cleftDirty = true;
    }
  }

  getBriefsMode(): BriefsModeId {
    return this.briefsMode;
  }

  getBriefsPeel(): number {
    return this.briefsPeel;
  }

  getPerineumPress(): number {
    return this.perineumPress;
  }

  getPerineumRecovery(): number {
    return this.perineumRecovery;
  }

  getBraTraceFade(): number {
    return this.braTraceFade;
  }

  getDamageVersion(): number {
    return this.damageVersion;
  }

  private currentBriefsDeformState(): BriefsDeformState {
    return {
      coverage: this.briefsCoverage,
      peelProgress: this.briefsPeel,
      dropProgress: this.briefsDrop,
      peelSide: this.briefsPeelSide,
    };
  }

  setBustPreset(preset: BustPresetId, instant = false): void {
    this.bustPreset = preset;
    if (instant) {
      this.rebuildUpperBodyMeshes();
      this.upperBodyDirty = false;
    } else {
      this.triggerBreastImpulse(0.45, 0.12);
      this.upperBodyDirty = true;
    }
  }

  setBraMode(mode: BraModeId, instant = false): void {
    this.braMode = mode;
    this.strapSlideTarget = mode === 'straps_down' ? 1 : 0;
    this.figure.bra.setVisible(mode !== 'off');
    if (mode !== 'off') {
      this.braTraceFade = 1.0;
    } else if (instant) {
      this.braTraceFade = 0.62;
    } else {
      this.braTraceFade = 1.0;
    }
    if (instant) {
      this.strapSlide = this.strapSlideTarget;
      this.rebuildUpperBodyMeshes();
      this.upperBodyDirty = false;
    } else {
      this.triggerBreastImpulse(mode === 'off' ? -0.52 : 0.25, 0.08);
      this.upperBodyDirty = true;
    }
  }

  setTopLiftMode(mode: TopLiftMode, instant = false): void {
    this.topLiftMode = mode;
    this.figure.shirt.setVisible(mode !== 'hidden');
    this.shirtTargetWeights = {
      hemUp: mode === 'hem_up' ? 1 : 0,
      open: mode === 'open' ? 1 : 0,
    };
    if (instant) {
      this.shirtWeights.hemUp = this.shirtTargetWeights.hemUp;
      this.shirtWeights.open = this.shirtTargetWeights.open;
      if (mode !== 'hidden') {
        this.rebuildUpperBodyMeshes();
      }
      this.upperBodyDirty = false;
    } else {
      this.triggerBreastImpulse(mode === 'open' ? 0.24 : 0.16, 0.06);
      this.upperBodyDirty = true;
    }
  }

  getTopLiftMode(): TopLiftMode {
    return this.topLiftMode;
  }

  getShirtWeights(): ShirtWeights {
    return { ...this.shirtWeights };
  }

  getCleftSpread(): number {
    return this.cleftFlesh;
  }

  private triggerBreastImpulse(vy: number, vx = 0): void {
    this.breastJiggleVelY = clamp(this.breastJiggleVelY + vy, -2.5, 2.5);
    this.breastJiggleVelX = clamp(this.breastJiggleVelX + vx, -2.0, 2.0);
    this.upperBodyDirty = true;
  }

  private currentUpperMotion(): UpperBodyMotion {
    return {
      breath: Math.sin(this.breathPhase),
      breastJiggleY: this.breastJiggleY,
      breastJiggleX: this.breastJiggleX,
      shoulderTilt: 0.014,
    };
  }

  private rebuildUpperBodyMeshes(): void {
    const motion = this.currentUpperMotion();
    this.figure.rebuildUpperTorso(this.bustPreset, motion);
    if (this.braMode !== 'off') {
      this.figure.bra.rebuild(this.bustPreset, this.strapSlide, motion);
    }
    if (this.topLiftMode !== 'hidden') {
      this.figure.shirt.rebuild(this.bustPreset, this.shirtWeights, motion);
    }
  }

  // ==================== INTERACTIVE POSTERIOR CLEFT SPREAD ====================

  beginCleftGrab(side: 1 | -1, worldPoint: THREE.Vector3): void {
    this.cleftGrab = {
      side,
      worldOrigin: worldPoint.clone(),
      pullSpread: this.cleftTarget,
    };
    this.cleftDirty = true;
  }

  updateCleftPull(worldDelta: THREE.Vector3, instant = false): number {
    if (!this.cleftGrab) return this.cleftFlesh;
    // Pulling laterally outward on either cheek (or slightly upward/outward) parts cleft walls with tactile exponential resistance!
    const outward = Math.max(0, worldDelta.x * this.cleftGrab.side) + Math.abs(worldDelta.x) * 0.25;
    const resisted = 0.85 * (1 - Math.exp(-outward * 2.65));
    this.cleftTarget = clamp(resisted, 0, 0.85);
    this.cleftGrab.pullSpread = this.cleftTarget;
    this.cleftDirty = true;

    if (instant) {
      this.cleftFlesh = this.cleftTarget;
      this.cleftCloth = this.cleftTarget * 0.86;
      this.applyPosteriorCleftDeformation();
    }
    return this.cleftFlesh;
  }

  releaseCleftGrab(instant = false): void {
    if (!this.cleftGrab) return;
    const peak = this.cleftGrab.pullSpread;
    const grabSide = this.cleftGrab.side;
    this.cleftGrab = null;
    this.cleftTarget = 0;
    this.cleftDirty = true;

    if (peak > 0.12 && !instant) {
      // Two-stage rebound: inject short localized cheek ripple when flesh closes back together!
      for (const li of [0, 1] as const) {
        const s = li === 0 ? -1 : 1;
        this.fleshImpulses.push({
          legIndex: li,
          localPos: new THREE.Vector3(s * 0.24, 3.38, -0.52),
          age: 0,
          strength: (s === grabSide ? 0.032 : 0.020) * clamp(peak, 0.2, 0.85),
        });
      }
      if (this.fleshImpulses.length > 6) {
        this.fleshImpulses.splice(0, this.fleshImpulses.length - 6);
      }
    }

    if (instant) {
      this.cleftFlesh = 0;
      this.cleftFleshVel = 0;
      this.cleftCloth = 0;
      this.cleftClothVel = 0;
      this.applyPosteriorCleftDeformation();
      this.cleftDirty = false;
    }
  }

  // ==================== INTERACTIVE 3D BRIEFS EDGE PEELING ====================

  beginBriefsPeelGrab(side: 1 | -1, worldPoint: THREE.Vector3): void {
    this.briefsPeelSide = side;
    this.briefsPeelGrab = {
      side,
      worldOrigin: worldPoint.clone(),
      peakPeel: this.briefsPeel,
      startMode: this.briefsMode,
    };
    this.cleftDirty = true;
  }

  updateBriefsPeelPull(worldDelta: THREE.Vector3, instant = false): number {
    if (!this.briefsPeelGrab) return this.briefsPeel;
    // Pulling diagonally inward/aside or downward peels the grabbed briefs edge smoothly
    const sidePull = -worldDelta.x * this.briefsPeelGrab.side + Math.abs(worldDelta.x) * 0.35 + Math.max(0, -worldDelta.y) * 0.55;
    const target = clamp(
      (this.briefsPeelGrab.startMode === 'peel_side' ? 1.0 : 0.0) + sidePull * 2.4,
      0,
      1
    );
    this.briefsPeelTarget = target;
    if (target > this.briefsPeelGrab.peakPeel) {
      this.briefsPeelGrab.peakPeel = target;
    }
    this.perineumPressTarget = 1.0 - 0.54 * target;
    this.cleftDirty = true;

    if (instant) {
      this.briefsPeel = target;
      this.perineumPress = this.perineumPressTarget;
      this.applyPosteriorCleftDeformation();
    }
    return this.briefsPeel;
  }

  releaseBriefsPeelGrab(instant = false): BriefsModeId {
    if (!this.briefsPeelGrab) return this.briefsMode;
    const finalPeel = Math.max(this.briefsPeel, this.briefsPeelTarget);
    const nextMode: BriefsModeId =
      finalPeel >= 0.42 ? 'peel_side' : this.briefsPeelGrab.startMode === 'mid_thigh' ? 'mid_thigh' : 'on';
    this.briefsPeelGrab = null;
    this.setBriefsMode(nextMode, instant);
    return nextMode;
  }

  private applyPosteriorCleftDeformation(): void {
    const fleshCfg = {
      ...DEFAULT_CLEFT_CONFIG,
      cleftSpread: this.cleftFlesh,
      perineumPress: this.perineumPress,
    };
    const clothCfg = {
      ...DEFAULT_CLEFT_CONFIG,
      cleftSpread: this.cleftCloth,
      perineumPress: this.perineumPress,
    };
    this.figure.rebuildPosteriorCleft(fleshCfg, clothCfg, this.currentBriefsDeformState());
    // Sync restSkin & restCloth on legs (preserving authoritative damage mask & re-layering tear relief + pose)
    for (const leg of this.figure.legs) {
      if (leg.holes.length > 0) {
        this.updateLegTearRelief(leg);
      } else {
        leg.restSkin.set(leg.baseSkin);
        leg.restCloth.set(leg.baseCloth);
      }
    }
    this.applyPoseAndRecoilToLegs();
  }

  setSkirtLiftMode(mode: SkirtLiftMode, instant = false): void {
    this.skirtLiftMode = mode;
    const skirt = this.figure.skirt;
    const visible = mode !== 'hidden';
    skirt.mesh.visible = visible;
    skirt.waistbandMesh.visible = visible;

    if (!visible) {
      this.skirtSettling = false;
      this.figure.updateHemShadowTexture(true);
      return;
    }

    if (instant) {
      const sPos = skirt.mesh.geometry.attributes.position.array as Float32Array;
      const { U, V, velocities } = skirt;
      const stride = U + 1;
      for (let j = 0; j <= V; j++) {
        for (let i = 0; i <= U; i++) {
          const k = (j * stride + i) * 3;
          this.computeSkirtLiftTarget(i, j, this.skirtTargetScratch);
          sPos[k] = this.skirtTargetScratch.x;
          sPos[k + 1] = this.skirtTargetScratch.y;
          sPos[k + 2] = this.skirtTargetScratch.z;
          velocities[k] = 0;
          velocities[k + 1] = 0;
          velocities[k + 2] = 0;
        }
      }
      skirt.mesh.geometry.attributes.position.needsUpdate = true;
      skirt.mesh.geometry.computeVertexNormals();
      closeNormalSeam(skirt.mesh.geometry, U, V);
      skirt.mesh.geometry.computeBoundingBox();
      skirt.mesh.geometry.computeBoundingSphere();
      this.figure.updateHemShadowTexture(false);
      this.skirtSettling = false;
    } else {
      this.skirtSettling = true;
    }
  }

  getSkirtLiftMode(): SkirtLiftMode {
    return this.skirtLiftMode;
  }

  setWindEnabled(enabled: boolean): void {
    this.windEnabled = enabled;
  }

  getIntegrity(): IntegrityStats {
    return { ...this.integrityCache };
  }

  isActiveSimulation(): boolean {
    return (
      this.activeGrab !== null ||
      this.settlingGrabs.length > 0 ||
      this.skirtGrab !== null ||
      this.cleftGrab !== null ||
      this.briefsPeelGrab !== null ||
      this.cleftDirty ||
      this.upperBodyDirty ||
      this.perineumRecovery > 0.002 ||
      (this.braMode === 'off' && this.braTraceFade > 0.002) ||
      this.skirtSettling ||
      this.poseDirty ||
      this.footwearDirty ||
      this.recoilAmp > 0.002 ||
      this.snapSkirtShock > 0.002 ||
      this.fleshImpulses.length > 0 ||
      this.windEnabled
    );
  }

  getActiveTension(): number {
    return this.activeGrab?.tension ?? 0;
  }

  getActivePinchInfo(): ActivePinchInfo {
    const grab = this.activeGrab;
    if (!grab || !grab.held || grab.nodes.length === 0) {
      return {
        active: false,
        worldPos: this.pinchWorldPos,
        outwardNormal: this.pinchNormal,
        pullDir: this.pinchPullDir,
        tension: 0,
      };
    }
    const apex = grab.nodes[grab.apexNodeIndex] ?? grab.nodes[0];
    const posArr = grab.leg.clothMesh.geometry.attributes.position.array as Float32Array;
    const k = apex.index * 3;
    this.pinchWorldPos.set(posArr[k], posArr[k + 1], posArr[k + 2]);
    grab.leg.clothMesh.localToWorld(this.pinchWorldPos);

    this.pinchNormal.set(apex.nx, apex.ny, apex.nz).normalize();
    this.pinchPullDir.copy(grab.targetLocal);
    if (this.pinchPullDir.lengthSq() > 1e-6) {
      this.pinchPullDir.normalize();
    }
    return {
      active: true,
      worldPos: this.pinchWorldPos,
      outwardNormal: this.pinchNormal,
      pullDir: this.pinchPullDir,
      tension: grab.tension,
    };
  }

  private pushSnapshot(legIndex: 0 | 1): void {
    const store = this.damageStores[legIndex];
    this.history.push({
      legIndex,
      buffer: store.cloneBuffer(),
      snagGraph: store.snagGraph.map((n) => ({ ...n })),
      runEdges: store.runEdges.map((e) => ({ ...e })),
      damageVersion: this.damageVersion,
    });
    if (this.history.length > 18) {
      this.history.shift();
    }
  }

  private flushDamageStoreToCanvas(legIndex: 0 | 1): void {
    const leg = this.figure.legs[legIndex];
    const store = this.damageStores[legIndex];
    const img = new ImageData(new Uint8ClampedArray(store.buffer), store.width, store.height);
    leg.maskCtx.putImageData(img, 0, 0);
    leg.maskTexture.needsUpdate = true;
  }

  /**
   * Draws multi-lane vertical ladder runs ("抽丝梯纹") extending asymmetrically
   * upward and downward from a rip or snag point.
   */
  private drawLadderRuns(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    seed: number,
    elongation = 1.0
  ): void {
    const rand = makeSeededRandom(seed);
    const lanes = clamp(Math.round(rx * 0.34), 6, 18);
    const span = rx * (0.76 + 0.14 * rand(11));
    const lean = (rand(23) - 0.5) * 0.16;
    const tSide = (rand(31) - 0.5) * 0.72;

    ctx.save();
    ctx.translate(cx, cy);

    for (const sign of [-1, 1]) {
      const isLong = sign > 0 ? rand(41) > 0.35 : rand(41) <= 0.35;
      const offset = sign > 0 ? tSide : -tSide;
      const course = clamp(ry * 0.11, 3.0, 5.8);

      const track = (x: number, y: number) => {
        const t = Math.min(1, Math.abs(y) / (ry * 6 + 1));
        return (
          x * (1 - 0.22 * t) +
          rx * (((lean * y) / (ry + 1)) * 0.32 + 0.03 * Math.sin((y / (ry + 1)) * 2.3) * t)
        );
      };

      for (let lane = 0; lane < lanes; lane++) {
        const left = span * (((lane + 0.18 * Math.sin(2.4 * lane)) * 2) / lanes - 1);
        const right = span * (((lane + 1 + 0.18 * Math.sin(2.4 * (lane + 1))) * 2) / lanes - 1);
        const mid = (left + right) * 0.5;
        const u = mid / (span + 1e-4);
        const env = Math.exp(-((u - offset) ** 2) / 0.52);
        const root = ry * 0.72 * Math.sqrt(Math.max(0.04, 1 - Math.min(0.95, (mid / (rx + 1)) ** 2)));
        const len =
          ry *
          elongation *
          (0.65 + (isLong ? 4.4 : 2.6) * env) *
          (0.72 + 0.24 * rand(lane + sign * 19));
        const skew = (rand(83 + lane) - 0.5) * 2.4;

        for (let j = 0, d = 0; d < len; j++) {
          const t = d / (len + 1);
          const step = course * (0.78 + 0.58 * rand(140 + j + lane * 31));
          const y0 = sign * (root + d);
          const y1 = sign * (root + Math.min(len, d + step));
          const inset = (right - left) * (0.1 + 0.1 * rand(lane + 190) + 0.24 * smooth(0.5, 1, t));
          const x0 = left + inset;
          const x1 = right - inset;

          // R = thinned density (revealing warm skin through ladder), G = 255 intact structural fabric, B = subtle stretched thread sheen
          const tone = Math.round(36 + 70 * rand(211 + lane) + 140 * smooth(0.36, 1, t));
          const fray = Math.round((1 - t) * 165);
          ctx.fillStyle = `rgb(${tone}, 255, ${fray})`;
          ctx.beginPath();
          ctx.moveTo(track(x0, y0), y0);
          ctx.lineTo(track(x1, y0), y0 + skew);
          ctx.lineTo(track(x1, y1), y1 + skew);
          ctx.lineTo(track(x0, y1), y1);
          ctx.closePath();
          ctx.fill();

          // Horizontal cross-rung fiber bar inside ladder lane
          if (j % 2 === 0) {
            ctx.strokeStyle = `rgb(${Math.min(255, tone + 85)}, 255, ${Math.min(255, fray + 55)})`;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(track(x0, y0), y0);
            ctx.lineTo(track(x1, y0), y0 + skew);
            ctx.stroke();
          }

          d += step;
        }
      }
    }

    ctx.restore();
  }

  /**
   * Stamps a high-resolution organic jagged rip into a clean scratch canvas and
   * merges strictly monotonically into the leg's authoritative LegDamageStore:
   * - multi-lane vertical ladder runs
   * - frayed loose fiber halo (B channel)
   * - organic jagged open hole (R=0, G=0)
   * - surviving tensile yarn bridges spanning across the newly torn opening
   * - mathematically guaranteed NEVER to heal previously open holes (min(R), min(G), max(B))!
   */
  stampOrganicTear(
    legIndex: 0 | 1,
    u: number,
    v: number,
    rxNorm: number,
    ryNorm: number,
    tool: TearToolId = 'rip',
    recordUndo = true
  ): void {
    const leg = this.figure.legs[legIndex];
    const store = this.damageStores[legIndex];
    if (recordUndo) this.pushSnapshot(legIndex);

    const W = store.width;
    const H = store.height;
    const ctx = this.scratchCtx;
    // Start scratch canvas strictly intact so monotonic merge only applies THIS tear's damage delta
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgb(255, 255, 0)';
    ctx.fillRect(0, 0, W, H);

    const seed = ++this.tearCounter * 37.13 + u * 97 + v * 53;
    const rand = makeSeededRandom(seed);

    const uNorm = ((u % 1) + 1) % 1;
    // Organic lateral asymmetry when tearing near rear seam up to gluteal fold / perineal stop line
    const isRearSeam = (uNorm < 0.16 || uNorm > 0.84) && v > 0.60;
    const rearSkew = isRearSeam ? (leg.side * 0.022 + (rand(3) - 0.5) * 0.026) : 0;
    const effV = isRearSeam ? Math.max(v, PERINEUM_TEAR_V_STOP) : v;
    const cx = (((uNorm + rearSkew) % 1) + 1) % 1 * W;
    const cy = clamp(1 - effV, 0.02, 0.985) * H;
    const maxRx = tool === 'shred' ? W * 0.48 : W * 0.36;
    const maxRy = tool === 'shred' ? H * 0.40 : H * 0.32;
    const rx = clamp(rxNorm * W * (isRearSeam ? 1.14 : 1.0), 9, maxRx);
    const ry = clamp(ryNorm * H * (isRearSeam ? 1.24 : 1.0), 14, maxRy);

    // Draw wrapped across horizontal seam (cx - W, cx, cx + W) so rips near u=0/1 wrap seamlessly!
    const drawAt = (ox: number) => {
      const x = cx + ox;
      if (x < -rx * 4 || x > W + rx * 4) return;

      // 1. Ladder runs (strongest on 'snag' & 'rip', restrained on wide 'shred' & clean 'slash')
      const ladderScale =
        tool === 'snag' ? 1.85 : tool === 'slash' ? 0.45 : tool === 'shred' ? 0.72 : 1.15;
      this.drawLadderRuns(ctx, x, cy, rx, ry, seed, ladderScale);

      // 2. Soft frayed halo around the tear rim (reduces R slightly, boosts B fray)
      ctx.save();
      ctx.translate(x, cy);
      if (tool === 'slash') {
        ctx.rotate((rand(5) - 0.5) * 0.55);
      }

      const pts = 44;
      const traceJagged = (scaleX: number, scaleY: number, jitterAmt: number) => {
        ctx.beginPath();
        for (let i = 0; i <= pts; i++) {
          const ang = (i / pts) * TAU;
          const n1 = Math.sin(ang * 3 + seed) * 0.14;
          const n2 = Math.cos(ang * 7 - seed * 1.7) * 0.09;
          const n3 = (rand(i * 3 + 7) - 0.5) * jitterAmt;
          const rMul = Math.max(0.45, 1 + n1 + n2 + n3);
          const px = Math.cos(ang) * rx * scaleX * rMul;
          const py = Math.sin(ang) * ry * scaleY * rMul;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };

      // Outer stretched thinned halo (soft organic feathering)
      traceJagged(tool === 'shred' ? 1.28 : 1.22, tool === 'shred' ? 1.22 : 1.16, 0.25);
      ctx.fillStyle = 'rgb(168, 255, 130)';
      ctx.fill();

      // Inner open tear cavity (R=0, G=0, B=12 subtle micro fuzz)
      if (tool !== 'snag') {
        traceJagged(
          tool === 'slash' ? 0.36 : tool === 'shred' ? 1.08 : 0.98,
          tool === 'slash' ? 1.18 : tool === 'shred' ? 1.06 : 0.96,
          tool === 'slash' ? 0.10 : tool === 'shred' ? 0.30 : 0.27
        );
        ctx.fillStyle = 'rgb(0, 0, 12)';
        ctx.fill();

        // 3. Organic, curved, variable-tension surviving nylon strands & broken wisps!
        // Drawn on scratch canvas BEFORE monotonic merge so fresh holes get delicate strands
        // while previously opened holes strictly remain open (G=0)!
        const bridgeCount =
          tool === 'slash'
            ? 1
            : tool === 'shred'
              ? rand(12) > 0.52
                ? 1
                : 0
              : clamp(Math.round(rx / 30) + 1, 1, 3);
        for (let b = 0; b < bridgeCount; b++) {
          const frac = ((b + 0.5) / bridgeCount) * 1.25 - 0.625 + (rand(b * 7 + 2) - 0.5) * 0.22;
          const by = frac * ry * 0.78;
          const halfSpan = rx * Math.sqrt(Math.max(0.18, 1 - Math.min(0.9, frac * frac))) * 0.98;
          const droop = (rand(b * 13 + 3) - 0.35) * ry * 0.38;
          const tilt = (rand(b * 17 + 9) - 0.5) * ry * 0.28;
          ctx.strokeStyle = `rgb(${Math.round(135 + rand(b + 19) * 75)}, 195, ${Math.round(175 + rand(b + 29) * 65)})`;
          ctx.lineWidth = 0.7 + rand(b + 41) * 1.0;
          ctx.beginPath();
          ctx.moveTo(-halfSpan, by - tilt);
          ctx.bezierCurveTo(
            -halfSpan * 0.32,
            by + droop,
            halfSpan * 0.32,
            by + droop * 0.85,
            halfSpan,
            by + tilt
          );
          ctx.stroke();
        }

        const wisps = tool === 'slash' ? 6 : tool === 'shred' ? 10 : 14;
        for (let w = 0; w < wisps; w++) {
          const ang = (w / wisps) * TAU + (rand(w + 71) - 0.5) * 0.32;
          const edgeX = Math.cos(ang) * rx * 0.96;
          const edgeY = Math.sin(ang) * ry * 0.94;
          const len = (0.14 + rand(w + 91) * 0.24) * Math.min(rx, ry);
          const curlAng = ang + Math.PI + (rand(w + 113) - 0.5) * 1.1;
          ctx.strokeStyle = `rgb(${Math.round(125 + rand(w + 131) * 85)}, 180, ${Math.round(160 + rand(w + 149) * 75)})`;
          ctx.lineWidth = 0.65 + rand(w + 167) * 0.65;
          ctx.beginPath();
          ctx.moveTo(edgeX, edgeY);
          ctx.quadraticCurveTo(
            edgeX + Math.cos(curlAng + 0.35) * len * 0.55,
            edgeY + Math.sin(curlAng + 0.35) * len * 0.55,
            edgeX + Math.cos(curlAng) * len,
            edgeY + Math.sin(curlAng) * len
          );
          ctx.stroke();
        }
      } else {
        // Snag creates a small pinched central pinhole + prominent vertical run
        traceJagged(0.28, 0.38, 0.16);
        ctx.fillStyle = 'rgb(0, 0, 125)';
        ctx.fill();
      }

      ctx.restore();
    };

    drawAt(0);
    drawAt(-W);
    drawAt(W);

    // Wale-linking: draw fine run linking close existing holes on scratch canvas (monotonic merge preserves open holes!)
    for (const prev of store.snagGraph) {
      let du = Math.abs(prev.u - uNorm);
      if (du > 0.5) du = 1 - du;
      const dv = Math.abs(prev.v - effV);
      if (du < 0.065 && dv > 0.03 && dv < 0.24) {
        ctx.save();
        ctx.strokeStyle = 'rgb(95, 255, 185)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo((((prev.u % 1) + 1) % 1) * W, (1 - prev.v) * H);
        ctx.stroke();
        ctx.restore();
        store.runEdges.push({ fromU: uNorm, fromV: effV, toU: prev.u, toV: prev.v });
      }
    }

    // Strictly monotonic merge onto authoritative per-leg damage store!
    const deltaData = ctx.getImageData(0, 0, W, H).data;
    store.mergeDelta(deltaData);
    const node = { u: uNorm, v: effV, rx: rxNorm, ry: ryNorm, seed };
    store.snagGraph.push(node);
    leg.holes = store.snagGraph;
    this.damageVersion++;

    this.flushDamageStoreToCanvas(legIndex);
    this.updateLegTearRelief(leg);
    this.recomputeIntegrity();
  }

  /**
   * Releases stocking compression on skin inside torn holes (+0.011 radial rise)
   * and lifts the curled stocking rim slightly outward (+0.014) for genuine 3D tear depth.
   */
  private updateLegTearRelief(leg: LegMeshBundle): void {
    const field = leg.holes.length > 0 ? this.relief.compute(leg.maskCanvas) : null;
    const skinGeom = leg.skinMesh.geometry;
    const clothGeom = leg.clothMesh.geometry;
    const skinPos = skinGeom.attributes.position.array as Float32Array;
    const clothPos = clothGeom.attributes.position.array as Float32Array;
    const uvAttr = clothGeom.attributes.uv as THREE.BufferAttribute;

    const vertCount = (leg.U + 1) * (leg.V + 1);
    for (let id = 0; id < vertCount; id++) {
      const k = id * 3;
      const u = uvAttr.getX(id);
      const v = uvAttr.getY(id);
      // Allow full 3D compression-release skin rise & curled rim all the way up to hip/high-waist
      const contact = 1 - smooth(3.72, 3.98, v * TORSO_HEIGHT);
      const open = contact * this.relief.sample(field, u, v);

      const nx = leg.baseNormals[k];
      const ny = leg.baseNormals[k + 1];
      const nz = leg.baseNormals[k + 2];

      const skinRise = 0.012 * open;
      const looseLip = 0.015 * 4 * open * (1 - open);

      leg.restSkin[k] = leg.baseSkin[k] + nx * skinRise;
      leg.restSkin[k + 1] = leg.baseSkin[k + 1] + ny * skinRise;
      leg.restSkin[k + 2] = leg.baseSkin[k + 2] + nz * skinRise;

      skinPos[k] = leg.restSkin[k];
      skinPos[k + 1] = leg.restSkin[k + 1];
      skinPos[k + 2] = leg.restSkin[k + 2];

      const nextRestX = leg.baseCloth[k] + nx * (skinRise + looseLip);
      const nextRestY = leg.baseCloth[k + 1] + ny * (skinRise + looseLip);
      const nextRestZ = leg.baseCloth[k + 2] + nz * (skinRise + looseLip);

      // Preserve any live elastic displacement while shifting rest position
      clothPos[k] += nextRestX - leg.restCloth[k];
      clothPos[k + 1] += nextRestY - leg.restCloth[k + 1];
      clothPos[k + 2] += nextRestZ - leg.restCloth[k + 2];

      leg.restCloth[k] = nextRestX;
      leg.restCloth[k + 1] = nextRestY;
      leg.restCloth[k + 2] = nextRestZ;
    }

    skinGeom.attributes.position.needsUpdate = true;
    skinGeom.computeVertexNormals();
    closeNormalSeam(skinGeom, leg.U, leg.V);
    skinGeom.computeBoundingSphere();

    clothGeom.attributes.position.needsUpdate = true;
    clothGeom.computeVertexNormals();
    closeNormalSeam(clothGeom, leg.U, leg.V);
    clothGeom.computeBoundingSphere();

    // Re-layer active stance pose offsets cleanly on top of updated tear relief
    this.applyPoseAndRecoilToLegs();
  }

  private computeBlendedPoseOffset(
    y: number,
    side: 1 | -1
  ): { dx: number; dy: number; dz: number } {
    let dx = 0;
    let dy = 0;
    let dz = 0;
    for (const p of ['stand', 'sway', 'step', 'crossed'] as const) {
      const w = this.poseWeights[p];
      if (w < 1e-4) continue;
      const off = computeLegPoseOffset(y, side, p);
      dx += off.dx * w;
      dy += off.dy * w;
      dz += off.dz * w;
    }
    return { dx, dy, dz };
  }

  /**
   * Layers smooth blended stance offsets + snap recoil flinch onto both legs & heels
   * without altering baseSkin/baseCloth or breaking live elastic patches.
   */
  private applyPoseAndRecoilToLegs(): void {
    const recoilWave =
      this.recoilAmp > 0.001
        ? Math.sin(this.recoilPhase) * this.recoilAmp
        : 0;

    for (let li = 0; li < 2; li++) {
      const leg = this.figure.legs[li];
      const skinGeom = leg.skinMesh.geometry;
      const clothGeom = leg.clothMesh.geometry;
      const skinPos = skinGeom.attributes.position.array as Float32Array;
      const clothPos = clothGeom.attributes.position.array as Float32Array;
      const stride = leg.U + 1;
      const isRecoilLeg = li === this.recoilSide;

      // Keep any live elastic vertex offset intact when updating pose + subtle pull-follow on thigh skin
      const activeOffsetMap = new Map<number, [number, number, number]>();
      const fleshPullMap = new Map<number, [number, number, number]>();
      if (this.activeGrab && this.activeGrab.leg === leg) {
        for (const n of this.activeGrab.nodes) {
          activeOffsetMap.set(n.index, [n.dx, n.dy, n.dz]);
          if (this.activeGrab.held) {
            const row = Math.floor(n.index / stride);
            const col = n.index % stride;
            const soft = computeThighSoftness((row / leg.V) * TORSO_HEIGHT, col / leg.U, leg.side);
            if (soft > 0.01) {
              const pullFactor = 0.16 * soft;
              fleshPullMap.set(n.index, [n.dx * pullFactor, n.dy * pullFactor, n.dz * pullFactor]);
            }
          }
        }
      }
      for (const g of this.settlingGrabs) {
        if (g.leg === leg) {
          for (const n of g.nodes) {
            activeOffsetMap.set(n.index, [n.dx, n.dy, n.dz]);
          }
        }
      }

      const legImpulses = this.fleshImpulses.filter((imp) => imp.legIndex === li);

      for (let j = 0; j <= leg.V; j++) {
        const y = (j / leg.V) * TORSO_HEIGHT;
        let { dx, dy, dz } = this.computeBlendedPoseOffset(y, leg.side);
        // Subtle tactile leg flinch impulse when stocking snaps open!
        if (isRecoilLeg && recoilWave !== 0) {
          const flinchMask = 1 - smooth(2.3, 3.0, y);
          dz -= recoilWave * 0.048 * flinchMask;
          dx += leg.side * recoilWave * 0.022 * flinchMask;
        }

        const inSoftBand = legImpulses.length > 0 && y > 1.54 && y < 3.70;

        for (let i = 0; i <= leg.U; i++) {
          const id = j * stride + i;
          const k = id * 3;
          let rippleX = 0;
          let rippleY = 0;
          let rippleZ = 0;

          if (inSoftBand) {
            const soft = computeThighSoftness(y, i / leg.U, leg.side);
            if (soft > 0.004) {
              let disp = 0;
              for (const imp of legImpulses) {
                const dist = Math.hypot(
                  leg.restSkin[k] - imp.localPos.x,
                  leg.restSkin[k + 1] - imp.localPos.y,
                  leg.restSkin[k + 2] - imp.localPos.z
                );
                if (dist < 1.25) {
                  disp += computeFleshRippleDisplacement(dist, imp.age, imp.strength);
                }
              }
              const shift = disp * soft;
              rippleX = leg.baseNormals[k] * shift;
              rippleY = leg.baseNormals[k + 1] * shift;
              rippleZ = leg.baseNormals[k + 2] * shift;
            }
          }

          const pullFlesh = fleshPullMap.get(id);
          skinPos[k] = leg.restSkin[k] + dx + rippleX + (pullFlesh ? pullFlesh[0] : 0);
          skinPos[k + 1] = leg.restSkin[k + 1] + dy + rippleY + (pullFlesh ? pullFlesh[1] : 0);
          skinPos[k + 2] = leg.restSkin[k + 2] + dz + rippleZ + (pullFlesh ? pullFlesh[2] : 0);

          const live = activeOffsetMap.get(id);
          clothPos[k] = leg.restCloth[k] + dx + rippleX + (live ? live[0] : 0);
          clothPos[k + 1] = leg.restCloth[k + 1] + dy + rippleY + (live ? live[1] : 0);
          clothPos[k + 2] = leg.restCloth[k + 2] + dz + rippleZ + (live ? live[2] : 0);
        }
      }

      skinGeom.attributes.position.needsUpdate = true;
      skinGeom.computeVertexNormals();
      closeNormalSeam(skinGeom, leg.U, leg.V);

      clothGeom.attributes.position.needsUpdate = true;
      clothGeom.computeVertexNormals();
      closeNormalSeam(clothGeom, leg.U, leg.V);

      // Move ankle shoe cap along with the ankle row (y = 0.02)
      const footOff = this.computeBlendedPoseOffset(0.02, leg.side);
      const base = this.figure.heelBasePos[li];
      this.figure.heelGroups[li].position.set(
        base.x + footOff.dx,
        base.y + footOff.dy,
        base.z + footOff.dz
      );
    }
  }

  private recomputeIntegrity(): IntegrityStats {
    const legScores: [number, number] = [
      this.damageStores[0].computeIntegrity(),
      this.damageStores[1].computeIntegrity(),
    ];
    const totalHoles =
      this.damageStores[0].snagGraph.length + this.damageStores[1].snagGraph.length;

    this.integrityCache = {
      left: legScores[0],
      right: legScores[1],
      overall: (legScores[0] + legScores[1]) * 0.5,
      tearCount: totalHoles,
      damageVersion: this.damageVersion,
    };
    return this.integrityCache;
  }

  undo(): boolean {
    const snap = this.history.pop();
    if (!snap) return false;
    const leg = this.figure.legs[snap.legIndex];
    const store = this.damageStores[snap.legIndex];
    store.restore(snap.buffer, snap.snagGraph, snap.runEdges);
    leg.holes = store.snagGraph;
    this.damageVersion++;
    this.flushDamageStoreToCanvas(snap.legIndex);
    this.updateLegTearRelief(leg);
    this.recomputeIntegrity();
    return true;
  }

  resetAll(): void {
    this.history.length = 0;
    this.activeGrab = null;
    this.settlingGrabs.length = 0;
    for (let li = 0; li < 2; li++) {
      const leg = this.figure.legs[li];
      this.damageStores[li].reset();
      leg.holes = this.damageStores[li].snagGraph;
      this.flushDamageStoreToCanvas(li as 0 | 1);
      // Reset cloth & skin positions + stretch back to clean rest
      const sArr = leg.clothMesh.geometry.attributes.stretch.array as Float32Array;
      sArr.fill(0);
      leg.clothMesh.geometry.attributes.stretch.needsUpdate = true;
      const cPos = leg.clothMesh.geometry.attributes.position.array as Float32Array;
      cPos.set(leg.baseCloth);
      leg.restCloth.set(leg.baseCloth);
      const skPos = leg.skinMesh.geometry.attributes.position.array as Float32Array;
      skPos.set(leg.baseSkin);
      leg.restSkin.set(leg.baseSkin);
      leg.clothMesh.geometry.attributes.position.needsUpdate = true;
      leg.skinMesh.geometry.attributes.position.needsUpdate = true;
      leg.clothMesh.geometry.computeVertexNormals();
      leg.skinMesh.geometry.computeVertexNormals();
      closeNormalSeam(leg.clothMesh.geometry, leg.U, leg.V);
      closeNormalSeam(leg.skinMesh.geometry, leg.U, leg.V);
    }
    this.damageVersion++;
    this.applyPoseAndRecoilToLegs();
    this.recomputeIntegrity();
  }

  applyStagePreset(stage: TearStageId): void {
    this.resetAll();
    if (stage === 'intact') return;

    if (stage === 'runs') {
      // Delicate snags + vertical ladder runs on front thigh & knee
      this.stampOrganicTear(1, 0.51, 0.56, 0.042, 0.032, 'snag', false);
      this.stampOrganicTear(0, 0.48, 0.44, 0.036, 0.028, 'snag', false);
      this.stampOrganicTear(1, 0.55, 0.36, 0.03, 0.024, 'snag', false);
    } else if (stage === 'ripping') {
      // Iconic front-thigh organic tear with bridges & ladder runs + smaller knee rip
      this.stampOrganicTear(1, 0.50, 0.56, 0.088, 0.072, 'rip', false);
      this.stampOrganicTear(0, 0.49, 0.42, 0.052, 0.044, 'rip', false);
      this.stampOrganicTear(1, 0.46, 0.62, 0.042, 0.035, 'snag', false);
    } else if (stage === 'shredded') {
      // Dramatic multi-rip torn look across both thighs & calves
      this.stampOrganicTear(1, 0.50, 0.58, 0.125, 0.092, 'rip', false);
      this.stampOrganicTear(1, 0.54, 0.41, 0.092, 0.074, 'rip', false);
      this.stampOrganicTear(0, 0.48, 0.55, 0.115, 0.086, 'rip', false);
      this.stampOrganicTear(0, 0.45, 0.33, 0.072, 0.062, 'rip', false);
      this.stampOrganicTear(1, 0.47, 0.24, 0.064, 0.052, 'slash', false);
    } else if (stage === 'thigh_ring') {
      // Large shredded openings leaving clinging bands at upper thighs & ankles
      for (const li of [0, 1] as const) {
        this.stampOrganicTear(li, 0.50, 0.50, 0.20, 0.16, 'shred', false);
        this.stampOrganicTear(li, 0.54, 0.34, 0.18, 0.14, 'shred', false);
        this.stampOrganicTear(li, 0.25, 0.44, 0.18, 0.14, 'shred', false);
        this.stampOrganicTear(li, 0.78, 0.46, 0.18, 0.14, 'shred', false);
        this.stampOrganicTear(li, 0.02, 0.42, 0.18, 0.14, 'shred', false);
      }
    } else if (stage === 'stripped') {
      // Clean full-leg strip: spotless bare legs & 5-toe feet (rgb(0,0,0)) below an organic jagged
      // upper-thigh torn hem (~12-16% integrity remnant with delicate frayed rim & wisps at upper thigh only)
      for (const li of [0, 1] as const) {
        this.applyCleanStrippedRemnant(li);
      }
      this.damageVersion++;
      this.recomputeIntegrity();
    }
  }

  /**
   * Paints a crisp organic full-leg strip directly onto scratchCtx and merges monotonically:
   * - Below the jagged upper-thigh tear line (v ~ 0.78..0.86): pure bare skin rgb(0, 0, 0) with zero stray ladder streaks
   * - Along the torn upper-thigh edge: soft frayed rim + short delicate hanging wisps & subtle upward snags
   */
  private applyCleanStrippedRemnant(legIndex: 0 | 1): void {
    const leg = this.figure.legs[legIndex];
    const store = this.damageStores[legIndex];
    const W = store.width;
    const H = store.height;
    const ctx = this.scratchCtx;
    const seed = legIndex === 0 ? 11.7 : 29.3;
    const rand = makeSeededRandom(seed);

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgb(255, 255, 0)';
    ctx.fillRect(0, 0, W, H);

    // Organic periodic jagged upper-thigh hem (wraps seamlessly at u=0 and u=1)
    const hemYAt = (u: number): number => {
      const a = u * TAU;
      const baseV = legIndex === 0 ? 0.815 : 0.835;
      const wave =
        0.028 * Math.sin(a * 2 + seed) +
        0.019 * Math.cos(a * 5 - seed * 1.3) +
        0.012 * Math.sin(a * 11 + seed * 0.7) +
        0.007 * Math.cos(a * 19 - seed * 2.1);
      const tearV = clamp(baseV + wave, 0.74, 0.90);
      return (1 - tearV) * H;
    };

    const steps = 160;
    // 1. Soft frayed halo just above the torn upper-thigh hem (confined strictly to upper-thigh remnant)
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      ctx.lineTo(u * W, Math.max(0, hemYAt(u) - H * 0.024));
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = 'rgb(168, 240, 145)';
    ctx.fill();

    // 2. Spotless pure bare open skin from the jagged hem all the way down through ankle & 5-toe foot
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      ctx.lineTo(u * W, hemYAt(u));
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = 'rgb(0, 0, 0)';
    ctx.fill();

    // 3. Delicate short frayed nylon wisps right along the upper-thigh torn hem (never extending onto lower leg)
    for (let k = 0; k < 22; k++) {
      const u = (k + 0.35 + (rand(k * 7 + 3) - 0.5) * 0.5) / 22;
      const x0 = u * W;
      const y0 = hemYAt(u);
      const dropLen = H * (0.010 + rand(k * 13 + 5) * 0.022);
      const drift = (rand(k * 17 + 11) - 0.5) * W * 0.018;
      ctx.strokeStyle = `rgb(${Math.round(135 + rand(k + 23) * 75)}, 185, ${Math.round(150 + rand(k + 31) * 75)})`;
      ctx.lineWidth = 0.8 + rand(k + 41) * 0.8;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - 2);
      ctx.quadraticCurveTo(x0 + drift * 0.6, y0 + dropLen * 0.5, x0 + drift, y0 + dropLen);
      ctx.stroke();
    }

    const deltaData = ctx.getImageData(0, 0, W, H).data;
    store.mergeDelta(deltaData);
    store.snagGraph.push({
      u: 0.5,
      v: legIndex === 0 ? 0.815 : 0.835,
      rx: 0.48,
      ry: 0.40,
      seed,
    });
    leg.holes = store.snagGraph;
    this.flushDamageStoreToCanvas(legIndex);
    this.updateLegTearRelief(leg);
  }

  // ==================== REAL-TIME ELASTIC STOCKING PINCH-STRETCH-SNAP ====================

  beginStockingGrab(
    legIndex: 0 | 1,
    uv: THREE.Vector2,
    worldPoint: THREE.Vector3
  ): void {
    const leg = this.figure.legs[legIndex];
    const { U, V } = leg;
    const cx = Math.round((((uv.x % 1) + 1) % 1) * U) % U;
    const cy = clamp(Math.round(uv.y * V), 2, V - 2);

    const yHeight = uv.y * TORSO_HEIGHT;
    const rad = Math.max(0.14, sampleLegProfile(yHeight, 1));
    const reach = Math.min(0.64, 2.35 * rad);
    const cols = Math.ceil((U * reach) / (TAU * rad));
    const rows = Math.ceil((V * 0.68) / TORSO_HEIGHT);

    const nodes: ElasticPatchNode[] = [];
    const indexMap = new Map<number, number>();
    const normalAttr = leg.clothMesh.geometry.attributes.normal as THREE.BufferAttribute;

    for (let j = Math.max(1, cy - rows); j <= Math.min(V - 1, cy + rows); j++) {
      for (let col = cx - cols; col <= cx + cols; col++) {
        const i = ((col % U) + U) % U;
        const index = j * (U + 1) + i;
        const dx = ((col - cx) / U) * TAU * rad;
        const dy = ((j - cy) / V) * TORSO_HEIGHT;
        const d = Math.hypot(dx / reach, dy / 0.68);
        if (d >= 1) continue;
        indexMap.set(index, nodes.length);
        nodes.push({
          index,
          weight: Math.pow(Math.max(0, 1 - d), 2.1),
          nx: normalAttr.getX(index),
          ny: normalAttr.getY(index),
          nz: normalAttr.getZ(index),
          dx: 0,
          dy: 0,
          dz: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          nb: [],
        });
      }
    }

    for (const n of nodes) {
      const i = n.index % (U + 1);
      const start = n.index - i;
      n.nb = [
        start + ((i + U - 1) % U),
        start + ((i + 1) % U),
        n.index - (U + 1),
        n.index + (U + 1),
      ]
        .map((k) => indexMap.get(k))
        .filter((k): k is number => k !== undefined);
    }

    if (this.activeGrab) {
      this.activeGrab.held = false;
      this.settlingGrabs.push(this.activeGrab);
    }

    let apexNodeIndex = 0;
    let bestWeight = -1;
    for (let idx = 0; idx < nodes.length; idx++) {
      if (nodes[idx].weight > bestWeight) {
        bestWeight = nodes[idx].weight;
        apexNodeIndex = idx;
      }
    }

    this.activeGrab = {
      legIndex,
      leg,
      uv: uv.clone(),
      worldOrigin: worldPoint.clone(),
      targetLocal: new THREE.Vector3(),
      nodes,
      apexNodeIndex,
      held: true,
      age: 0,
      tension: 0,
    };
  }

  /**
   * Updates live elastic pull vector; returns `{ snapped: true, tension }` when
   * stretched past snap threshold so StudioScene can trigger audio + HUD update!
   */
  updateStockingPull(
    worldDragDelta: THREE.Vector3,
    cameraForward: THREE.Vector3,
    tool: TearToolId
  ): { snapped: boolean; tension: number; legIndex: 0 | 1 } | null {
    const grab = this.activeGrab;
    if (!grab || !grab.held) return null;

    const pullLen = worldDragDelta.length();
    const baseLimit = computeElasticSnapLimit(this.denier, this.elasticity);
    const limit =
      tool === 'slash'
        ? baseLimit * 0.28
        : tool === 'shred'
          ? baseLimit * 0.34
          : tool === 'snag'
            ? baseLimit * 0.52
            : baseLimit * 0.74;

    // Tent fabric noticeably outward toward the viewer as elastic tension builds!
    const elasticOutScale = 0.55 + (this.elasticity / 100) * 0.35;
    const outwardLift = 0.055 + Math.min(0.42, pullLen * elasticOutScale);
    const localDelta = worldDragDelta
      .clone()
      .addScaledVector(cameraForward, -outwardLift);
    localDelta.divide(this.figure.root.scale);
    grab.targetLocal.copy(localDelta);
    grab.tension = clamp(pullLen / limit, 0, 1.4);

    if (grab.tension >= 1.0) {
      // Snap open right at the stretched patch + trigger localized thigh soft-tissue ripple & recoil!
      const rx =
        tool === 'slash'
          ? 0.045
          : tool === 'snag'
            ? 0.036
            : tool === 'shred'
              ? clamp(0.16 + pullLen * 0.10, 0.15, 0.28)
              : clamp(0.092 + pullLen * 0.072, 0.085, 0.18);
      const ry =
        tool === 'slash'
          ? 0.088
          : tool === 'snag'
            ? 0.034
            : tool === 'shred'
              ? clamp(0.13 + pullLen * 0.09, 0.12, 0.24)
              : clamp(0.074 + pullLen * 0.062, 0.068, 0.15);
      const legIndex = grab.legIndex;
      const apexNode = grab.nodes[grab.apexNodeIndex] ?? grab.nodes[0];
      if (apexNode) {
        const ak = apexNode.index * 3;
        this.fleshImpulses.push({
          legIndex,
          localPos: new THREE.Vector3(
            grab.leg.restSkin[ak],
            grab.leg.restSkin[ak + 1],
            grab.leg.restSkin[ak + 2]
          ),
          age: 0,
          strength:
            tool === 'slash'
              ? 0.022
              : tool === 'snag'
                ? 0.028
                : tool === 'shred'
                  ? 0.054
                  : 0.046,
        });
        if (this.fleshImpulses.length > 6) this.fleshImpulses.shift();
      }
      this.recoilSide = legIndex;
      this.recoilAmp = 1.0;
      this.recoilPhase = 0;
      this.snapSkirtShock = 0.9;
      this.triggerBreastImpulse(0.32, (legIndex === 0 ? -1 : 1) * 0.18);
      this.stampOrganicTear(legIndex, grab.uv.x, grab.uv.y, rx, ry, tool, true);
      this.releaseStockingGrab(true);
      return { snapped: true, tension: 1.0, legIndex };
    }

    return { snapped: false, tension: grab.tension, legIndex: grab.legIndex };
  }

  releaseStockingGrab(alreadySnapped = false): void {
    if (!this.activeGrab) return;
    if (!alreadySnapped && this.activeGrab.tension > 0.32) {
      // Elastic spring-back also sends a subtle soft rebound ripple across the thigh flesh
      const apexNode = this.activeGrab.nodes[this.activeGrab.apexNodeIndex] ?? this.activeGrab.nodes[0];
      if (apexNode) {
        const ak = apexNode.index * 3;
        this.fleshImpulses.push({
          legIndex: this.activeGrab.legIndex,
          localPos: new THREE.Vector3(
            this.activeGrab.leg.restSkin[ak],
            this.activeGrab.leg.restSkin[ak + 1],
            this.activeGrab.leg.restSkin[ak + 2]
          ),
          age: 0,
          strength: 0.024 * clamp(this.activeGrab.tension, 0.3, 1.0),
        });
        if (this.fleshImpulses.length > 6) this.fleshImpulses.shift();
      }
    }
    this.activeGrab.held = false;
    this.activeGrab.targetLocal.set(0, 0, 0);
    this.settlingGrabs.push(this.activeGrab);
    this.activeGrab = null;
  }

  // ==================== INTERACTIVE PLEATED SKIRT LIFT-LOCK & BREEZE ====================

  private computeSkirtLiftTarget(i: number, j: number, out: THREE.Vector3): void {
    const skirt = this.figure.skirt;
    const { U, V, basePos } = skirt;
    const k = (j * (U + 1) + i) * 3;
    const bx = basePos[k];
    const by = basePos[k + 1];
    const bz = basePos[k + 2];

    if (this.skirtLiftMode === 'draped' || j === V) {
      out.set(bx, by, bz);
      return;
    }

    const u = i / U;
    const v = j / V;
    const free = Math.pow(1 - v, 1.32);
    const r = Math.hypot(bx, bz) || 1;
    const rx = bx / r;
    const rz = bz / r;

    if (this.skirtLiftMode === 'side_lift') {
      const duRaw = Math.abs(u - this.skirtSideCenterU);
      const du = Math.min(duRaw, 1 - duRaw);
      const panel = Math.exp(-Math.pow(du / 0.25, 2));
      const liftY = 0.94 * panel * free;
      const flareOut = (0.30 * panel + 0.06 * Math.sin(v * Math.PI)) * free;
      out.set(bx + rx * flareOut, by + liftY, bz + rz * flareOut);
      return;
    }

    // 'full_lift': flips & pins both front and rear pleated hem cleanly upward to waist level
    const a = (u - 0.5) * TAU;
    const liftBias = 0.94 + 0.14 * Math.abs(Math.cos(a));
    const liftY = 1.18 * liftBias * free;
    const flareOut = (0.36 * liftBias + 0.08 * Math.sin(v * Math.PI)) * free;
    out.set(bx + rx * flareOut, by + liftY, bz + rz * flareOut);
  }

  beginSkirtGrab(uv: THREE.Vector2, worldPoint: THREE.Vector3): void {
    const { U, V } = this.figure.skirt;
    const anchorU = ((uv.x % 1) + 1) % 1;
    this.skirtGrab = {
      held: true,
      anchorCol: Math.round(anchorU * U) % U,
      anchorRow: clamp(Math.round(uv.y * V), 0, V - 2),
      anchorU,
      peakLiftY: 0,
      targetOffset: new THREE.Vector3(),
      worldOrigin: worldPoint.clone(),
    };
  }

  updateSkirtPull(worldDelta: THREE.Vector3): void {
    if (!this.skirtGrab) return;
    if (worldDelta.y > this.skirtGrab.peakLiftY) {
      this.skirtGrab.peakLiftY = worldDelta.y;
    }
    // Allow lifting the skirt hem smoothly upward and outward without extreme distortion
    this.skirtGrab.targetOffset.set(
      clamp(worldDelta.x * 0.72, -0.58, 0.58),
      clamp(worldDelta.y * 0.92, -0.24, 1.02),
      clamp(worldDelta.z * 0.72 + Math.max(0, worldDelta.y) * 0.36, -0.45, 0.68)
    );
  }

  releaseSkirtGrab(): SkirtLiftMode {
    if (!this.skirtGrab) return this.skirtLiftMode;
    const pullY = this.skirtGrab.targetOffset.y;
    const liftSignal = pullY <= -0.08 ? pullY : Math.max(pullY, this.skirtGrab.peakLiftY * 0.85);
    const nextMode = resolveSkirtLiftLock(liftSignal, this.skirtLiftMode);
    if (nextMode === 'side_lift') {
      this.skirtSideCenterU = this.skirtGrab.anchorU;
    }
    this.skirtGrab.held = false;
    this.skirtGrab.targetOffset.set(0, 0, 0);
    this.skirtGrab = null;
    if (nextMode !== this.skirtLiftMode) {
      this.setSkirtLiftMode(nextMode, false);
    } else {
      this.skirtSettling = true;
    }
    return this.skirtLiftMode;
  }

  /**
   * Advances spring-mass stocking stretch/recoil and pleated skirt hem physics.
   * Returns true if any vertex buffer changed and needs a render.
   */
  step(dt: number): boolean {
    const clampedDt = clamp(dt, 0.001, 0.04);
    let dirty = false;

    // 0. Smoothly interpolate multi-pose weights & snap-recoil decay
    let needPoseApply = false;
    if (this.poseDirty) {
      const kPose = 1 - Math.exp(-7.5 * clampedDt);
      let maxDiff = 0;
      for (const p of ['stand', 'sway', 'step', 'crossed'] as const) {
        const target = p === this.targetPose ? 1 : 0;
        const diff = target - this.poseWeights[p];
        this.poseWeights[p] += diff * kPose;
        if (Math.abs(diff) > maxDiff) maxDiff = Math.abs(diff);
      }
      needPoseApply = true;
      if (maxDiff < 0.002) {
        for (const p of ['stand', 'sway', 'step', 'crossed'] as const) {
          this.poseWeights[p] = p === this.targetPose ? 1 : 0;
        }
        this.poseDirty = false;
      }
    }
    if (this.recoilAmp > 0.002) {
      this.recoilPhase += clampedDt * 26;
      this.recoilAmp *= Math.exp(-8.5 * clampedDt);
      needPoseApply = true;
      if (this.recoilAmp <= 0.002) this.recoilAmp = 0;
    }
    if (this.fleshImpulses.length > 0) {
      for (const imp of this.fleshImpulses) {
        imp.age += clampedDt;
      }
      this.fleshImpulses = this.fleshImpulses.filter((imp) => imp.age <= 1.35);
      needPoseApply = true;
    }
    if (this.activeGrab?.held) {
      needPoseApply = true;
    }
    if (needPoseApply) {
      this.applyPoseAndRecoilToLegs();
      dirty = true;
    }
    if (this.footwearDirty) {
      const kFoot = 1 - Math.exp(-9.5 * clampedDt);
      const diff = this.heelPitchTarget - this.heelPitch;
      if (Math.abs(diff) < 0.002) {
        this.heelPitch = this.heelPitchTarget;
        this.footwearDirty = false;
      } else {
        this.heelPitch += diff * kFoot;
      }
      this.figure.setFootwearPitch(this.heelPitch, this.footwearMode === 'heels');
      dirty = true;
    }
    if (this.snapSkirtShock > 0.002) {
      this.snapSkirtShock *= Math.exp(-6.5 * clampedDt);
      if (this.snapSkirtShock <= 0.002) this.snapSkirtShock = 0;
    }

    // 0b. Two-stage posterior natal cleft spread + 4-state briefs peel/drop + perineum rebound
    if (this.perineumRecovery > 0.002) {
      this.perineumRecovery = Math.max(0, this.perineumRecovery - clampedDt * 0.55);
      dirty = true;
    }
    if (this.braMode === 'off' && this.braTraceFade > 0.002) {
      this.braTraceFade = Math.max(0, this.braTraceFade - clampedDt * 0.52);
      dirty = true;
    }

    if (this.cleftDirty || this.cleftGrab !== null || this.briefsPeelGrab !== null) {
      const fleshStiff = this.cleftGrab ? 115 : 96;
      const fleshDamp = this.cleftGrab ? 16 : 12.5;
      const fAcc = (this.cleftTarget - this.cleftFlesh) * fleshStiff - this.cleftFleshVel * fleshDamp;
      this.cleftFleshVel += fAcc * clampedDt;
      this.cleftFlesh = clamp(this.cleftFlesh + this.cleftFleshVel * clampedDt, 0, 0.9);

      // Briefs rear seam follows flesh a subtle beat behind for authentic elastic edge cling!
      const clothTarget = this.cleftFlesh * 0.88;
      const cAcc = (clothTarget - this.cleftCloth) * 58 - this.cleftClothVel * 10.5;
      this.cleftClothVel += cAcc * clampedDt;
      this.cleftCloth = clamp(this.cleftCloth + this.cleftClothVel * clampedDt, 0, 0.85);

      const kBriefs = 1 - Math.exp(-9.0 * clampedDt);
      this.briefsPeel += (this.briefsPeelTarget - this.briefsPeel) * kBriefs;
      this.briefsDrop += (this.briefsDropTarget - this.briefsDrop) * kBriefs;
      this.perineumPress += (this.perineumPressTarget - this.perineumPress) * (1 - Math.exp(-6.5 * clampedDt));

      this.applyPosteriorCleftDeformation();
      dirty = true;

      if (
        !this.cleftGrab &&
        !this.briefsPeelGrab &&
        Math.abs(this.cleftFlesh - this.cleftTarget) < 0.0015 &&
        Math.abs(this.cleftFleshVel) < 0.004 &&
        Math.abs(this.cleftCloth - clothTarget) < 0.0015 &&
        Math.abs(this.cleftClothVel) < 0.004 &&
        Math.abs(this.briefsPeel - this.briefsPeelTarget) < 0.002 &&
        Math.abs(this.briefsDrop - this.briefsDropTarget) < 0.002 &&
        Math.abs(this.perineumPress - this.perineumPressTarget) < 0.002
      ) {
        this.cleftFlesh = this.cleftTarget;
        this.cleftFleshVel = 0;
        this.cleftCloth = this.cleftTarget * 0.88;
        this.cleftClothVel = 0;
        this.briefsPeel = this.briefsPeelTarget;
        this.briefsDrop = this.briefsDropTarget;
        this.perineumPress = this.perineumPressTarget;
        this.cleftDirty = false;
      }
    }

    // 0c. Upper-body breathing, breastSoftField damped inertia, bra straps & 4-state white shirt transitions
    let needUpperRebuild = this.upperBodyDirty;
    if (this.windEnabled) {
      this.breathPhase += clampedDt * 1.15;
      needUpperRebuild = true;
    }
    const kUpper = 1 - Math.exp(-8.0 * clampedDt);
    const dHem = this.shirtTargetWeights.hemUp - this.shirtWeights.hemUp;
    const dOpen = this.shirtTargetWeights.open - this.shirtWeights.open;
    const dStrap = this.strapSlideTarget - this.strapSlide;
    if (Math.abs(dHem) > 0.0015 || Math.abs(dOpen) > 0.0015 || Math.abs(dStrap) > 0.0015) {
      this.shirtWeights.hemUp += dHem * kUpper;
      this.shirtWeights.open += dOpen * kUpper;
      this.strapSlide += dStrap * kUpper;
      needUpperRebuild = true;
    } else if (this.upperBodyDirty) {
      this.shirtWeights.hemUp = this.shirtTargetWeights.hemUp;
      this.shirtWeights.open = this.shirtTargetWeights.open;
      this.strapSlide = this.strapSlideTarget;
    }

    if (
      Math.abs(this.breastJiggleY) > 0.001 ||
      Math.abs(this.breastJiggleVelY) > 0.004 ||
      Math.abs(this.breastJiggleX) > 0.001 ||
      Math.abs(this.breastJiggleVelX) > 0.004
    ) {
      const ay = -this.breastJiggleY * 68 - this.breastJiggleVelY * 7.8;
      const ax = -this.breastJiggleX * 56 - this.breastJiggleVelX * 7.5;
      this.breastJiggleVelY += ay * clampedDt;
      this.breastJiggleVelX += ax * clampedDt;
      this.breastJiggleY = clamp(this.breastJiggleY + this.breastJiggleVelY * clampedDt, -1.0, 1.0);
      this.breastJiggleX = clamp(this.breastJiggleX + this.breastJiggleVelX * clampedDt, -1.0, 1.0);
      needUpperRebuild = true;
    } else {
      this.breastJiggleY = 0;
      this.breastJiggleVelY = 0;
      this.breastJiggleX = 0;
      this.breastJiggleVelX = 0;
    }

    if (needUpperRebuild) {
      this.rebuildUpperBodyMeshes();
      dirty = true;
      if (
        Math.abs(this.shirtTargetWeights.hemUp - this.shirtWeights.hemUp) <= 0.0015 &&
        Math.abs(this.shirtTargetWeights.open - this.shirtWeights.open) <= 0.0015 &&
        Math.abs(this.strapSlideTarget - this.strapSlide) <= 0.0015 &&
        this.breastJiggleY === 0 &&
        this.breastJiggleX === 0
      ) {
        this.upperBodyDirty = false;
      }
    }

    // 1. Update active & settling stocking elastic patches
    const patches: ActiveGrab[] = [];
    if (this.activeGrab) patches.push(this.activeGrab);
    for (const g of this.settlingGrabs) patches.push(g);

    const touchedLegs = new Set<LegMeshBundle>();

    for (const g of patches) {
      g.age += clampedDt;
      const leg = g.leg;
      const geom = leg.clothMesh.geometry;
      const posArr = geom.attributes.position.array as Float32Array;
      const stretchArr = geom.attributes.stretch.array as Float32Array;
      const U = leg.U;

      let maxDisp = 0;
      const stiff = g.held ? 85 : 135;
      const damp = g.held ? 14 : 15;
      const coupling = 0.24;

      for (const n of g.nodes) {
        // Target local offset with outward normal tenting so fabric never clips inside skin
        let tx = 0;
        let ty = 0;
        let tz = 0;
        if (g.held) {
          tx = g.targetLocal.x * n.weight;
          ty = g.targetLocal.y * n.weight;
          tz = g.targetLocal.z * n.weight;
          // Ensure outward component >= 0 so fabric lifts off the leg cleanly
          const dotN = tx * n.nx + ty * n.ny + tz * n.nz;
          if (dotN < 0.004 * n.weight) {
            const lift = 0.015 * n.weight - dotN;
            tx += n.nx * lift;
            ty += n.ny * lift;
            tz += n.nz * lift;
          }
        }

        // Neighbor elastic membrane smoothing
        let avgX = 0;
        let avgY = 0;
        let avgZ = 0;
        if (n.nb.length > 0) {
          for (const nbIdx of n.nb) {
            const nb = g.nodes[nbIdx];
            avgX += nb.dx;
            avgY += nb.dy;
            avgZ += nb.dz;
          }
          avgX /= n.nb.length;
          avgY /= n.nb.length;
          avgZ /= n.nb.length;
        }

        const ax = (tx - n.dx) * stiff + (avgX - n.dx) * stiff * coupling - n.vx * damp;
        const ay = (ty - n.dy) * stiff + (avgY - n.dy) * stiff * coupling - n.vy * damp;
        const az = (tz - n.dz) * stiff + (avgZ - n.dz) * stiff * coupling - n.vz * damp;

        n.vx += ax * clampedDt;
        n.vy += ay * clampedDt;
        n.vz += az * clampedDt;
        n.dx += n.vx * clampedDt;
        n.dy += n.vy * clampedDt;
        n.dz += n.vz * clampedDt;

        // Prevent inward penetration into leg skin
        const intoLeg = n.dx * n.nx + n.dy * n.ny + n.dz * n.nz;
        if (intoLeg < 0) {
          n.dx -= n.nx * intoLeg;
          n.dy -= n.ny * intoLeg;
          n.dz -= n.nz * intoLeg;
        }

        const disp = Math.hypot(n.dx, n.dy, n.dz);
        if (disp > maxDisp) maxDisp = disp;

        const k = n.index * 3;
        const row = Math.floor(n.index / (U + 1));
        const pOff = this.computeBlendedPoseOffset((row / leg.V) * TORSO_HEIGHT, leg.side);
        posArr[k] = leg.restCloth[k] + pOff.dx + n.dx;
        posArr[k + 1] = leg.restCloth[k + 1] + pOff.dy + n.dy;
        posArr[k + 2] = leg.restCloth[k + 2] + pOff.dz + n.dz;
        stretchArr[n.index] = clamp(disp * 4.2, 0, 1.2);

        // Mirror col 0 to col U so seam stays airtight
        const col = n.index % (U + 1);
        if (col === 0) {
          const seamIdx = n.index + U;
          posArr[seamIdx * 3] = posArr[k];
          posArr[seamIdx * 3 + 1] = posArr[k + 1];
          posArr[seamIdx * 3 + 2] = posArr[k + 2];
          stretchArr[seamIdx] = stretchArr[n.index];
        }
      }

      touchedLegs.add(leg);
      dirty = true;

      if (!g.held && maxDisp < 0.0012) {
        // Zero out cleanly when settled (preserving active pose offset)
        for (const n of g.nodes) {
          const k = n.index * 3;
          const row = Math.floor(n.index / (U + 1));
          const pOff = this.computeBlendedPoseOffset((row / leg.V) * TORSO_HEIGHT, leg.side);
          posArr[k] = leg.restCloth[k] + pOff.dx;
          posArr[k + 1] = leg.restCloth[k + 1] + pOff.dy;
          posArr[k + 2] = leg.restCloth[k + 2] + pOff.dz;
          stretchArr[n.index] = 0;
        }
        g.age = 999;
      }
    }

    this.settlingGrabs = this.settlingGrabs.filter((g) => g.age < 99);

    for (const leg of touchedLegs) {
      const geom = leg.clothMesh.geometry;
      geom.attributes.position.needsUpdate = true;
      geom.attributes.stretch.needsUpdate = true;
      geom.computeVertexNormals();
      closeNormalSeam(geom, leg.U, leg.V);
    }

    // 2. Update pleated skirt drape (lift-lock + interactive hem-lift + studio breeze)
    const skirt = this.figure.skirt;
    if (!skirt.mesh.visible) {
      return dirty;
    }

    const sPos = skirt.mesh.geometry.attributes.position.array as Float32Array;
    const { U, V, basePos, velocities } = skirt;

    if (this.windEnabled) {
      this.windPhase += clampedDt * 1.45;
    }

    let skirtMoved = false;
    const stride = U + 1;
    const stiffS = 48;
    const dampS = 9.0;

    for (let j = 0; j < V; j++) {
      // j = 0 at hem (maximum freedom), j = V at waist seam (pinned!)
      const v = j / V;
      const free = Math.pow(1 - v, 1.55);
      for (let i = 0; i <= U; i++) {
        const idx = j * stride + i;
        const k = idx * 3;
        const u = i / U;

        this.computeSkirtLiftTarget(i, j, this.skirtTargetScratch);
        let targetX = this.skirtTargetScratch.x;
        let targetY = this.skirtTargetScratch.y;
        let targetZ = this.skirtTargetScratch.z;

        // Gentle studio breeze + snap recoil shockwave rippling hem pleats
        if (this.windEnabled || this.snapSkirtShock > 0.002) {
          const breezeScale = this.skirtLiftMode === 'draped' ? 1.0 : 0.45;
          const breeze = this.windEnabled
            ? (Math.sin(this.windPhase + u * TAU * 2.0) * 0.016 +
                Math.cos(this.windPhase * 1.65 - u * TAU * 3.0) * 0.009) *
              breezeScale
            : 0;
          const shock =
            this.snapSkirtShock * 0.036 * Math.sin(this.recoilPhase * 0.8 + u * TAU * 3.0);
          const wave = breeze + shock;
          const r = Math.hypot(basePos[k], basePos[k + 2]) || 1;
          targetX += (basePos[k] / r) * wave * free;
          targetZ += (basePos[k + 2] / r) * wave * free;
          targetY += Math.abs(wave) * 0.25 * free;
        }

        // Interactive skirt hem lift drag
        if (this.skirtGrab) {
          const colDistRaw = Math.abs(i - this.skirtGrab.anchorCol);
          const colDist = Math.min(colDistRaw, U - colDistRaw) / (U * 0.24);
          const falloff = Math.exp(-colDist * colDist * 1.7) * free;
          targetX += this.skirtGrab.targetOffset.x * falloff;
          targetY += this.skirtGrab.targetOffset.y * falloff;
          targetZ += this.skirtGrab.targetOffset.z * falloff;
        }

        const ax = (targetX - sPos[k]) * stiffS - velocities[k] * dampS;
        const ay = (targetY - sPos[k + 1]) * stiffS - velocities[k + 1] * dampS;
        const az = (targetZ - sPos[k + 2]) * stiffS - velocities[k + 2] * dampS;

        velocities[k] += ax * clampedDt;
        velocities[k + 1] += ay * clampedDt;
        velocities[k + 2] += az * clampedDt;

        sPos[k] += velocities[k] * clampedDt;
        sPos[k + 1] += velocities[k + 1] * clampedDt;
        sPos[k + 2] += velocities[k + 2] * clampedDt;

        if (
          Math.abs(velocities[k]) + Math.abs(velocities[k + 1]) + Math.abs(velocities[k + 2]) >
            0.0005 ||
          Math.abs(targetX - sPos[k]) + Math.abs(targetY - sPos[k + 1]) + Math.abs(targetZ - sPos[k + 2]) >
            0.0015
        ) {
          skirtMoved = true;
        }
      }
    }

    if (!skirtMoved && !this.skirtGrab) {
      this.skirtSettling = false;
    }

    if (skirtMoved || this.skirtGrab || this.windEnabled) {
      skirt.mesh.geometry.attributes.position.needsUpdate = true;
      skirt.mesh.geometry.computeVertexNormals();
      closeNormalSeam(skirt.mesh.geometry, U, V);
      skirt.mesh.geometry.computeBoundingBox();
      skirt.mesh.geometry.computeBoundingSphere();
      this.figure.updateHemShadowTexture(false);
      dirty = true;
    }

    return dirty;
  }
}

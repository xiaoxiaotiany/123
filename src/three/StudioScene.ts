import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TearAudioEngine } from '../audio/tearAudio';
import {
  BUST_SHAPE_PRESETS,
  isPerineumCameraAllowed,
  resolvePerineumCamera,
  type BraModeId,
  type BriefsCoverageId,
  type BriefsModeId,
  type BustPresetId,
  type PerineumSheenId,
  type TopLiftMode,
} from '../simulation/anatomyMath';
import {
  BODY_PRESET_MAP,
  BRIEFS_COLORS,
  BRIEFS_STYLES,
  CAMERA_PRESETS,
  LIGHTING_PRESETS,
  SKIRT_STYLES,
  STOCKING_STYLE_MAP,
  type BodyPresetId,
  type BriefsColorId,
  type BriefsStyleId,
  type CameraPresetId,
  type FootwearMode,
  type InteractionMode,
  type LightingPresetId,
  type PosePresetId,
  type SkirtLiftMode,
  type SkirtStyleId,
  type StockingStyleId,
  type TearStageId,
  type TearToolId,
} from '../simulation/hosieryCatalog';
import {
  FilamentPhysicsEngine,
  type IntegrityStats,
} from '../simulation/elasticPhysics';
import {
  createAnatomicalFigure,
  type AnatomicalFigure,
} from './anatomicalFigure';
import {
  createBackdropMaterial,
  makeSrgbColor,
  setSrgbColor,
  type SharedShaderUniforms,
} from './filamentShaders';
import { PinchHandRig } from './pinchHand';
import {
  createSkinTextures,
  createTextileLibrary,
  type SkinTexturePack,
  type TextileLibrary,
} from './textileTextures';

export interface StudioSceneCallbacks {
  onIntegrityChange?: (stats: IntegrityStats) => void;
  onActiveTearChange?: (tearing: boolean) => void;
  onTensionChange?: (tension: number) => void;
  onSkirtLiftChange?: (mode: SkirtLiftMode) => void;
  onTopLiftChange?: (mode: TopLiftMode) => void;
  onBriefsModeChange?: (mode: BriefsModeId) => void;
  onCameraChange?: (cam: CameraPresetId) => void;
  onCleftSpreadChange?: (spread: number) => void;
  onWebGLContextLost?: (lost: boolean) => void;
}

const PATTERN_MODE_INDEX: Record<string, number> = {
  plain: 0,
  fishnet_wide: 1,
  fishnet_fine: 2,
  floral_lace: 3,
  garter_lace: 4,
  polka: 5,
  seam: 6,
};

const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _dragPlane = new THREE.Plane();
const _planeHit = new THREE.Vector3();
const _dragDelta = new THREE.Vector3();
const _camForward = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class StudioScene {
  private readonly container: HTMLElement;
  private readonly callbacks: StudioSceneCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly audio: TearAudioEngine;
  private readonly skinTextures: SkinTexturePack;
  private readonly textiles: TextileLibrary;
  private readonly sharedUniforms: SharedShaderUniforms;
  private readonly backdropMat: THREE.ShaderMaterial;
  private readonly backdropMesh: THREE.Mesh;
  private readonly figure: AnatomicalFigure;
  private readonly pinchHand: PinchHandRig;
  private readonly physics: FilamentPhysicsEngine;
  private readonly envRT: THREE.WebGLRenderTarget;

  private interactionMode: InteractionMode = 'tear';
  private tearTool: TearToolId = 'rip';
  private activeStyle: StockingStyleId = 'black_sheer';
  private activeBody: BodyPresetId = 'classic';
  private activeSkirt: SkirtStyleId = 'noir_stripe';
  private activeSkirtLift: SkirtLiftMode = 'draped';
  private activeBriefsStyle: BriefsStyleId = 'lace';
  private activeBriefsColor: BriefsColorId = 'ivory';
  private activeBriefsCoverage: BriefsCoverageId = 'full_back';
  private activeBriefsMode: BriefsModeId = 'on';
  private activePerineumSheen: PerineumSheenId = 'dry';
  private activeBustPreset: BustPresetId = 'balanced';
  private activeBraStyle: BriefsStyleId = 'lace';
  private activeBraColor: BriefsColorId = 'ivory';
  private activeBraMode: BraModeId = 'on';
  private activeTopLift: TopLiftMode = 'draped';
  private activeLighting: LightingPresetId = 'studio';
  private activePose: PosePresetId = 'stand';
  private activeFootwear: FootwearMode = 'heels';
  private activeCamera: CameraPresetId = 'full';
  private denier = STOCKING_STYLE_MAP.black_sheer.defaultDenier;
  private glossMultiplier = 1.0;
  private elasticity = 65;
  private windEnabled = true;

  // Pointer drag state
  private pointerMode: 'none' | 'stocking' | 'skirt' | 'cleft' | 'shirt' | 'briefs' = 'none';
  private dragOriginWorld = new THREE.Vector3();
  private activePointerId = -1;
  private lastSkirtTapTime = 0;
  private lastShirtTapTime = 0;
  private lastCleftReported = 0;

  // Smooth exponential camera preset transition (framed for full ankle-to-head figure)
  private cameraAnimating = false;
  private camTargetPos = new THREE.Vector3(0.34, 3.58, 13.85);
  private camTargetLook = new THREE.Vector3(0, 3.42, 0.0);
  private camTargetFov = 34;
  private perineumMacroTarget = 0;

  // Render loop & pacing
  private disposed = false;
  private frameId = 0;
  private lastTime = performance.now();
  private renderBusy = false;
  private renderDirty = false;
  private continuousRunning = false;

  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: StudioSceneCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = false;
    this.renderer.setSize(
      Math.max(1, container.clientWidth),
      Math.max(1, container.clientHeight),
      false
    );
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Procedural studio environment for patent heels & briefs PBR sheen
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    // Lighting for standard PBR accessories (heels/briefs)
    const keyLight = new THREE.DirectionalLight(0xfff3e6, 2.2);
    keyLight.position.set(3.2, 5.4, 4.8);
    this.scene.add(keyLight);
    const hemiLight = new THREE.HemisphereLight(0xdce4f0, 0x453a38, 1.1);
    this.scene.add(hemiLight);

    // Studio cyclorama backdrop quad (screen-space gradient + subtle studio glow)
    const initLight = LIGHTING_PRESETS[0];
    this.backdropMat = createBackdropMaterial(initLight.bgTopHex, initLight.bgBottomHex);
    this.backdropMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.backdropMat);
    this.backdropMesh.frustumCulled = false;
    this.backdropMesh.renderOrder = -100;
    this.scene.add(this.backdropMesh);

    const aspect =
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(34, aspect, 0.08, 40);
    this.camera.position.copy(this.camTargetPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.camTargetLook);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = true;
    this.controls.minDistance = 0.78;
    this.controls.maxDistance = 15.5;
    this.controls.maxPolarAngle = Math.PI * 0.86;
    this.controls.minPolarAngle = Math.PI * 0.12;
    this.controls.addEventListener('start', () => {
      this.cameraAnimating = false;
    });
    this.controls.addEventListener('change', () => {
      this.requestRender();
    });
    this.controls.update();

    this.audio = new TearAudioEngine();
    this.skinTextures = createSkinTextures(this.renderer);
    this.textiles = createTextileLibrary(this.renderer);

    const initStyle = STOCKING_STYLE_MAP.black_sheer;
    const initBody = BODY_PRESET_MAP.classic;
    const initBust = BUST_SHAPE_PRESETS.balanced;
    const dummyEdge = new THREE.DataTexture(
      new Uint8Array([135, 140, 0, 255]),
      1,
      1,
      THREE.RGBAFormat
    );
    dummyEdge.needsUpdate = true;

    this.sharedUniforms = {
      uInspectionLight: { value: initLight.inspectLight },
      uKeyTint: { value: new THREE.Vector3(...initLight.keyTint) },
      uAmbientTint: { value: new THREE.Vector3(...initLight.ambientTint) },
      uEdgeTexture: { value: dummyEdge },
      uSkinBaseColor: { value: makeSrgbColor(initBody.skinHex) },
      uSkinRoughBias: { value: initBody.roughBias },
      uMannequinMode: { value: initBody.mannequin },
      uStockingBaseColor: { value: makeSrgbColor(initStyle.baseColor) },
      uStockingSheenColor: { value: makeSrgbColor(initStyle.sheenColor) },
      uCustomTint: { value: makeSrgbColor('#5c1422') },
      uCustomTintMix: { value: 0.0 },
      uStockingColorMode: { value: initStyle.colorMode },
      uStockingPatternMode: { value: PATTERN_MODE_INDEX[initStyle.pattern] ?? 0 },
      uStockingPatternMap: { value: this.textiles.floralLace },
      uDenier: { value: initStyle.defaultDenier },
      uGlossBoost: { value: initStyle.glossBoost },
      uGlossMultiplier: { value: this.glossMultiplier },
      uThighTopY: { value: initStyle.thighTopY },
      uSkirtMap: { value: this.textiles.woolFlannel },
      uSkirtStyle: { value: 0 },
      uSkirtTint: { value: makeSrgbColor('#181a1f') },
      uBriefsCoverage: { value: 0.0 },
      uCleftSpread: { value: 0.0 },
      uBraMode: { value: 0.0 },
      uBustImfY: { value: initBust.imfY },
      uBustCleavageGap: { value: initBust.cleavageGap },
      uShirtOpen: { value: 0.0 },
      uShirtHemUp: { value: 0.0 },
      uShirtVisible: { value: 1.0 },
      uPerineumMacro: { value: 0.0 },
      uBriefsMode: { value: 0.0 },
      uBriefsPeel: { value: 0.0 },
      uPerineumPress: { value: 1.0 },
      uPerineumRecovery: { value: 0.0 },
      uPerineumSheen: { value: 0.0 },
      uBraTraceFade: { value: 1.0 },
    };

    this.figure = createAnatomicalFigure(this.sharedUniforms, this.skinTextures);
    this.syncBriefsAppearance();
    this.syncBraAppearance();
    this.scene.add(this.figure.root);
    this.pinchHand = new PinchHandRig();
    this.scene.add(this.pinchHand.group);
    dummyEdge.dispose();

    this.physics = new FilamentPhysicsEngine(this.figure);
    this.physics.setDenier(this.denier);
    this.physics.setElasticity(this.elasticity);
    // Keep breeze calm by default on software GL for crisp responsiveness, active on GPU
    this.windEnabled = !this.isSoftwareGl;
    this.physics.setWindEnabled(this.windEnabled);

    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
      this.startLoop();
    } else {
      this.requestRender();
    }
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    // Capture phase ensures fabric grab intercepts pointerdown BEFORE OrbitControls begins orbiting
    dom.addEventListener('pointerdown', this.onPointerDown, true);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onWebGLContextLost?.(true);
  };

  private onContextRestored = (): void => {
    this.callbacks.onWebGLContextLost?.(false);
    this.requestRender();
  };

  private setPointerNdc(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    _ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.interactionMode === 'orbit') return;

    this.setPointerNdc(e);
    _raycaster.setFromCamera(_ndc, this.camera);

    // 1. Check fitted white shirt first when visible (drag up -> hem_up, drag sideways -> open, double-tap -> draped)
    const shirtHits = this.figure.shirt.group.visible
      ? _raycaster.intersectObject(this.figure.shirt.torsoMesh, false)
      : [];
    const skirtHits = this.figure.skirt.mesh.visible
      ? _raycaster.intersectObject(this.figure.skirt.mesh, false)
      : [];
    const clothMeshes = [
      this.figure.legs[0].clothMesh,
      this.figure.legs[1].clothMesh,
    ];
    const clothHits = _raycaster.intersectObjects(clothMeshes, false);

    const shirtHit = shirtHits[0];
    const skirtHit = skirtHits[0];
    const clothHit = clothHits[0];

    if (
      shirtHit &&
      (!skirtHit || shirtHit.distance <= skirtHit.distance) &&
      (!clothHit || shirtHit.distance <= clothHit.distance)
    ) {
      e.stopImmediatePropagation();
      const now = performance.now();
      if (this.activeTopLift !== 'draped' && now - this.lastShirtTapTime < 340) {
        this.lastShirtTapTime = 0;
        this.setTopLiftMode('draped');
        this.callbacks.onTopLiftChange?.('draped');
        return;
      }
      this.lastShirtTapTime = now;
      this.pointerMode = 'shirt';
      this.activePointerId = e.pointerId;
      this.controls.enabled = false;
      this.dragOriginWorld.copy(shirtHit.point);
      this.camera.getWorldDirection(_camForward);
      _dragPlane.setFromNormalAndCoplanarPoint(_camForward, this.dragOriginWorld);
      this.audio.playFabricSwap();
      return;
    }

    if (skirtHit && (!clothHit || skirtHit.distance <= clothHit.distance)) {
      if (!skirtHit.uv) return;
      e.stopImmediatePropagation();
      const now = performance.now();
      if (this.activeSkirtLift !== 'draped' && now - this.lastSkirtTapTime < 340) {
        this.lastSkirtTapTime = 0;
        this.setSkirtLiftMode('draped');
        this.callbacks.onSkirtLiftChange?.('draped');
        return;
      }
      this.lastSkirtTapTime = now;
      this.pointerMode = 'skirt';
      this.activePointerId = e.pointerId;
      this.controls.enabled = false;
      this.dragOriginWorld.copy(skirtHit.point);
      this.camera.getWorldDirection(_camForward);
      _dragPlane.setFromNormalAndCoplanarPoint(_camForward, this.dragOriginWorld);
      this.physics.beginSkirtGrab(skirtHit.uv, skirtHit.point);
      this.audio.playFabricSwap();
      this.ensureSimulationRunning();
      return;
    }

    // 3. Direct 3D briefs leg-edge / gusset peeling when skirt is lifted/hidden and briefs are on/peeled
    const skirtUncovered =
      this.activeSkirtLift === 'full_lift' || this.activeSkirtLift === 'hidden';
    if (
      skirtUncovered &&
      this.figure.briefs.group.visible &&
      (this.activeBriefsMode === 'on' || this.activeBriefsMode === 'peel_side') &&
      this.tearTool === 'rip'
    ) {
      const briefsHit = _raycaster.intersectObject(this.figure.briefs.mesh, false)[0];
      if (
        briefsHit &&
        briefsHit.uv &&
        briefsHit.uv.y < 0.46 &&
        (!clothHit || briefsHit.distance <= clothHit.distance + 0.06)
      ) {
        e.stopImmediatePropagation();
        const localHit = this.figure.bodyGroup.worldToLocal(briefsHit.point.clone());
        const side: 1 | -1 = localHit.x >= 0 ? 1 : -1;
        this.pointerMode = 'briefs';
        this.activePointerId = e.pointerId;
        this.controls.enabled = false;
        this.dragOriginWorld.copy(briefsHit.point);
        this.camera.getWorldDirection(_camForward);
        _dragPlane.setFromNormalAndCoplanarPoint(_camForward, this.dragOriginWorld);
        this.physics.beginBriefsPeelGrab(side, briefsHit.point);
        this.audio.playFabricSwap();
        this.ensureSimulationRunning();
        return;
      }
    }

    // 4. Rear natal cleft spread hit proxy (when camera behind + skirt lifted/hidden + upper/mid gluteal cheeks)
    const rearExposed = this.camera.position.z < -0.4 && skirtUncovered;
    if (rearExposed && this.tearTool === 'rip') {
      const cleftHit = _raycaster.intersectObject(this.figure.cleftProxyMesh, false)[0];
      if (cleftHit) {
        const localHit = this.figure.bodyGroup.worldToLocal(cleftHit.point.clone());
        if (
          localHit.y > 3.25 &&
          localHit.y < 3.82 &&
          Math.abs(localHit.x) > 0.05 &&
          Math.abs(localHit.x) < 0.58
        ) {
          e.stopImmediatePropagation();
          const side: 1 | -1 = localHit.x >= 0 ? 1 : -1;
          this.pointerMode = 'cleft';
          this.activePointerId = e.pointerId;
          this.controls.enabled = false;
          this.dragOriginWorld.copy(cleftHit.point);
          this.camera.getWorldDirection(_camForward);
          _dragPlane.setFromNormalAndCoplanarPoint(_camForward, this.dragOriginWorld);
          this.physics.beginCleftGrab(side, cleftHit.point);
          this.ensureSimulationRunning();
          return;
        }
      }
    }

    if (clothHit && clothHit.uv) {
      e.stopImmediatePropagation();
      const legIndex: 0 | 1 =
        clothHit.object === this.figure.legs[0].clothMesh ? 0 : 1;
      this.pointerMode = 'stocking';
      this.activePointerId = e.pointerId;
      this.controls.enabled = false;
      this.dragOriginWorld.copy(clothHit.point);
      this.camera.getWorldDirection(_camForward);
      _dragPlane.setFromNormalAndCoplanarPoint(_camForward, this.dragOriginWorld);
      this.physics.beginStockingGrab(legIndex, clothHit.uv, clothHit.point);
      this.callbacks.onActiveTearChange?.(true);
      this.ensureSimulationRunning();
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.pointerMode === 'none' || e.pointerId !== this.activePointerId) return;

    this.setPointerNdc(e);
    _raycaster.setFromCamera(_ndc, this.camera);
    if (!_raycaster.ray.intersectPlane(_dragPlane, _planeHit)) return;

    _dragDelta.copy(_planeHit).sub(this.dragOriginWorld);

    if (this.pointerMode === 'shirt') {
      if (_dragDelta.y > 0.22 && this.activeTopLift !== 'hem_up') {
        this.setTopLiftMode('hem_up');
        this.callbacks.onTopLiftChange?.('hem_up');
      } else if (Math.abs(_dragDelta.x) > 0.22 && this.activeTopLift !== 'open') {
        this.setTopLiftMode('open');
        this.callbacks.onTopLiftChange?.('open');
      } else if (_dragDelta.y < -0.20 && this.activeTopLift !== 'draped') {
        this.setTopLiftMode('draped');
        this.callbacks.onTopLiftChange?.('draped');
      }
      this.requestRender();
      return;
    }

    if (this.pointerMode === 'briefs') {
      const peel = this.physics.updateBriefsPeelPull(_dragDelta, this.isSoftwareGl);
      this.sharedUniforms.uBriefsPeel.value = peel;
      this.sharedUniforms.uPerineumPress.value = this.physics.getPerineumPress();
      this.requestRender();
      return;
    }

    if (this.pointerMode === 'cleft') {
      const spread = this.physics.updateCleftPull(_dragDelta, this.isSoftwareGl);
      this.sharedUniforms.uCleftSpread.value = spread;
      if (Math.abs(spread - this.lastCleftReported) > 0.025) {
        this.lastCleftReported = spread;
        this.callbacks.onCleftSpreadChange?.(spread);
      }
      this.requestRender();
      return;
    }

    if (this.pointerMode === 'skirt') {
      this.physics.updateSkirtPull(_dragDelta);
      this.requestRender();
      return;
    }

    if (this.pointerMode === 'stocking') {
      this.camera.getWorldDirection(_camForward);
      const res = this.physics.updateStockingPull(_dragDelta, _camForward, this.tearTool);
      if (res) {
        this.callbacks.onTensionChange?.(res.tension);
        if (res.snapped) {
          this.audio.playSnapBreak(this.tearTool);
          this.callbacks.onIntegrityChange?.(this.physics.getIntegrity());
          this.callbacks.onTensionChange?.(0);
          if (
            this.tearTool === 'slash' ||
            this.tearTool === 'snag' ||
            this.tearTool === 'shred'
          ) {
            this.dragOriginWorld.copy(_planeHit);
            const hit = _raycaster.intersectObject(
              this.figure.legs[res.legIndex].clothMesh,
              false
            )[0];
            if (hit?.uv) {
              this.physics.beginStockingGrab(res.legIndex, hit.uv, hit.point);
            } else {
              this.finishPointerDrag();
            }
          } else {
            this.finishPointerDrag();
          }
        } else if (res.tension > 0.25) {
          this.audio.playStretchTick(res.tension);
        }
      }
      this.requestRender();
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.pointerMode === 'none') return;
    if (e.pointerId !== this.activePointerId) return;
    this.finishPointerDrag();
  };

  private finishPointerDrag(): void {
    if (this.pointerMode === 'stocking') {
      this.physics.releaseStockingGrab();
      this.callbacks.onTensionChange?.(0);
      this.callbacks.onActiveTearChange?.(false);
    } else if (this.pointerMode === 'skirt') {
      const resolved = this.physics.releaseSkirtGrab();
      if (resolved !== this.activeSkirtLift) {
        this.activeSkirtLift = resolved;
        if (this.isSoftwareGl) {
          this.physics.setSkirtLiftMode(resolved, true);
        }
        this.callbacks.onSkirtLiftChange?.(resolved);
      }
    } else if (this.pointerMode === 'briefs') {
      const resolved = this.physics.releaseBriefsPeelGrab(this.isSoftwareGl);
      const changed = resolved !== this.activeBriefsMode;
      this.activeBriefsMode = resolved;
      this.syncBriefsUniforms();
      if (changed) {
        this.callbacks.onBriefsModeChange?.(resolved);
        if (this.isPerineumCameraActive()) {
          const routed = resolvePerineumCamera(this.activeSkirtLift, this.activeBriefsMode);
          if (routed && routed !== this.activeCamera) {
            this.setCameraPreset(routed);
            this.callbacks.onCameraChange?.(routed);
          }
        }
      }
    } else if (this.pointerMode === 'cleft') {
      this.physics.releaseCleftGrab(this.isSoftwareGl);
      if (this.isSoftwareGl) {
        this.sharedUniforms.uCleftSpread.value = 0;
        this.lastCleftReported = 0;
        this.callbacks.onCleftSpreadChange?.(0);
      }
    }
    this.pointerMode = 'none';
    this.activePointerId = -1;
    this.controls.enabled = true;
    this.requestRender();
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.requestRender();
  }

  // ==================== PUBLIC CONTROLS API ====================

  setStyle(styleId: StockingStyleId, denierOverride?: number): void {
    this.activeStyle = styleId;
    const cfg = STOCKING_STYLE_MAP[styleId];
    this.denier = denierOverride ?? cfg.defaultDenier;
    this.physics.setDenier(this.denier);

    setSrgbColor(this.sharedUniforms.uStockingBaseColor.value, cfg.baseColor);
    setSrgbColor(this.sharedUniforms.uStockingSheenColor.value, cfg.sheenColor);
    this.sharedUniforms.uStockingColorMode.value = cfg.colorMode;
    this.sharedUniforms.uStockingPatternMode.value =
      PATTERN_MODE_INDEX[cfg.pattern] ?? 0;
    this.sharedUniforms.uDenier.value = this.denier;
    this.sharedUniforms.uGlossBoost.value = cfg.glossBoost;
    this.sharedUniforms.uThighTopY.value = cfg.thighTopY;

    if (cfg.pattern === 'fishnet_wide') {
      this.sharedUniforms.uStockingPatternMap.value = this.textiles.fishnetWide;
    } else if (cfg.pattern === 'fishnet_fine') {
      this.sharedUniforms.uStockingPatternMap.value = this.textiles.fishnetFine;
    } else if (cfg.pattern === 'floral_lace' || cfg.pattern === 'garter_lace') {
      this.sharedUniforms.uStockingPatternMap.value = this.textiles.floralLace;
    } else if (cfg.pattern === 'polka') {
      this.sharedUniforms.uStockingPatternMap.value = this.textiles.polkaDot;
    }

    const density = THREE.MathUtils.clamp((this.denier - 5) / 115, 0.12, 0.95);
    for (const leg of this.figure.legs) {
      leg.skinMaterial.uniforms.uStockingDensity.value = density;
    }

    this.audio.playFabricSwap();
    this.requestRender();
  }

  setDenier(denier: number): void {
    this.denier = denier;
    this.physics.setDenier(denier);
    this.sharedUniforms.uDenier.value = denier;
    const density = THREE.MathUtils.clamp((denier - 5) / 115, 0.12, 0.95);
    for (const leg of this.figure.legs) {
      leg.skinMaterial.uniforms.uStockingDensity.value = density;
    }
    this.requestRender();
  }

  setCustomDye(hex: string | null): void {
    if (!hex) {
      this.sharedUniforms.uCustomTintMix.value = 0.0;
    } else {
      setSrgbColor(this.sharedUniforms.uCustomTint.value, hex);
      this.sharedUniforms.uCustomTintMix.value = 0.92;
    }
    this.requestRender();
  }

  setGlossMultiplier(multiplier: number): void {
    this.glossMultiplier = THREE.MathUtils.clamp(multiplier, 0.35, 2.25);
    this.sharedUniforms.uGlossMultiplier.value = this.glossMultiplier;
    this.requestRender();
  }

  setElasticity(elasticity: number): void {
    this.elasticity = THREE.MathUtils.clamp(elasticity, 20, 100);
    this.physics.setElasticity(this.elasticity);
  }

  setPose(pose: PosePresetId): void {
    this.activePose = pose;
    this.physics.setPose(pose, this.isSoftwareGl);
    if (!this.isSoftwareGl) {
      this.ensureSimulationRunning();
    }
    this.requestRender();
  }

  setFootwearMode(mode: FootwearMode): void {
    if (this.activeFootwear === mode) return;
    this.activeFootwear = mode;
    this.physics.setFootwearMode(mode, this.isSoftwareGl);
    this.audio.playFabricSwap();
    if (!this.isSoftwareGl) {
      this.ensureSimulationRunning();
    }
    this.requestRender();
  }

  setInteractionMode(mode: InteractionMode): void {
    this.interactionMode = mode;
    if (mode === 'orbit' && this.pointerMode !== 'none') {
      this.finishPointerDrag();
    }
    this.renderer.domElement.style.cursor = mode === 'tear' ? 'crosshair' : 'grab';
  }

  setTearTool(tool: TearToolId): void {
    this.tearTool = tool;
  }

  setSkirtStyle(styleId: SkirtStyleId): void {
    this.activeSkirt = styleId;
    const cfg = SKIRT_STYLES.find((s) => s.id === styleId) ?? SKIRT_STYLES[0];
    this.sharedUniforms.uSkirtStyle.value = cfg.shaderStyle;
    setSrgbColor(this.sharedUniforms.uSkirtTint.value, cfg.baseHex);

    if (styleId === 'noir_stripe') {
      this.sharedUniforms.uSkirtMap.value = this.textiles.woolFlannel;
    } else if (styleId === 'tartan_slate') {
      this.sharedUniforms.uSkirtMap.value = this.textiles.tartanSlate;
    } else if (styleId === 'tartan_crimson') {
      this.sharedUniforms.uSkirtMap.value = this.textiles.tartanCrimson;
    } else {
      this.sharedUniforms.uSkirtMap.value = this.textiles.ivoryWool;
    }
    this.audio.playFabricSwap();
    this.requestRender();
  }

  private syncBriefsAppearance(): void {
    const styleCfg =
      BRIEFS_STYLES.find((s) => s.id === this.activeBriefsStyle) ?? BRIEFS_STYLES[0];
    const colorCfg =
      BRIEFS_COLORS.find((c) => c.id === this.activeBriefsColor) ?? BRIEFS_COLORS[0];
    const tex =
      styleCfg.id === 'lace'
        ? this.textiles.briefsLace
        : styleCfg.id === 'satin'
          ? this.textiles.briefsSatin
          : this.textiles.briefsCotton;
    this.figure.briefs.setAppearance(styleCfg, colorCfg, tex);
  }

  private syncBraAppearance(): void {
    const styleCfg =
      BRIEFS_STYLES.find((s) => s.id === this.activeBraStyle) ?? BRIEFS_STYLES[0];
    const colorCfg =
      BRIEFS_COLORS.find((c) => c.id === this.activeBraColor) ?? BRIEFS_COLORS[0];
    const tex =
      styleCfg.id === 'lace'
        ? this.textiles.briefsLace
        : styleCfg.id === 'satin'
          ? this.textiles.briefsSatin
          : this.textiles.briefsCotton;
    this.figure.bra.setAppearance(styleCfg, colorCfg, tex);
  }

  private isPerineumCameraActive(): boolean {
    return (
      this.activeCamera === 'perineum_gusset' ||
      this.activeCamera === 'perineum_release' ||
      this.activeCamera === 'perineum_bare'
    );
  }

  private syncBriefsUniforms(): void {
    const modeIdx =
      this.activeBriefsMode === 'on'
        ? 0.0
        : this.activeBriefsMode === 'peel_side'
          ? 1.0
          : this.activeBriefsMode === 'mid_thigh'
            ? 2.0
            : 3.0;
    this.sharedUniforms.uBriefsMode.value = modeIdx;
    this.sharedUniforms.uBriefsPeel.value = this.physics.getBriefsPeel();
    this.sharedUniforms.uPerineumPress.value = this.physics.getPerineumPress();
    this.sharedUniforms.uPerineumRecovery.value = this.physics.getPerineumRecovery();
  }

  setSkirtLiftMode(mode: SkirtLiftMode): void {
    this.activeSkirtLift = mode;
    this.physics.setSkirtLiftMode(mode, this.isSoftwareGl);
    this.audio.playFabricSwap();
    // Auto-fallback out of perineum macro view whenever skirt drops to draped/side_lift
    if (!isPerineumCameraAllowed(mode, this.activeBriefsMode) && this.isPerineumCameraActive()) {
      const fallback: CameraPresetId = mode === 'side_lift' ? 'back34' : 'back';
      this.setCameraPreset(fallback);
      this.callbacks.onCameraChange?.(fallback);
    }
    if (!this.isSoftwareGl) {
      this.ensureSimulationRunning();
    }
    this.requestRender();
  }

  setBriefsStyle(styleId: BriefsStyleId): void {
    this.activeBriefsStyle = styleId;
    this.syncBriefsAppearance();
    this.audio.playFabricSwap();
    this.requestRender();
  }

  setBriefsColor(colorId: BriefsColorId): void {
    this.activeBriefsColor = colorId;
    this.syncBriefsAppearance();
    this.requestRender();
  }

  setBriefsCoverage(coverage: BriefsCoverageId): void {
    this.activeBriefsCoverage = coverage;
    this.sharedUniforms.uBriefsCoverage.value = coverage === 'high_cut' ? 1.0 : 0.0;
    this.physics.setBriefsCoverage(coverage, this.isSoftwareGl);
    this.audio.playFabricSwap();
    this.requestRender();
  }

  setBriefsMode(mode: BriefsModeId): void {
    this.activeBriefsMode = mode;
    this.physics.setBriefsMode(mode, this.isSoftwareGl);
    this.syncBriefsUniforms();
    this.audio.playFabricSwap();
    // Keep active perineum close-up synced to the matching sub-camera (gusset / release / bare)
    if (this.isPerineumCameraActive()) {
      const routed = resolvePerineumCamera(this.activeSkirtLift, mode);
      if (routed && routed !== this.activeCamera) {
        this.setCameraPreset(routed);
        this.callbacks.onCameraChange?.(routed);
      }
    }
    if (!this.isSoftwareGl) {
      this.ensureSimulationRunning();
    }
    this.requestRender();
  }

  setPerineumSheen(sheen: PerineumSheenId): void {
    this.activePerineumSheen = sheen;
    this.sharedUniforms.uPerineumSheen.value = sheen === 'dewy' ? 1.0 : 0.0;
    this.requestRender();
  }

  setBustPreset(preset: BustPresetId): void {
    this.activeBustPreset = preset;
    const b = BUST_SHAPE_PRESETS[preset];
    this.sharedUniforms.uBustImfY.value = b.imfY;
    this.sharedUniforms.uBustCleavageGap.value = b.cleavageGap;
    this.physics.setBustPreset(preset, this.isSoftwareGl);
    if (!this.isSoftwareGl) {
      this.ensureSimulationRunning();
    }
    this.requestRender();
  }

  setBraStyle(styleId: BriefsStyleId): void {
    this.activeBraStyle = styleId;
    this.syncBraAppearance();
    this.audio.playFabricSwap();
    this.requestRender();
  }

  setBraColor(colorId: BriefsColorId): void {
    this.activeBraColor = colorId;
    this.syncBraAppearance();
    this.requestRender();
  }

  setBraMode(mode: BraModeId): void {
    this.activeBraMode = mode;
    this.sharedUniforms.uBraMode.value = mode === 'on' ? 0.0 : mode === 'straps_down' ? 1.0 : 2.0;
    this.physics.setBraMode(mode, this.isSoftwareGl);
    this.audio.playFabricSwap();
    if (!this.isSoftwareGl) {
      this.ensureSimulationRunning();
    }
    this.requestRender();
  }

  setTopLiftMode(mode: TopLiftMode): void {
    this.activeTopLift = mode;
    this.sharedUniforms.uShirtVisible.value = mode === 'hidden' ? 0.0 : 1.0;
    this.physics.setTopLiftMode(mode, this.isSoftwareGl);
    if (this.isSoftwareGl) {
      const w = this.physics.getShirtWeights();
      this.sharedUniforms.uShirtHemUp.value = w.hemUp;
      this.sharedUniforms.uShirtOpen.value = w.open;
    }
    this.audio.playFabricSwap();
    if (!this.isSoftwareGl) {
      this.ensureSimulationRunning();
    }
    this.requestRender();
  }

  setBodyPreset(presetId: BodyPresetId): void {
    this.activeBody = presetId;
    const cfg = BODY_PRESET_MAP[presetId];
    setSrgbColor(this.sharedUniforms.uSkinBaseColor.value, cfg.skinHex);
    this.sharedUniforms.uSkinRoughBias.value = cfg.roughBias;
    this.sharedUniforms.uMannequinMode.value = cfg.mannequin;
    this.figure.applyBodyProportions(cfg.thighScale, cfg.hipScale, cfg.heightScale);
    this.requestRender();
  }

  setLightingPreset(presetId: LightingPresetId): void {
    this.activeLighting = presetId;
    const cfg = LIGHTING_PRESETS.find((l) => l.id === presetId) ?? LIGHTING_PRESETS[0];
    this.sharedUniforms.uInspectionLight.value = cfg.inspectLight;
    this.sharedUniforms.uKeyTint.value.set(...cfg.keyTint);
    this.sharedUniforms.uAmbientTint.value.set(...cfg.ambientTint);
    setSrgbColor(this.backdropMat.uniforms.uTopColor.value, cfg.bgTopHex);
    setSrgbColor(this.backdropMat.uniforms.uBottomColor.value, cfg.bgBottomHex);
    this.requestRender();
  }

  setCameraPreset(presetId: CameraPresetId | 'perineum'): void {
    let resolvedId: CameraPresetId;
    if (
      presetId === 'perineum' ||
      presetId === 'perineum_gusset' ||
      presetId === 'perineum_release' ||
      presetId === 'perineum_bare'
    ) {
      if (!isPerineumCameraAllowed(this.activeSkirtLift, this.activeBriefsMode)) {
        resolvedId = this.activeSkirtLift === 'side_lift' ? 'back34' : 'back';
        this.callbacks.onCameraChange?.(resolvedId);
      } else if (presetId === 'perineum') {
        resolvedId =
          resolvePerineumCamera(this.activeSkirtLift, this.activeBriefsMode) ?? 'back';
        this.callbacks.onCameraChange?.(resolvedId);
      } else {
        resolvedId = presetId;
      }
    } else {
      resolvedId = presetId;
    }

    this.activeCamera = resolvedId;
    const cfg = CAMERA_PRESETS.find((c) => c.id === resolvedId) ?? CAMERA_PRESETS[0];
    this.camTargetPos.set(...cfg.position);
    this.camTargetLook.set(...cfg.target);
    this.camTargetFov = cfg.fov ?? 34;
    this.perineumMacroTarget = cfg.isPerineum ? 1.0 : 0.0;

    if (this.isSoftwareGl) {
      this.camera.position.copy(this.camTargetPos);
      this.controls.target.copy(this.camTargetLook);
      if (Math.abs(this.camera.fov - this.camTargetFov) > 0.01) {
        this.camera.fov = this.camTargetFov;
        this.camera.updateProjectionMatrix();
      }
      this.sharedUniforms.uPerineumMacro.value = this.perineumMacroTarget;
      this.controls.update();
      this.cameraAnimating = false;
      this.requestRender();
    } else {
      this.cameraAnimating = true;
      this.ensureSimulationRunning();
    }
  }

  setWindEnabled(enabled: boolean): void {
    this.windEnabled = enabled;
    this.physics.setWindEnabled(enabled);
    if (enabled && !this.isSoftwareGl) {
      this.ensureSimulationRunning();
    }
    this.requestRender();
  }

  applyTearStage(stage: TearStageId): void {
    this.physics.applyStagePreset(stage);
    this.callbacks.onIntegrityChange?.(this.physics.getIntegrity());
    if (stage !== 'intact') {
      this.audio.playTearPulse('rip', 0.85);
    } else {
      this.audio.playFabricSwap();
    }
    this.requestRender();
  }

  undoTear(): void {
    if (this.physics.undo()) {
      this.callbacks.onIntegrityChange?.(this.physics.getIntegrity());
      this.requestRender();
    }
  }

  resetTears(): void {
    this.physics.resetAll();
    this.callbacks.onIntegrityChange?.(this.physics.getIntegrity());
    this.audio.playFabricSwap();
    this.requestRender();
  }

  setAudioEnabled(enabled: boolean): void {
    this.audio.setEnabled(enabled);
  }

  // ==================== RENDER LOOP & SOFTWARE-GL PACING ====================

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private ensureSimulationRunning(): void {
    if (this.isSoftwareGl) {
      this.requestRender();
      return;
    }
    if (!this.continuousRunning) {
      this.startLoop();
    }
  }

  private startLoop(): void {
    if (this.continuousRunning || this.disposed) return;
    this.continuousRunning = true;
    this.lastTime = performance.now();
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      this.stepFrame(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    this.frameId = requestAnimationFrame(tick);
  }

  private stepFrame(dt: number): void {
    if (this.cameraAnimating) {
      const k = 1 - Math.exp(-7.5 * dt);
      this.camera.position.lerp(this.camTargetPos, k);
      this.controls.target.lerp(this.camTargetLook, k);
      const nextFov = THREE.MathUtils.lerp(this.camera.fov, this.camTargetFov, k);
      if (Math.abs(nextFov - this.camera.fov) > 0.005) {
        this.camera.fov = nextFov;
        this.camera.updateProjectionMatrix();
      }
      if (
        this.camera.position.distanceTo(this.camTargetPos) < 0.008 &&
        this.controls.target.distanceTo(this.camTargetLook) < 0.008 &&
        Math.abs(this.camera.fov - this.camTargetFov) < 0.05
      ) {
        this.camera.position.copy(this.camTargetPos);
        this.controls.target.copy(this.camTargetLook);
        this.camera.fov = this.camTargetFov;
        this.camera.updateProjectionMatrix();
        this.cameraAnimating = false;
      }
    }
    const macroCurr = this.sharedUniforms.uPerineumMacro.value;
    if (Math.abs(macroCurr - this.perineumMacroTarget) > 0.002) {
      this.sharedUniforms.uPerineumMacro.value = THREE.MathUtils.lerp(
        macroCurr,
        this.perineumMacroTarget,
        1 - Math.exp(-7.0 * dt)
      );
    } else {
      this.sharedUniforms.uPerineumMacro.value = this.perineumMacroTarget;
    }

    this.controls.update();
    this.physics.step(dt);

    // Sync live posterior cleft spread, 4-state briefs/perineum recovery & 4-state shirt uniforms
    const liveSpread = this.physics.getCleftSpread();
    this.sharedUniforms.uCleftSpread.value = liveSpread;
    if (Math.abs(liveSpread - this.lastCleftReported) > 0.03) {
      this.lastCleftReported = liveSpread;
      this.callbacks.onCleftSpreadChange?.(liveSpread);
    }
    this.sharedUniforms.uBriefsPeel.value = this.physics.getBriefsPeel();
    this.sharedUniforms.uPerineumPress.value = this.physics.getPerineumPress();
    this.sharedUniforms.uPerineumRecovery.value = this.physics.getPerineumRecovery();
    this.sharedUniforms.uBraTraceFade.value = this.physics.getBraTraceFade();
    const sw = this.physics.getShirtWeights();
    this.sharedUniforms.uShirtHemUp.value = sw.hemUp;
    this.sharedUniforms.uShirtOpen.value = sw.open;

    const pinch = this.physics.getActivePinchInfo();
    this.pinchHand.update(
      pinch.active,
      pinch.worldPos,
      pinch.outwardNormal,
      pinch.pullDir,
      this.camera.position,
      pinch.tension,
      dt,
      this.isSoftwareGl
    );
  }

  requestRender(): void {
    if (this.disposed || this.continuousRunning) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;
      const now = performance.now();
      const dt = Math.min(0.04, Math.max(0.012, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.stepFrame(dt);
      this.renderer.render(this.scene, this.camera);

      const done = () => {
        if (this.disposed) return;
        this.renderBusy = false;
        // Keep stepping cleanly on software GL while user actively holds or fabric settles
        if (this.renderDirty || this.pointerMode !== 'none') {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown, true);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.controls.dispose();
    this.pinchHand.dispose();
    this.figure.dispose();
    this.backdropMesh.geometry.dispose();
    this.backdropMat.dispose();
    this.skinTextures.dispose();
    this.textiles.dispose();
    this.envRT.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}

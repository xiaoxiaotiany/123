import * as THREE from 'three';
import {
  ANATOMICAL_TOE_SPECS,
  BUST_SHAPE_PRESETS,
  DEFAULT_CLEFT_CONFIG,
  DRESS_CENTER_Z,
  HEAD_BASE_Y,
  HEEL_OUTSOLE_LOCAL_Y,
  LEG_COLS,
  LEG_ROWS,
  SKIRT_COLS,
  SKIRT_FRONT_WAIST,
  SKIRT_PLEATS,
  SKIRT_ROWS,
  SKIRT_SEAM_Y,
  STUDIO_FLOOR_Y,
  TAU,
  TORSO_HEIGHT,
  UPPER_TORSO_TOP,
  braEdgeBounds,
  briefsDeformedSurfacePoint,
  briefsLowerEdgeY,
  briefsUpperEdgeY,
  clamp,
  computeFootGroundOffsetY,
  evaluateArmCenter,
  evaluateFootSurfacePoint,
  evaluateLegPoint,
  evaluateShirtTorsoPoint,
  evaluateToePlacement,
  foldDepth,
  foldOffset,
  legCenter,
  lerp,
  pelvicSurfacePoint,
  pleatAmount,
  sampleLegProfile,
  smooth,
  torsoSection,
  upperTorsoSurfacePoint,
  type BriefsDeformState,
  type BustPresetId,
  type PosteriorCleftConfig,
  type ShirtWeights,
  type UpperBodyMotion,
} from '../simulation/anatomyMath';
import type { BriefsColorConfig, BriefsStyleConfig } from '../simulation/hosieryCatalog';
import {
  createBriefsMaterial,
  createHairMaterial,
  createShirtMaterial,
  createSkinMaterial,
  createSkirtMaterial,
  createStockingMaterial,
  setSrgbColor,
  type SharedShaderUniforms,
} from './filamentShaders';
import type { SkinTexturePack } from './textileTextures';

export interface LegMeshBundle {
  side: 1 | -1;
  id: 'left' | 'right';
  U: number;
  V: number;
  skinMesh: THREE.Mesh;
  clothMesh: THREE.Mesh;
  skinMaterial: THREE.ShaderMaterial;
  clothMaterial: THREE.ShaderMaterial;
  /** Original undeformed skin positions (length = (U+1)*(V+1)*3) */
  baseSkin: Float32Array;
  /** Original undeformed cloth positions */
  baseCloth: Float32Array;
  /** Current resting cloth positions (incorporates tear relief + body morph) */
  restCloth: Float32Array;
  /** Current resting skin positions (incorporates tear compression-release bulge) */
  restSkin: Float32Array;
  /** Outward unit normals at base pose for quick relief offsets */
  baseNormals: Float32Array;
  /** High-res 1024x1536 Canvas2D tear integrity map (R=density, G=solid, B=fray) */
  maskCanvas: HTMLCanvasElement;
  maskCtx: CanvasRenderingContext2D;
  maskTexture: THREE.CanvasTexture;
  /** Recorded tear holes on this leg */
  holes: Array<{
    u: number;
    v: number;
    rx: number;
    ry: number;
    seed: number;
  }>;
}

export interface SkirtMeshBundle {
  mesh: THREE.Mesh;
  waistbandMesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  U: number;
  V: number;
  basePos: Float32Array;
  restPos: Float32Array;
  velocities: Float32Array;
  topY: number;
  hemY: number;
}

export interface BriefsBundle {
  group: THREE.Group;
  mesh: THREE.Mesh;
  bowGroup: THREE.Group;
  material: THREE.ShaderMaterial;
  bowMaterial: THREE.ShaderMaterial;
  U: number;
  V: number;
  setAppearance: (
    styleCfg: BriefsStyleConfig,
    colorCfg: BriefsColorConfig,
    texture: THREE.Texture
  ) => void;
  rebuild: (state: BriefsDeformState, cleft?: Partial<PosteriorCleftConfig>) => void;
  setVisible: (visible: boolean) => void;
}

export interface BraBundle {
  group: THREE.Group;
  cupMesh: THREE.Mesh;
  bowGroup: THREE.Group;
  leftStrap: THREE.Mesh;
  rightStrap: THREE.Mesh;
  material: THREE.ShaderMaterial;
  trimMaterial: THREE.ShaderMaterial;
  setAppearance: (
    styleCfg: BriefsStyleConfig,
    colorCfg: BriefsColorConfig,
    texture: THREE.Texture
  ) => void;
  rebuild: (bustPreset: BustPresetId, strapSlide: number, motion?: UpperBodyMotion) => void;
  setVisible: (visible: boolean) => void;
}

export interface ShirtBundle {
  group: THREE.Group;
  torsoMesh: THREE.Mesh;
  collarMesh: THREE.Mesh;
  leftSleeveMesh: THREE.Mesh;
  rightSleeveMesh: THREE.Mesh;
  torsoMaterial: THREE.ShaderMaterial;
  collarMaterial: THREE.ShaderMaterial;
  sleeveMaterial: THREE.ShaderMaterial;
  rebuild: (bustPreset: BustPresetId, weights: ShirtWeights, motion?: UpperBodyMotion) => void;
  setVisible: (visible: boolean) => void;
}

export interface AnatomicalFigure {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  legs: [LegMeshBundle, LegMeshBundle];
  heelGroups: [THREE.Group, THREE.Group];
  heelBasePos: [THREE.Vector3, THREE.Vector3];
  upperTorsoMesh: THREE.Mesh;
  armMeshes: [THREE.Mesh, THREE.Mesh];
  headGroup: THREE.Group;
  cleftProxyMesh: THREE.Mesh;
  briefs: BriefsBundle;
  bra: BraBundle;
  shirt: ShirtBundle;
  skirt: SkirtMeshBundle;
  edgeTexture: THREE.DataTexture;
  edgePixels: Uint8Array;
  edgeBins: number;
  setFootwearPitch: (heelPitch: number, showHeels: boolean) => void;
  rebuildUpperTorso: (bustPreset: BustPresetId, motion?: UpperBodyMotion) => void;
  rebuildPosteriorCleft: (
    cleftFlesh: Partial<PosteriorCleftConfig>,
    cleftCloth: Partial<PosteriorCleftConfig>,
    briefsState: BriefsDeformState
  ) => void;
  updateHemShadowTexture: (skirtHidden?: boolean) => void;
  applyBodyProportions: (thighScale: number, hipScale: number, heightScale: number) => void;
  dispose: () => void;
}

const DEFAULT_BRIEFS_STATE: BriefsDeformState = {
  coverage: 'full_back',
  peelProgress: 0,
  dropProgress: 0,
  peelSide: 1,
};

/**
 * Welds vertex normals along the cylindrical u=0 / u=1 seam so lighting & sheen
 * wrap seamlessly with zero vertical seam artifact.
 */
export function closeNormalSeam(geom: THREE.BufferGeometry, U: number, V: number): void {
  const nAttr = geom.attributes.normal as THREE.BufferAttribute;
  const arr = nAttr.array as Float32Array;
  const stride = U + 1;
  for (let j = 0; j <= V; j++) {
    const a = j * stride * 3;
    const b = (j * stride + U) * 3;
    const nx = arr[a] + arr[b];
    const ny = arr[a + 1] + arr[b + 1];
    const nz = arr[a + 2] + arr[b + 2];
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    arr[a] = arr[b] = nx * inv;
    arr[a + 1] = arr[b + 1] = ny * inv;
    arr[a + 2] = arr[b + 2] = nz * inv;
  }
  nAttr.needsUpdate = true;
}

function buildIndexedGrid(
  U: number,
  V: number,
  sampleFn: (u: number, v: number, i: number, j: number) => [number, number, number],
  flipWinding = false,
  closedU = true
): THREE.BufferGeometry {
  const verts = (U + 1) * (V + 1);
  const positions = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);
  const indices: number[] = [];

  for (let j = 0; j <= V; j++) {
    const v = j / V;
    for (let i = 0; i <= U; i++) {
      const u = i / U;
      const idx = j * (U + 1) + i;
      const [x, y, z] = sampleFn(u, v, i, j);
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let j = 0; j < V; j++) {
    for (let i = 0; i < U; i++) {
      const a = j * (U + 1) + i;
      const b = a + 1;
      const c = a + (U + 1);
      const d = c + 1;
      if (flipWinding) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  if (closedU) closeNormalSeam(geom, U, V);
  return geom;
}

function createIntegrityMaskCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1536;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = 'rgb(255, 255, 0)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { canvas, ctx, texture };
}

function computeStockingFromSkin(
  skinPos: Float32Array,
  skinNorms: Float32Array,
  outCloth: Float32Array,
  vertCount: number,
  briefsState: BriefsDeformState = DEFAULT_BRIEFS_STATE,
  briefsVisible = true
): void {
  const pelvicPresence = briefsVisible
    ? (1 - smooth(0.15, 0.78, briefsState.dropProgress)) *
      (1 - 0.55 * smooth(0.25, 0.95, briefsState.peelProgress))
    : 0;

  for (let idx = 0; idx < vertCount; idx++) {
    const k = idx * 3;
    const px = skinPos[k];
    const py = skinPos[k + 1];
    const pz = skinPos[k + 2];
    const rHoriz = Math.hypot(px, pz) || 1;
    const sinA = px / rHoriz;
    const cosA = pz / rHoriz;
    const briefsLow = briefsLowerEdgeY(sinA, cosA, briefsState.coverage);
    const briefsHigh = briefsUpperEdgeY(sinA, cosA);
    // Broadened smooth clearance envelope so sheer nylon NEVER z-fights or clips through the lower rear briefs gusset
    const overBriefs =
      pelvicPresence *
      smooth(briefsLow - 0.14, briefsLow + 0.02, py) *
      (1 - smooth(briefsHigh - 0.02, briefsHigh + 0.12, py));
    const offset = 0.0046 + 0.0245 * overBriefs;
    const midlineLock = py > 3.08 ? smooth(0.0, 0.042, Math.abs(px)) : 1.0;
    const rearMid =
      pelvicPresence > 0.05 && pz < -0.08 && py > 2.94 && py < 3.86
        ? pelvicPresence *
          Math.exp(-Math.pow(Math.abs(px) / 0.44, 2)) *
          smooth(2.94, 3.08, py) *
          (1 - smooth(3.54, 3.86, py))
        : 0;
    outCloth[k] = px + skinNorms[k] * offset * midlineLock;
    outCloth[k + 1] = py + skinNorms[k + 1] * offset;
    outCloth[k + 2] = pz + skinNorms[k + 2] * offset - 0.042 * rearMid;
  }
}

function buildLegBundle(
  side: 1 | -1,
  shared: SharedShaderUniforms,
  skinTextures: SkinTexturePack
): LegMeshBundle {
  const U = LEG_COLS;
  const V = LEG_ROWS;

  const skinGeom = buildIndexedGrid(
    U,
    V,
    (u, v) => {
      const p = evaluateLegPoint(u, v, side, DEFAULT_CLEFT_CONFIG);
      return [p.x, p.y, p.z];
    },
    false
  );

  const vertCount = (U + 1) * (V + 1);
  const baseSkin = new Float32Array(skinGeom.attributes.position.array as Float32Array);
  const restSkin = new Float32Array(baseSkin);
  const baseNormals = new Float32Array(skinGeom.attributes.normal.array as Float32Array);

  const clothPositions = new Float32Array(vertCount * 3);
  const stretchArr = new Float32Array(vertCount);
  const restWaleArr = new Float32Array(vertCount * 3);

  computeStockingFromSkin(baseSkin, baseNormals, clothPositions, vertCount);

  const stride = U + 1;
  for (let j = 0; j <= V; j++) {
    const j0 = Math.max(0, j - 1);
    const j1 = Math.min(V, j + 1);
    for (let i = 0; i <= U; i++) {
      const idx = j * stride + i;
      const a = (j0 * stride + i) * 3;
      const b = (j1 * stride + i) * 3;
      const wx = clothPositions[b] - clothPositions[a];
      const wy = clothPositions[b + 1] - clothPositions[a + 1];
      const wz = clothPositions[b + 2] - clothPositions[a + 2];
      const inv = 1 / (Math.hypot(wx, wy, wz) || 1);
      restWaleArr[idx * 3] = wx * inv;
      restWaleArr[idx * 3 + 1] = wy * inv;
      restWaleArr[idx * 3 + 2] = wz * inv;
    }
  }

  const clothGeom = new THREE.BufferGeometry();
  clothGeom.setAttribute('position', new THREE.BufferAttribute(clothPositions, 3));
  clothGeom.setAttribute('uv', skinGeom.attributes.uv.clone());
  clothGeom.setAttribute('stretch', new THREE.BufferAttribute(stretchArr, 1));
  clothGeom.setAttribute('restWale', new THREE.BufferAttribute(restWaleArr, 3));
  clothGeom.setIndex(skinGeom.getIndex()!.clone());
  clothGeom.computeVertexNormals();
  closeNormalSeam(clothGeom, U, V);

  const baseCloth = new Float32Array(clothPositions);
  const restCloth = new Float32Array(clothPositions);

  const { canvas: maskCanvas, ctx: maskCtx, texture: maskTexture } = createIntegrityMaskCanvas();

  const skinMaterial = createSkinMaterial(
    shared,
    skinTextures.dermis,
    skinTextures.grain,
    maskTexture,
    side,
    false
  );
  const clothMaterial = createStockingMaterial(shared, maskTexture, side);

  const skinMesh = new THREE.Mesh(skinGeom, skinMaterial);
  skinMesh.name = side < 0 ? 'leg_skin_left' : 'leg_skin_right';
  skinMesh.renderOrder = 1;

  const clothMesh = new THREE.Mesh(clothGeom, clothMaterial);
  clothMesh.name = side < 0 ? 'leg_stocking_left' : 'leg_stocking_right';
  clothMesh.renderOrder = 3;

  return {
    side,
    id: side < 0 ? 'left' : 'right',
    U,
    V,
    skinMesh,
    clothMesh,
    skinMaterial,
    clothMaterial,
    baseSkin,
    baseCloth,
    restCloth,
    restSkin,
    baseNormals,
    maskCanvas,
    maskCtx,
    maskTexture,
    holes: [],
  };
}

const UPPER_TORSO_U = 112;
const UPPER_TORSO_V = 112;
const UPPER_TORSO_Y_START = 3.72;

function buildUpperTorso(
  shared: SharedShaderUniforms,
  skinTextures: SkinTexturePack,
  dummyTex: THREE.Texture
): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const geom = buildIndexedGrid(
    UPPER_TORSO_U,
    UPPER_TORSO_V,
    (u, v) => {
      const y = UPPER_TORSO_Y_START + v * (UPPER_TORSO_TOP - UPPER_TORSO_Y_START);
      const a = (u - 0.5) * TAU;
      const p = upperTorsoSurfacePoint(y, Math.sin(a), Math.cos(a), 'balanced');
      return [p.x, p.y, p.z];
    },
    false,
    true
  );

  const material = createSkinMaterial(
    shared,
    skinTextures.dermis,
    skinTextures.grain,
    dummyTex,
    1,
    true
  );
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = 'upper_torso_skin';
  mesh.renderOrder = 1;
  return { mesh, material };
}

/**
 * Builds a single tapered sculpted finger (proximal + distal curl) using skinMaterial.
 */
function buildSculptedFinger(
  length: number,
  baseRadius: number,
  curlRad: number,
  skinMaterial: THREE.ShaderMaterial
): THREE.Group {
  const fingerGroup = new THREE.Group();
  const seg1Len = length * 0.54;
  const seg2Len = length * 0.48;

  const seg1Geom = new THREE.CapsuleGeometry(baseRadius * 0.88, seg1Len * 0.55, 6, 12);
  const seg1 = new THREE.Mesh(seg1Geom, skinMaterial);
  seg1.scale.set(0.92, 1.0, 0.86);
  seg1.position.set(0, -seg1Len * 0.48, 0);
  seg1.renderOrder = 1;
  fingerGroup.add(seg1);

  const distalPivot = new THREE.Group();
  distalPivot.position.set(0, -seg1Len * 0.92, 0);
  distalPivot.rotation.x = curlRad;

  const seg2Geom = new THREE.CapsuleGeometry(baseRadius * 0.68, seg2Len * 0.55, 6, 12);
  const seg2 = new THREE.Mesh(seg2Geom, skinMaterial);
  seg2.scale.set(0.88, 1.0, 0.78);
  seg2.position.set(0, -seg2Len * 0.44, 0);
  seg2.renderOrder = 1;
  distalPivot.add(seg2);

  fingerGroup.add(distalPivot);
  return fingerGroup;
}

/**
 * Sculpted anatomical hand with tapered palm, opposable thumb, and 4 gently curled fingers
 * resting gracefully just outside the pleated skirt silhouette.
 */
function buildSculptedHand(
  side: 1 | -1,
  skinMaterial: THREE.ShaderMaterial
): THREE.Group {
  const hand = new THREE.Group();
  hand.name = side < 0 ? 'hand_left' : 'hand_right';

  const wrist = evaluateArmCenter(0.86, side);
  // Seat palm smoothly inside the lower forearm wrist so there is zero doll-joint gap
  hand.position.set(wrist.x, wrist.y + 0.042, wrist.z);
  hand.rotation.set(0.06, side * -0.18, side * -0.10);

  // Sculpted tapered palm (continuous oval widening smoothly from wrist girth to knuckles)
  const palmGeom = buildIndexedGrid(
    24,
    18,
    (u, v) => {
      const a = (u - 0.5) * TAU;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const y = -v * 0.23;
      const widthEnv = lerp(wrist.rz * 0.96, 0.068, smooth(0.0, 0.72, v));
      const thickEnv = lerp(wrist.rx * 0.95, 0.030, smooth(0.0, 0.85, v));
      const tipSoft = 1 - 0.28 * smooth(0.90, 1.0, v);
      const px = thickEnv * sa * tipSoft;
      const pz = widthEnv * ca * tipSoft + 0.010 * v;
      return [px, y, pz];
    },
    false,
    true
  );
  const palmMesh = new THREE.Mesh(palmGeom, skinMaterial);
  palmMesh.renderOrder = 1;
  hand.add(palmMesh);

  // Opposable thumb on anterior (+Z) side of palm
  const thumb = buildSculptedFinger(0.145, 0.017, 0.26, skinMaterial);
  thumb.position.set(-side * 0.014, -0.095, 0.056);
  thumb.rotation.set(-0.34, side * 0.28, side * 0.24);
  hand.add(thumb);

  // 4 graduated fingers along knuckle line (index -> pinky from anterior to posterior)
  const fingerSpecs = [
    { z: 0.046, y: -0.214, len: 0.172, rad: 0.0145, curl: 0.22, splayZ: -0.04 },
    { z: 0.018, y: -0.222, len: 0.190, rad: 0.0150, curl: 0.27, splayZ: -0.01 },
    { z: -0.010, y: -0.216, len: 0.174, rad: 0.0140, curl: 0.32, splayZ: 0.03 },
    { z: -0.036, y: -0.204, len: 0.140, rad: 0.0124, curl: 0.36, splayZ: 0.06 },
  ];

  for (const spec of fingerSpecs) {
    const f = buildSculptedFinger(spec.len, spec.rad, spec.curl, skinMaterial);
    f.position.set(-side * 0.004, spec.y, spec.z);
    f.rotation.set(spec.splayZ, 0, -side * 0.16);
    hand.add(f);
  }

  return hand;
}

function buildSculptedArm(side: 1 | -1, skinMaterial: THREE.ShaderMaterial): THREE.Mesh {
  const U = 36;
  const V = 48;
  const geom = buildIndexedGrid(
    U,
    V,
    (u, v) => {
      // v = 0 at wrist (t = 0.87), v = 1 at shoulder deltoid cap (t = 0.0)
      const t = (1 - v) * 0.87;
      const c = evaluateArmCenter(t, side);
      const a = (u - 0.5) * TAU;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const topPinch = smooth(0.0, 0.06, t);
      const wristCap = 1 - 0.12 * smooth(0.84, 0.87, t);
      const pinch = Math.max(0.02, topPinch * wristCap);
      const socketTuck = (1 - smooth(0.0, 0.14, t)) * side * -0.14;
      const px = c.x + socketTuck + c.rx * sa * pinch;
      const py = c.y + (t < 0.03 ? (0.03 - t) * 0.24 : 0);
      const pz = c.z + c.rz * ca * pinch;
      return [px, py, pz];
    },
    false,
    true
  );
  const mesh = new THREE.Mesh(geom, skinMaterial);
  mesh.name = side < 0 ? 'arm_skin_left' : 'arm_skin_right';
  mesh.renderOrder = 1;

  // Attach articulated 5-finger sculpted hand cleanly at the wrist
  const handGroup = buildSculptedHand(side, skinMaterial);
  mesh.add(handGroup);
  return mesh;
}

/**
 * High-fashion editorial head & layered anisotropic silk hair:
 * - Sculpted facial planes (cheekbones, orbital recesses, refined nasal bridge, subtle lips, tapered chin, ears)
 * - Soft parted crown hair + curved face-framing locks + swept back hair + textured low atelier chignon
 */
function buildStudioHeadAndHair(
  skinMaterial: THREE.ShaderMaterial,
  shared: SharedShaderUniforms
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'studio_editorial_head';
  group.position.set(0, HEAD_BASE_Y, 0.022);
  group.rotation.x = 0.045;
  group.rotation.z = -0.022;

  const U = 56;
  const V = 48;
  const headGeom = buildIndexedGrid(
    U,
    V,
    (u, v) => {
      const phi = v * Math.PI; // 0 = chin base, PI = crown
      const theta = (u - 0.5) * TAU; // 0 = +Z front
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const front = Math.max(0, cosT);
      const back = Math.max(0, -cosT);
      const absSinT = Math.abs(sinT);

      // Refined editorial cranial/jaw proportions (slender tapered jawline, graceful oval face)
      const jawTaper = 0.64 + 0.36 * smooth(0.10, 0.62, v);
      const templeNarrow = 1.0 - 0.045 * Math.exp(-Math.pow((v - 0.64) / 0.14, 2)) * front;
      const rx = 0.268 * jawTaper * templeNarrow;
      const ry = 0.415;
      const rz = 0.312 * (0.83 + 0.17 * smooth(0.14, 0.56, v));

      let x = rx * sinP * sinT;
      const y = 0.405 - ry * cosP;
      let z = rz * sinP * cosT;

      // Sculpted cheekbones (zygomatic arches)
      const cheek =
        0.024 *
        Math.exp(-Math.pow((v - 0.47) / 0.09, 2)) *
        Math.exp(-Math.pow((absSinT - 0.56) / 0.24, 2)) *
        smooth(0.15, 0.85, front);
      x += Math.sign(sinT) * cheek * 0.55;
      z += cheek * 0.82;

      // Soft brow ridge & gentle recessed eye sockets (editorial sculpture, no uncanny eyeballs)
      const browRidge =
        0.018 *
        Math.exp(-Math.pow((v - 0.615) / 0.048, 2)) *
        Math.exp(-Math.pow(absSinT / 0.56, 2.2)) *
        Math.pow(front, 1.4);
      const eyeSocket =
        -0.022 *
        Math.exp(-Math.pow((v - 0.545) / 0.048, 2)) *
        Math.exp(-Math.pow((absSinT - 0.33) / 0.16, 2)) *
        Math.pow(front, 1.6);

      // Refined straight nasal bridge + delicate tip
      const noseBridge =
        0.048 *
        Math.exp(-Math.pow((v - 0.475) / 0.088, 2)) *
        Math.exp(-Math.pow(absSinT / 0.125, 2.0)) *
        Math.pow(front, 2.2);
      const noseTip =
        0.032 *
        Math.exp(-Math.pow((v - 0.412) / 0.034, 2)) *
        Math.exp(-Math.pow(absSinT / 0.11, 2.0)) *
        Math.pow(front, 2.5);

      // Subtle sculpted philtrum & soft upper/lower lip planes
      const upperLip =
        0.019 *
        Math.exp(-Math.pow((v - 0.312) / 0.022, 2)) *
        Math.exp(-Math.pow(absSinT / 0.22, 2.0)) *
        Math.pow(front, 2.0);
      const lipPart =
        -0.008 *
        Math.exp(-Math.pow((v - 0.292) / 0.011, 2)) *
        Math.exp(-Math.pow(absSinT / 0.21, 2.0)) *
        Math.pow(front, 2.0);
      const lowerLip =
        0.021 *
        Math.exp(-Math.pow((v - 0.272) / 0.024, 2)) *
        Math.exp(-Math.pow(absSinT / 0.20, 2.0)) *
        Math.pow(front, 2.0);
      const mentolabial =
        -0.011 *
        Math.exp(-Math.pow((v - 0.232) / 0.026, 2)) *
        Math.exp(-Math.pow(absSinT / 0.24, 2.0)) *
        Math.pow(front, 1.8);

      // Delicate sculpted chin & back occiput fullness
      const chin =
        0.034 *
        Math.exp(-Math.pow((v - 0.165) / 0.075, 2)) *
        Math.exp(-Math.pow(absSinT / 0.30, 2.0)) *
        Math.pow(front, 1.6);
      const backSkull =
        -0.044 *
        Math.exp(-Math.pow((v - 0.57) / 0.26, 2)) *
        back;

      z +=
        browRidge +
        eyeSocket +
        noseBridge +
        noseTip +
        upperLip +
        lipPart +
        lowerLip +
        mentolabial +
        chin +
        backSkull;
      return [x, y, z];
    },
    false,
    true
  );

  const craniumMesh = new THREE.Mesh(headGeom, skinMaterial);
  craniumMesh.name = 'head_cranium';
  craniumMesh.renderOrder = 1;
  group.add(craniumMesh);

  // Subtle sculpted ears tucked neatly beside cheekbones
  const earGeom = new THREE.SphereGeometry(0.056, 14, 12);
  for (const side of [-1, 1] as const) {
    const ear = new THREE.Mesh(earGeom, skinMaterial);
    ear.scale.set(0.34, 1.38, 0.72);
    ear.position.set(side * 0.248, 0.405, -0.025);
    ear.rotation.set(0.10, side * 0.24, side * -0.10);
    ear.renderOrder = 1;
    group.add(ear);
  }

  // Anisotropic espresso-chestnut silk hair shader material
  const hairMat = createHairMaterial(shared);

  // 1. Parted crown & draped occiput hair shell with soft organic volume
  const hairCrownGeom = buildIndexedGrid(
    52,
    30,
    (u, v) => {
      const theta = (u - 0.5) * TAU; // 0 = +Z front, PI = -Z back
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const front = Math.max(0, cosT);
      const back = Math.max(0, -cosT);
      // Soft off-center editorial part around sinT ~ 0.16
      const partDip = 0.032 * Math.exp(-Math.pow((sinT - 0.16) / 0.18, 2)) * front;
      // Higher graceful curved hairline over forehead, sweeping down to nape in back
      const phiStart =
        lerp(0.20 * Math.PI, 0.71 * Math.PI, Math.pow(front, 0.82)) + partDip * Math.PI * 0.25;
      const phi = lerp(phiStart, Math.PI, v);
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const vHead = phi / Math.PI;

      const jawTaper = 0.68 + 0.32 * smooth(0.10, 0.62, vHead);
      const strandWave =
        0.0065 * Math.sin(theta * 14.0 + v * 4.5) * smooth(0.05, 0.35, v) * (1 - smooth(0.84, 1.0, v));
      const crownLoft = 0.032 * smooth(0.0, 0.38, v) * (0.78 + 0.38 * (1 - front * 0.4));
      const partGroove =
        -0.014 * Math.exp(-Math.pow((sinT - 0.16) / 0.11, 2)) * smooth(0.35, 0.88, v);
      const pad = 0.016 + crownLoft + strandWave + partGroove;

      const rx = 0.268 * jawTaper + pad;
      const ry = 0.415 + pad * 0.94;
      const rz = 0.312 * (0.84 + 0.16 * smooth(0.14, 0.56, vHead)) + pad;

      const x = rx * sinP * sinT;
      const y = 0.408 - ry * cosP;
      const backLoft = -0.058 * Math.exp(-Math.pow((vHead - 0.55) / 0.28, 2)) * back;
      const z = rz * sinP * cosT + backLoft;
      return [x, y, z];
    },
    false,
    true
  );
  const hairCrown = new THREE.Mesh(hairCrownGeom, hairMat);
  hairCrown.name = 'hair_crown_shell';
  hairCrown.renderOrder = 2;
  group.add(hairCrown);

  // 2. Sculpted curved face-framing hair sweeps hugging temples & cheekbones smoothly back into chignon
  for (const side of [-1, 1] as const) {
    const lockU = 14;
    const lockV = 28;
    const lockGeom = buildIndexedGrid(
      lockU,
      lockV,
      (u, v) => {
        const across = (u - 0.5) * 2.0;
        const width = (0.072 + 0.020 * Math.sin(v * Math.PI)) * (1 - 0.58 * smooth(0.62, 1.0, v));
        const thick = 0.015 * (1 - across * across) * (1 - 0.55 * smooth(0.68, 1.0, v));
        // Hug closely along temple -> cheekbone -> tucked cleanly behind jawline/ear
        const baseX =
          side * (0.095 + 0.172 * smooth(0.0, 0.45, v) - 0.048 * smooth(0.58, 1.0, v));
        const baseY = lerp(0.755, 0.20, v) + 0.020 * Math.sin(v * Math.PI);
        const baseZ = 0.19 - 0.26 * smooth(0.06, 0.85, v) - 0.11 * smooth(0.72, 1.0, v);

        const x = baseX + side * (thick + 0.010 * across);
        const y = baseY - 0.010 * Math.abs(across);
        const z = baseZ + across * width;
        return [x, y, z];
      },
      side < 0,
      false
    );
    const lockMesh = new THREE.Mesh(lockGeom, hairMat);
    lockMesh.name = side < 0 ? 'hair_lock_left' : 'hair_lock_right';
    lockMesh.renderOrder = 2;
    group.add(lockMesh);
  }

  // 3. Textured twisted low atelier chignon bun at nape
  const chignonGeom = buildIndexedGrid(
    36,
    24,
    (u, v) => {
      const phi = v * Math.PI;
      const theta = (u - 0.5) * TAU;
      const twist = 0.011 * Math.sin(theta * 6.0 + phi * 4.0) * Math.sin(phi);
      const r = 0.158 + twist;
      const x = r * 1.08 * Math.sin(phi) * Math.sin(theta);
      const y = r * 0.92 * Math.cos(phi);
      const z = r * 0.84 * Math.sin(phi) * Math.cos(theta);
      return [x, y, z];
    },
    false,
    true
  );
  const chignon = new THREE.Mesh(chignonGeom, hairMat);
  chignon.name = 'hair_atelier_chignon';
  chignon.position.set(0, 0.285, -0.355);
  chignon.renderOrder = 2;
  group.add(chignon);

  // Subtle dark silk hair-tie band circling the chignon base
  const tieGeom = new THREE.TorusGeometry(0.118, 0.014, 10, 28);
  const tieMat = new THREE.MeshStandardMaterial({
    color: 0x161214,
    roughness: 0.34,
    metalness: 0.06,
  });
  const tie = new THREE.Mesh(tieGeom, tieMat);
  tie.position.set(0, 0.292, -0.295);
  tie.rotation.x = 0.18;
  tie.renderOrder = 2;
  group.add(tie);

  return group;
}

/**
 * Invisible widened rear gluteal hit proxy for smooth pointer-grab spreading of the natal cleft walls.
 */
function buildCleftHitProxy(): THREE.Mesh {
  const geom = buildIndexedGrid(
    24,
    18,
    (u, v) => {
      const a = Math.PI + (u - 0.5) * (Math.PI * 0.72);
      const y = 3.04 + v * 0.80;
      const p = pelvicSurfacePoint(y, Math.sin(a), Math.cos(a), DEFAULT_CLEFT_CONFIG);
      return [p.x * 1.04, p.y, p.z - 0.055];
    },
    false,
    false
  );
  const mat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'posterior_cleft_hit_proxy';
  mesh.renderOrder = 0;
  return mesh;
}

function buildMiniBow(
  bowMaterial: THREE.ShaderMaterial,
  scaleFactor = 1.0
): THREE.Group {
  const bowGroup = new THREE.Group();
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.016 * scaleFactor, 16, 12), bowMaterial);
  knot.scale.set(1.1, 0.86, 0.48);
  knot.renderOrder = 2;
  bowGroup.add(knot);

  const loopGeom = new THREE.TorusGeometry(0.031 * scaleFactor, 0.0095 * scaleFactor, 10, 24);
  for (const side of [-1, 1] as const) {
    const loop = new THREE.Mesh(loopGeom, bowMaterial);
    loop.position.set(side * 0.032 * scaleFactor, 0.004 * scaleFactor, -0.001);
    loop.rotation.z = side * -0.18;
    loop.rotation.y = side * -0.22;
    loop.scale.set(1.05, 0.72, 0.34);
    loop.renderOrder = 2;
    bowGroup.add(loop);

    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.007 * scaleFactor, -0.006 * scaleFactor, 0.001),
      new THREE.Vector3(side * 0.028 * scaleFactor, -0.044 * scaleFactor, -0.001),
      new THREE.Vector3(side * 0.042 * scaleFactor, -0.088 * scaleFactor, -0.003),
    ]);
    const tailGeom = new THREE.TubeGeometry(tailCurve, 12, 0.0072 * scaleFactor, 8, false);
    const tail = new THREE.Mesh(tailGeom, bowMaterial);
    tail.scale.set(1.0, 1.0, 0.40);
    tail.renderOrder = 2;
    bowGroup.add(tail);
  }
  return bowGroup;
}

function buildBriefsBundle(
  shared: SharedShaderUniforms,
  dummyTex: THREE.Texture
): BriefsBundle {
  const U = 96;
  const V = 28;
  let styleHasBow = true;
  let lastState: BriefsDeformState = { ...DEFAULT_BRIEFS_STATE };

  const geom = buildIndexedGrid(
    U,
    V,
    (u, v) => {
      const p = briefsDeformedSurfacePoint(u, v, DEFAULT_BRIEFS_STATE, DEFAULT_CLEFT_CONFIG);
      return [p.x, p.y, p.z];
    },
    false,
    true
  );

  const material = createBriefsMaterial(shared, dummyTex, true, false);
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = 'inner_briefs';
  mesh.renderOrder = 2;

  const bowMaterial = createBriefsMaterial(shared, dummyTex, false, false);
  bowMaterial.uniforms.uBriefsRoughness.value = 0.24;
  bowMaterial.uniforms.uBriefsSheen.value = 0.72;
  bowMaterial.uniforms.uLaceMode.value = 2.0;

  const bowGroup = buildMiniBow(bowMaterial, 1.0);
  bowGroup.name = 'briefs_center_bow';

  const positionBow = (state: BriefsDeformState, cleft: Partial<PosteriorCleftConfig>) => {
    const frontPt = briefsDeformedSurfacePoint(0.5, 0.92, state, cleft);
    bowGroup.position.set(frontPt.x, frontPt.y, frontPt.z + 0.009);
    bowGroup.visible = styleHasBow && state.dropProgress < 0.35 && state.peelProgress < 0.45;
  };
  positionBow(DEFAULT_BRIEFS_STATE, DEFAULT_CLEFT_CONFIG);

  const group = new THREE.Group();
  group.name = 'sculpted_briefs_group';
  group.add(mesh, bowGroup);

  const rebuild = (state: BriefsDeformState, cleft: Partial<PosteriorCleftConfig> = {}) => {
    lastState = { ...state };
    const pos = geom.attributes.position.array as Float32Array;
    const stride = U + 1;
    for (let j = 0; j <= V; j++) {
      const v = j / V;
      for (let i = 0; i <= U; i++) {
        const u = i / U;
        const p = briefsDeformedSurfacePoint(u, v, state, cleft);
        const k = (j * stride + i) * 3;
        pos[k] = p.x;
        pos[k + 1] = p.y;
        pos[k + 2] = p.z;
      }
    }
    geom.attributes.position.needsUpdate = true;
    geom.computeVertexNormals();
    closeNormalSeam(geom, U, V);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    positionBow(state, cleft);
  };

  const setAppearance = (
    styleCfg: BriefsStyleConfig,
    colorCfg: BriefsColorConfig,
    texture: THREE.Texture
  ) => {
    styleHasBow = styleCfg.hasBow;
    setSrgbColor(material.uniforms.uBriefsColor.value, colorCfg.hex);
    setSrgbColor(material.uniforms.uBriefsTrimColor.value, colorCfg.trimHex);
    material.uniforms.uBriefsRoughness.value = styleCfg.roughness;
    material.uniforms.uBriefsSheen.value =
      styleCfg.id === 'satin' ? 0.85 : styleCfg.id === 'lace' ? 0.34 : 0.14;
    material.uniforms.uLaceMode.value =
      styleCfg.id === 'lace' ? 1.0 : styleCfg.id === 'satin' ? 2.0 : 0.0;
    material.uniforms.uBriefsMap.value = texture;

    setSrgbColor(bowMaterial.uniforms.uBriefsColor.value, colorCfg.bowHex);
    setSrgbColor(bowMaterial.uniforms.uBriefsTrimColor.value, colorCfg.trimHex);
    bowGroup.visible = styleHasBow && lastState.dropProgress < 0.35 && lastState.peelProgress < 0.45;
  };

  const setVisible = (visible: boolean) => {
    group.visible = visible;
  };

  return {
    group,
    mesh,
    bowGroup,
    material,
    bowMaterial,
    U,
    V,
    setAppearance,
    rebuild,
    setVisible,
  };
}

function createBraStrapCurve(
  side: 1 | -1,
  bustPreset: BustPresetId,
  strapSlide: number,
  motion: UpperBodyMotion = {}
): THREE.CatmullRomCurve3 {
  const b = BUST_SHAPE_PRESETS[bustPreset];
  const s = clamp(strapSlide, 0, 1);

  const frontAngle = side * 0.48;
  const frontBounds = braEdgeBounds(Math.sin(frontAngle), Math.cos(frontAngle), bustPreset);
  const pFrontRaw = upperTorsoSurfacePoint(
    frontBounds.yHigh - 0.015,
    Math.sin(frontAngle),
    Math.cos(frontAngle),
    bustPreset,
    motion
  );
  const pFront = new THREE.Vector3(
    pFrontRaw.x * 1.01,
    pFrontRaw.y,
    pFrontRaw.z + 0.015
  );

  const backAngle = Math.PI - side * 0.56;
  const backBounds = braEdgeBounds(Math.sin(backAngle), Math.cos(backAngle), bustPreset);
  const pBackRaw = upperTorsoSurfacePoint(
    backBounds.yHigh - 0.012,
    Math.sin(backAngle),
    Math.cos(backAngle),
    bustPreset,
    motion
  );
  const pBack = new THREE.Vector3(
    pBackRaw.x * 1.02,
    pBackRaw.y,
    pBackRaw.z - 0.016
  );

  const sampleSkinStrap = (ySample: number, angle: number, pad: number): THREE.Vector3 => {
    const raw = upperTorsoSurfacePoint(ySample, Math.sin(angle), Math.cos(angle), bustPreset, motion);
    const len = Math.hypot(raw.x, raw.z) || 1;
    return new THREE.Vector3(
      raw.x + (raw.x / len) * pad,
      raw.y,
      raw.z + (raw.z / len) * pad
    );
  };
  const onShoulderFrontLow = sampleSkinStrap(5.44, side * 0.53, 0.008);
  const onShoulderFrontHigh = sampleSkinStrap(5.63, side * 0.60, 0.008);
  const onShoulderTop = new THREE.Vector3(side * 0.43, 5.76 + side * (motion.shoulderTilt ?? 0.014), 0.0);
  const onShoulderBack = sampleSkinStrap(5.54, Math.PI - side * 0.58, 0.009);

  const offShoulderFrontLow = new THREE.Vector3(
    side * (0.48 + 0.03 * (b.projection / 0.3)),
    5.30,
    0.25
  );
  const offShoulderFrontHigh = new THREE.Vector3(side * 0.55, 5.23, 0.16);
  const offShoulderOuter = new THREE.Vector3(side * 0.59, 5.17, 0.03);
  const offShoulderBack = new THREE.Vector3(side * 0.52, 5.24, -0.21);

  const p2 = onShoulderFrontLow.lerp(offShoulderFrontLow, s);
  const p3 = onShoulderFrontHigh.lerp(offShoulderFrontHigh, s);
  const p4 = onShoulderTop.lerp(offShoulderOuter, s);
  const p5 = onShoulderBack.lerp(offShoulderBack, s);

  return new THREE.CatmullRomCurve3([pFront, p2, p3, p4, p5, pBack]);
}

/**
 * Sweeps a flat 3D satin/elastic ribbon strip along a Catmull-Rom curve so bra straps
 * lie flush against skin with crisp satin width and micro-thickness instead of round tubes.
 */
function buildRibbonStrapGeometry(
  curve: THREE.CatmullRomCurve3,
  segments = 32,
  halfWidth = 0.014,
  halfThickness = 0.0028
): THREE.BufferGeometry {
  const ringPts = 8; // closed 8-vertex rounded flat ribbon profile
  const verts = (segments + 1) * (ringPts + 1);
  const positions = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const outward = new THREE.Vector3();
  const sideVec = new THREE.Vector3();
  const normalVec = new THREE.Vector3();

  for (let j = 0; j <= segments; j++) {
    const v = j / segments;
    curve.getPoint(v, pt);
    curve.getTangent(v, tan).normalize();

    // Point outward normal away from torso centerline (0, y - 0.18, 0) so flat ribbon hugs shoulder/clavicle
    outward.set(pt.x, (pt.y - 5.20) * 0.85, pt.z).normalize();
    sideVec.crossVectors(tan, outward);
    if (sideVec.lengthSq() < 1e-5) {
      sideVec.set(1, 0, 0);
    } else {
      sideVec.normalize();
    }
    normalVec.crossVectors(sideVec, tan).normalize();

    for (let i = 0; i <= ringPts; i++) {
      const u = i / ringPts;
      const a = u * TAU;
      const localW = Math.cos(a) * halfWidth;
      const localT = Math.sin(a) * halfThickness;
      const idx = j * (ringPts + 1) + i;
      positions[idx * 3] = pt.x + sideVec.x * localW + normalVec.x * localT;
      positions[idx * 3 + 1] = pt.y + sideVec.y * localW + normalVec.y * localT;
      positions[idx * 3 + 2] = pt.z + sideVec.z * localW + normalVec.z * localT;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  const stride = ringPts + 1;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < ringPts; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  closeNormalSeam(geom, ringPts, segments);
  return geom;
}

function buildBraBundle(
  shared: SharedShaderUniforms,
  dummyTex: THREE.Texture
): BraBundle {
  const U = 96;
  const V = 28;

  const sampleBra = (
    u: number,
    v: number,
    bustPreset: BustPresetId,
    motion: UpperBodyMotion
  ): [number, number, number] => {
    const a = (u - 0.5) * TAU;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    const { yLow, yHigh } = braEdgeBounds(sinA, cosA, bustPreset);
    const y = yLow + v * (yHigh - yLow);
    const p = upperTorsoSurfacePoint(y, sinA, cosA, bustPreset, motion);
    const rLen = Math.hypot(p.x, p.z) || 1;
    const rim = (1 - smooth(0.0, 0.10, v)) + smooth(0.90, 1.0, v);
    const front = Math.max(0, cosA);
    const medialCleavagePad =
      0.0075 * front * Math.exp(-Math.pow((Math.abs(sinA) - 0.20) / 0.18, 2));
    const pad =
      0.0195 + 0.0045 * front * Math.sin(v * Math.PI) + 0.0018 * rim + medialCleavagePad;
    return [p.x + (p.x / rLen) * pad, p.y, p.z + (p.z / rLen) * pad];
  };

  const cupGeom = buildIndexedGrid(
    U,
    V,
    (u, v) => sampleBra(u, v, 'balanced', {}),
    false,
    true
  );

  const material = createBriefsMaterial(shared, dummyTex, true, true);
  const cupMesh = new THREE.Mesh(cupGeom, material);
  cupMesh.name = 'lingerie_bra_cups';
  cupMesh.renderOrder = 2;

  const trimMaterial = createBriefsMaterial(shared, dummyTex, false, true);
  trimMaterial.uniforms.uBriefsRoughness.value = 0.24;
  trimMaterial.uniforms.uBriefsSheen.value = 0.78;
  trimMaterial.uniforms.uLaceMode.value = 2.0;

  const bowGroup = buildMiniBow(trimMaterial, 0.78);
  bowGroup.name = 'bra_gore_bow';

  const initCurveL = createBraStrapCurve(-1, 'balanced', 0);
  const initCurveR = createBraStrapCurve(1, 'balanced', 0);

  const leftStrap = new THREE.Mesh(buildRibbonStrapGeometry(initCurveL), trimMaterial);
  leftStrap.name = 'bra_strap_left';
  leftStrap.renderOrder = 2;

  const rightStrap = new THREE.Mesh(buildRibbonStrapGeometry(initCurveR), trimMaterial);
  rightStrap.name = 'bra_strap_right';
  rightStrap.renderOrder = 2;

  // Miniature brushed-gold strap rings & sliders on front/back of each ribbon strap
  const hardwareMat = new THREE.MeshStandardMaterial({
    color: 0xdfb98a,
    metalness: 0.86,
    roughness: 0.24,
  });
  const hardwareGeom = new THREE.TorusGeometry(0.0145, 0.0028, 8, 18);
  const hardwareNodes: Array<{ mesh: THREE.Mesh; side: -1 | 1; t: number }> = [];
  for (const side of [-1, 1] as const) {
    for (const t of [0.18, 0.78]) {
      const ring = new THREE.Mesh(hardwareGeom, hardwareMat);
      ring.scale.set(1.05, 0.52, 0.65);
      ring.renderOrder = 2;
      hardwareNodes.push({ mesh: ring, side, t });
    }
  }

  const group = new THREE.Group();
  group.name = 'sculpted_bra_group';
  group.add(cupMesh, bowGroup, leftStrap, rightStrap, ...hardwareNodes.map((h) => h.mesh));

  let lastStrapSlide = -1;
  let lastBustPreset: BustPresetId = 'balanced';

  const positionGoreBow = (bustPreset: BustPresetId, motion: UpperBodyMotion) => {
    const goreBounds = braEdgeBounds(0, 1, bustPreset);
    const goreY = 0.5 * (goreBounds.yLow + goreBounds.yHigh) + 0.015;
    const pt = upperTorsoSurfacePoint(goreY, 0, 1, bustPreset, motion);
    bowGroup.position.set(0, pt.y, pt.z + 0.026);
  };

  const _hwPt = new THREE.Vector3();
  const _hwTan = new THREE.Vector3();
  const _hwOut = new THREE.Vector3();
  const _hwSide = new THREE.Vector3();
  const _hwMat = new THREE.Matrix4();

  const positionHardware = (curveL: THREE.CatmullRomCurve3, curveR: THREE.CatmullRomCurve3) => {
    for (const node of hardwareNodes) {
      const curve = node.side < 0 ? curveL : curveR;
      curve.getPoint(node.t, _hwPt);
      curve.getTangent(node.t, _hwTan).normalize();
      _hwOut.set(_hwPt.x, (_hwPt.y - 5.20) * 0.85, _hwPt.z).normalize();
      _hwSide.crossVectors(_hwTan, _hwOut).normalize();
      _hwOut.crossVectors(_hwSide, _hwTan).normalize();
      _hwMat.makeBasis(_hwSide, _hwTan, _hwOut);
      node.mesh.position.copy(_hwPt).addScaledVector(_hwOut, 0.0025);
      node.mesh.quaternion.setFromRotationMatrix(_hwMat);
    }
  };

  positionGoreBow('balanced', {});
  positionHardware(initCurveL, initCurveR);

  const rebuild = (
    bustPreset: BustPresetId,
    strapSlide: number,
    motion: UpperBodyMotion = {}
  ) => {
    const pos = cupGeom.attributes.position.array as Float32Array;
    const stride = U + 1;
    for (let j = 0; j <= V; j++) {
      const v = j / V;
      for (let i = 0; i <= U; i++) {
        const u = i / U;
        const [x, y, z] = sampleBra(u, v, bustPreset, motion);
        const k = (j * stride + i) * 3;
        pos[k] = x;
        pos[k + 1] = y;
        pos[k + 2] = z;
      }
    }
    cupGeom.attributes.position.needsUpdate = true;
    cupGeom.computeVertexNormals();
    closeNormalSeam(cupGeom, U, V);
    positionGoreBow(bustPreset, motion);

    if (Math.abs(strapSlide - lastStrapSlide) > 0.004 || bustPreset !== lastBustPreset) {
      lastStrapSlide = strapSlide;
      lastBustPreset = bustPreset;
      const oldL = leftStrap.geometry;
      const oldR = rightStrap.geometry;
      const curveL = createBraStrapCurve(-1, bustPreset, strapSlide, motion);
      const curveR = createBraStrapCurve(1, bustPreset, strapSlide, motion);
      leftStrap.geometry = buildRibbonStrapGeometry(curveL);
      rightStrap.geometry = buildRibbonStrapGeometry(curveR);
      positionHardware(curveL, curveR);
      oldL.dispose();
      oldR.dispose();
    }
  };

  const setAppearance = (
    styleCfg: BriefsStyleConfig,
    colorCfg: BriefsColorConfig,
    texture: THREE.Texture
  ) => {
    setSrgbColor(material.uniforms.uBriefsColor.value, colorCfg.hex);
    setSrgbColor(material.uniforms.uBriefsTrimColor.value, colorCfg.trimHex);
    material.uniforms.uBriefsRoughness.value = styleCfg.roughness;
    material.uniforms.uBriefsSheen.value =
      styleCfg.id === 'satin' ? 0.85 : styleCfg.id === 'lace' ? 0.34 : 0.14;
    material.uniforms.uLaceMode.value =
      styleCfg.id === 'lace' ? 1.0 : styleCfg.id === 'satin' ? 2.0 : 0.0;
    material.uniforms.uBriefsMap.value = texture;

    setSrgbColor(trimMaterial.uniforms.uBriefsColor.value, colorCfg.bowHex);
    setSrgbColor(trimMaterial.uniforms.uBriefsTrimColor.value, colorCfg.trimHex);
    bowGroup.visible = styleCfg.hasBow;
  };

  const setVisible = (visible: boolean) => {
    group.visible = visible;
  };

  return {
    group,
    cupMesh,
    bowGroup,
    leftStrap,
    rightStrap,
    material,
    trimMaterial,
    setAppearance,
    rebuild,
    setVisible,
  };
}

function buildShirtSleeve(
  side: 1 | -1,
  sleeveMaterial: THREE.ShaderMaterial
): THREE.Mesh {
  const U = 36;
  const V = 30;
  const geom = buildIndexedGrid(
    U,
    V,
    (u, v) => {
      const t = v * 0.54;
      const c = evaluateArmCenter(t, side);
      const a = (u - 0.5) * TAU;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const capRound = Math.sin(clamp(v / 0.14, 0, 1) * Math.PI * 0.5);
      // Crisp double-turned 3/4 sleeve cuff lip & fold crease at v = 0.87..0.98
      const cuffStep = 0.015 * smooth(0.84, 0.90, v);
      const cuffRoll = 0.014 * Math.exp(-Math.pow((v - 0.93) / 0.052, 2));
      const cuffCrease = -0.0045 * Math.exp(-Math.pow((v - 0.885) / 0.016, 2));
      const ease = 0.038 + 0.014 * Math.sin(v * Math.PI) + cuffStep + cuffRoll + cuffCrease;
      const capTuck = (1 - smooth(0.0, 0.22, v)) * side * -0.18;
      const capLift = (1 - smooth(0.0, 0.16, v)) * 0.065;
      const px = c.x + capTuck + (c.rx + ease) * sa * (0.55 + 0.45 * capRound);
      const py = c.y + capLift;
      const pz = c.z + (c.rz + ease) * ca * (0.62 + 0.38 * capRound);
      return [px, py, pz];
    },
    false,
    true
  );
  const mesh = new THREE.Mesh(geom, sleeveMaterial);
  mesh.name = side < 0 ? 'shirt_sleeve_left' : 'shirt_sleeve_right';
  mesh.renderOrder = 5;

  // Miniature mother-of-pearl cuff-tab button on lateral outer rolled cuff
  const cuffCenter = evaluateArmCenter(0.54 * 0.92, side);
  const cuffBtnGeom = new THREE.CylinderGeometry(0.011, 0.012, 0.005, 14);
  cuffBtnGeom.rotateZ(Math.PI / 2);
  const cuffBtnMat = new THREE.MeshStandardMaterial({
    color: 0xf6f1e9,
    roughness: 0.18,
    metalness: 0.12,
  });
  const cuffBtn = new THREE.Mesh(cuffBtnGeom, cuffBtnMat);
  cuffBtn.position.set(
    cuffCenter.x + side * (cuffCenter.rx + 0.069),
    cuffCenter.y,
    cuffCenter.z - 0.006
  );
  cuffBtn.renderOrder = 6;
  mesh.add(cuffBtn);

  return mesh;
}

function buildShirtCollar(collarMaterial: THREE.ShaderMaterial): THREE.Mesh {
  const U = 64;
  const V = 14;
  const geom = buildIndexedGrid(
    U,
    V,
    (u, v) => {
      const a = 0.16 + u * (TAU - 0.32);
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);
      const front = Math.max(0, cosA);
      const standT = clamp(v / 0.44, 0, 1);
      const foldT = clamp((v - 0.44) / 0.56, 0, 1);
      const baseY = 5.89 - 0.12 * Math.pow(front, 6.0);
      const crestY = 6.02 - 0.04 * Math.pow(front, 2.5);
      const collarPointDrop = 0.098 * Math.pow(front, 1.5);
      const neckY =
        v <= 0.44
          ? lerp(baseY, crestY, standT)
          : crestY - foldT * (0.148 + collarPointDrop);
      const basePt = upperTorsoSurfacePoint(clamp(neckY, 5.91, 6.12), sinA, cosA, 'balanced');
      const rLen = Math.hypot(basePt.x, basePt.z) || 1;
      const standPad = 0.036 + 0.008 * standT;
      const flapOut = foldT * (0.050 + 0.028 * front);
      const pad = standPad + flapOut;
      return [
        basePt.x + (basePt.x / rLen) * pad,
        neckY,
        basePt.z + (basePt.z / rLen) * pad,
      ];
    },
    false,
    false
  );
  const mesh = new THREE.Mesh(geom, collarMaterial);
  mesh.name = 'shirt_collar';
  mesh.renderOrder = 5;
  return mesh;
}

const SHIRT_BUTTON_VS = [0.217, 0.372, 0.527, 0.682, 0.837];

function buildShirtBundle(shared: SharedShaderUniforms): ShirtBundle {
  const U = 96;
  const V = 52;
  const PLACKET_U = 4;
  const PLACKET_V = 44;
  const initWeights: ShirtWeights = { hemUp: 0, open: 0 };

  const torsoGeom = buildIndexedGrid(
    U,
    V,
    (u, v) => {
      const p = evaluateShirtTorsoPoint(u, v, 'balanced', initWeights);
      return [p.x, p.y, p.z];
    },
    false,
    false
  );

  const torsoMaterial = createShirtMaterial(shared, 0);
  const collarMaterial = createShirtMaterial(shared, 1);
  const sleeveMaterial = createShirtMaterial(shared, 2);

  const torsoMesh = new THREE.Mesh(torsoGeom, torsoMaterial);
  torsoMesh.name = 'white_shirt_torso';
  torsoMesh.renderOrder = 5;

  // Extruded double-layer front placket strips (left & right front edges) for crisp cotton thickness
  const samplePlacket = (
    u: number,
    v: number,
    side: 'right' | 'left',
    bustPreset: BustPresetId,
    weights: ShirtWeights,
    motion: UpperBodyMotion
  ): [number, number, number] => {
    const shirtU = side === 'right' ? u * 0.023 : 1.0 - (1.0 - u) * 0.023;
    const p = evaluateShirtTorsoPoint(shirtU, v, bustPreset, weights, motion);
    const bevel = Math.sin(u * Math.PI);
    // Taper placket bevel flush into waistband at v=0 when tucked so no bottom tab pokes over the skirt
    const waistTuck = smooth(0.02, 0.12, v);
    const lift = (0.0075 * bevel + 0.0018) * waistTuck;
    const rLen = Math.hypot(p.x, p.z) || 1;
    return [p.x + (p.x / rLen) * lift, p.y, p.z + (p.z / rLen) * lift];
  };

  const rightPlacketGeom = buildIndexedGrid(
    PLACKET_U,
    PLACKET_V,
    (u, v) => samplePlacket(u, v, 'right', 'balanced', initWeights, {}),
    false,
    false
  );
  const leftPlacketGeom = buildIndexedGrid(
    PLACKET_U,
    PLACKET_V,
    (u, v) => samplePlacket(u, v, 'left', 'balanced', initWeights, {}),
    false,
    false
  );
  const rightPlacketMesh = new THREE.Mesh(rightPlacketGeom, collarMaterial);
  rightPlacketMesh.name = 'shirt_placket_right';
  rightPlacketMesh.renderOrder = 5;
  const leftPlacketMesh = new THREE.Mesh(leftPlacketGeom, collarMaterial);
  leftPlacketMesh.name = 'shirt_placket_left';
  leftPlacketMesh.renderOrder = 5;

  // 5 physical 3D mother-of-pearl buttons riding along the right front placket
  const buttonGeom = new THREE.CylinderGeometry(0.0155, 0.0165, 0.0065, 16);
  buttonGeom.rotateX(Math.PI / 2); // Align disc face with +Z
  const buttonMat = new THREE.MeshStandardMaterial({
    color: 0xf6f1e9,
    roughness: 0.16,
    metalness: 0.12,
  });
  const buttonMeshes = SHIRT_BUTTON_VS.map((_, idx) => {
    const btn = new THREE.Mesh(buttonGeom, buttonMat);
    btn.name = `shirt_button_${idx}`;
    btn.renderOrder = 6;
    return btn;
  });

  const collarMesh = buildShirtCollar(collarMaterial);
  const leftSleeveMesh = buildShirtSleeve(-1, sleeveMaterial);
  const rightSleeveMesh = buildShirtSleeve(1, sleeveMaterial);

  const group = new THREE.Group();
  group.name = 'white_shirt_group';
  group.add(
    torsoMesh,
    rightPlacketMesh,
    leftPlacketMesh,
    collarMesh,
    leftSleeveMesh,
    rightSleeveMesh,
    ...buttonMeshes
  );

  const _btnNormal = new THREE.Vector3();
  const _btnQuat = new THREE.Quaternion();
  const _zAxis = new THREE.Vector3(0, 0, 1);

  const positionButtons = (
    bustPreset: BustPresetId,
    weights: ShirtWeights,
    motion: UpperBodyMotion
  ) => {
    const uBtn = 0.011;
    for (let i = 0; i < SHIRT_BUTTON_VS.length; i++) {
      const vBtn = SHIRT_BUTTON_VS[i];
      const p0 = evaluateShirtTorsoPoint(uBtn, vBtn, bustPreset, weights, motion);
      const pu = evaluateShirtTorsoPoint(uBtn + 0.012, vBtn, bustPreset, weights, motion);
      const pv = evaluateShirtTorsoPoint(uBtn, clamp(vBtn + 0.018, 0, 1), bustPreset, weights, motion);
      const tx = pu.x - p0.x;
      const ty = pu.y - p0.y;
      const tz = pu.z - p0.z;
      const bx = pv.x - p0.x;
      const by = pv.y - p0.y;
      const bz = pv.z - p0.z;
      // Compute surface outward normal (t x b), flipping if pointing inward
      _btnNormal.set(ty * bz - tz * by, tz * bx - tx * bz, tx * by - ty * bx);
      if (_btnNormal.z < 0) _btnNormal.negate();
      if (_btnNormal.lengthSq() < 1e-8) _btnNormal.set(0, 0, 1);
      else _btnNormal.normalize();

      const btn = buttonMeshes[i];
      btn.position.set(
        p0.x + _btnNormal.x * 0.0125,
        p0.y + _btnNormal.y * 0.0125,
        p0.z + _btnNormal.z * 0.0125
      );
      _btnQuat.setFromUnitVectors(_zAxis, _btnNormal);
      btn.quaternion.copy(_btnQuat);
    }
  };
  positionButtons('balanced', initWeights, {});

  const rebuild = (
    bustPreset: BustPresetId,
    weights: ShirtWeights,
    motion: UpperBodyMotion = {}
  ) => {
    const pos = torsoGeom.attributes.position.array as Float32Array;
    const stride = U + 1;
    for (let j = 0; j <= V; j++) {
      const v = j / V;
      for (let i = 0; i <= U; i++) {
        const u = i / U;
        const p = evaluateShirtTorsoPoint(u, v, bustPreset, weights, motion);
        const k = (j * stride + i) * 3;
        pos[k] = p.x;
        pos[k + 1] = p.y;
        pos[k + 2] = p.z;
      }
    }
    torsoGeom.attributes.position.needsUpdate = true;
    torsoGeom.computeVertexNormals();
    torsoGeom.computeBoundingBox();
    torsoGeom.computeBoundingSphere();

    // Update extruded double-layer front plackets
    const pStride = PLACKET_U + 1;
    const rPos = rightPlacketGeom.attributes.position.array as Float32Array;
    const lPos = leftPlacketGeom.attributes.position.array as Float32Array;
    for (let j = 0; j <= PLACKET_V; j++) {
      const v = j / PLACKET_V;
      for (let i = 0; i <= PLACKET_U; i++) {
        const u = i / PLACKET_U;
        const k = (j * pStride + i) * 3;
        const rp = samplePlacket(u, v, 'right', bustPreset, weights, motion);
        rPos[k] = rp[0];
        rPos[k + 1] = rp[1];
        rPos[k + 2] = rp[2];
        const lp = samplePlacket(u, v, 'left', bustPreset, weights, motion);
        lPos[k] = lp[0];
        lPos[k + 1] = lp[1];
        lPos[k + 2] = lp[2];
      }
    }
    rightPlacketGeom.attributes.position.needsUpdate = true;
    rightPlacketGeom.computeVertexNormals();
    leftPlacketGeom.attributes.position.needsUpdate = true;
    leftPlacketGeom.computeVertexNormals();

    positionButtons(bustPreset, weights, motion);
  };

  const setVisible = (visible: boolean) => {
    group.visible = visible;
  };

  return {
    group,
    torsoMesh,
    collarMesh,
    leftSleeveMesh,
    rightSleeveMesh,
    torsoMaterial,
    collarMaterial,
    sleeveMaterial,
    rebuild,
    setVisible,
  };
}

function buildPleatedSkirt(shared: SharedShaderUniforms): SkirtMeshBundle {
  const U = SKIRT_COLS;
  const V = SKIRT_ROWS;
  const topY = SKIRT_SEAM_Y;
  const hemY = 2.66;

  const vertCount = (U + 1) * (V + 1);
  const pleatDepthArr = new Float32Array(vertCount);

  const geom = buildIndexedGrid(
    U,
    V,
    (u, v, i, j) => {
      const y = hemY + v * (topY - hemY);
      const a = (u - 0.5) * TAU;
      const s = Math.sin(a);
      const c = Math.cos(a);

      const sec = torsoSection(clamp(y, 2.86, 4.15));
      const flare = (1 - v) * 0.24 + (1 - v) * (1 - v) * 0.14;
      const rx = sec.width + 0.052 + flare;
      const frontR = sec.front + 0.068 + flare * 0.94;
      const backR = Math.abs(sec.back) + 0.072 + flare * 1.05;
      const rz = c >= 0 ? frontR : backR;
      const centerZ = DRESS_CENTER_Z + (c >= 0 ? 0.025 : -0.02);

      const phase = (u * SKIRT_PLEATS) % 1;
      const pDepth = foldDepth(phase);
      const pAmt = pleatAmount(v);
      const waistFade = 1 - smooth(0.84, 1.0, v);
      const outwardWave = (foldOffset(phase) + 0.109) * 0.85 * waistFade;
      const radialPleat = outwardWave * (0.28 + 0.72 * pAmt);

      const idx = j * (U + 1) + i;
      pleatDepthArr[idx] = 1.0 - (1.0 - pDepth) * (0.35 + 0.65 * pAmt);

      const px = (rx + radialPleat) * s;
      const pz = centerZ + (rz + radialPleat) * c;
      const seatLift = (1 - v) * (c < 0 ? -0.032 * Math.abs(c) : 0.015 * c);
      return [px, y + seatLift, pz];
    },
    false,
    true
  );

  geom.setAttribute('pleatDepth', new THREE.BufferAttribute(pleatDepthArr, 1));
  const mat = createSkirtMaterial(shared);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'pleated_skirt';
  mesh.renderOrder = 4;

  const wbU = 96;
  const wbV = 10;
  const wbPleat = new Float32Array((wbU + 1) * (wbV + 1)).fill(0.95);
  const wbGeom = buildIndexedGrid(
    wbU,
    wbV,
    (u, v) => {
      const y = SKIRT_SEAM_Y - 0.02 + v * (SKIRT_FRONT_WAIST - SKIRT_SEAM_Y + 0.055);
      const a = (u - 0.5) * TAU;
      const p = pelvicSurfacePoint(y, Math.sin(a), Math.cos(a));
      const pad = 0.038 + (1 - v) * 0.028;
      const rLen = Math.hypot(p.x, p.z) || 1;
      return [p.x + (p.x / rLen) * pad, p.y, p.z + (p.z / rLen) * pad];
    },
    false,
    true
  );
  wbGeom.setAttribute('pleatDepth', new THREE.BufferAttribute(wbPleat, 1));
  const waistbandMesh = new THREE.Mesh(wbGeom, mat);
  waistbandMesh.name = 'skirt_waistband';
  waistbandMesh.renderOrder = 4;

  const basePos = new Float32Array(geom.attributes.position.array as Float32Array);
  const restPos = new Float32Array(basePos);
  const velocities = new Float32Array(basePos.length);

  return {
    mesh,
    waistbandMesh,
    material: mat,
    U,
    V,
    basePos,
    restPos,
    velocities,
    topY,
    hemY,
  };
}

interface FootBundle {
  side: 1 | -1;
  group: THREE.Group;
  shoeGroup: THREE.Group;
  toesGroup: THREE.Group;
  skinFootMesh: THREE.Mesh;
  footStockingMesh: THREE.Mesh;
  toeNodes: THREE.Group[];
  updatePitch: (heelPitch: number, showHeels: boolean) => void;
}

const FOOT_U = 36;
const FOOT_V = 28;

/**
 * Builds a single sculpted anatomical toe phalanx (flattened plantar pad, gentle proximal crease,
 * rounded distal pad) + smooth warm rose-ivory toenail plate on the dorsal tip.
 */
function buildSculptedToeMesh(
  skinMat: THREE.ShaderMaterial,
  nailMat: THREE.MeshStandardMaterial,
  nailWidth: number,
  nailLength: number
): THREE.Group {
  const toeGroup = new THREE.Group();
  const U = 18;
  const V = 14;
  // Unit toe along +Z (0..1) scaled by (rx, ry, length) at placement time
  const geom = buildIndexedGrid(
    U,
    V,
    (u, v) => {
      const a = u * TAU;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const top = Math.max(0, ca);
      const bot = Math.max(0, -ca);
      // Slight gentle bulb at distal pad (v ~ 0.78), rounded closed tip at v = 1
      const tipCap = Math.sqrt(Math.max(0.002, 1 - Math.pow(smooth(0.72, 1.0, v), 2.1)));
      const bulb = 1.0 + 0.08 * Math.exp(-Math.pow((v - 0.76) / 0.16, 2));
      const rootMerge = 1.04 - 0.06 * smooth(0.0, 0.25, v);
      const rx = tipCap * bulb * rootMerge;
      const ry = tipCap * (0.94 + 0.08 * bulb);
      const x = rx * sa;
      const y = ry * (Math.pow(top, 0.92) - Math.pow(bot, 0.74) * 0.88);
      const z = v;
      return [x, y, z];
    },
    true,
    true
  );
  const toeMesh = new THREE.Mesh(geom, skinMat);
  toeMesh.renderOrder = 1;
  toeGroup.add(toeMesh);

  // Delicate rounded oval rose-nude toenail plate seated flush on distal dorsal pad
  const nailGeom = buildIndexedGrid(
    12,
    8,
    (u, v) => {
      const sx = (u - 0.5) * 2.0;
      const archY = Math.sqrt(Math.max(0.0, 1 - sx * sx * 0.80)) * 0.22;
      const ovalEdge = Math.pow(Math.max(0.01, Math.sin(v * Math.PI)), 0.42);
      const nx = sx * 0.48 * ovalEdge;
      const nz = v;
      const ny = archY * 0.11;
      return [nx, ny, nz];
    },
    true,
    false
  );
  const nail = new THREE.Mesh(nailGeom, nailMat);
  nail.scale.set(nailWidth * 0.78, 1.0, nailLength * 0.80);
  nail.position.set(0, 0.945, 0.60);
  nail.rotation.x = 0.06;
  nail.renderOrder = 1;
  toeGroup.add(nail);

  return toeGroup;
}

/**
 * Refined open-vamp architectural pointed stiletto pump:
 * - Genuine hollow d'Orsay cutaway mid-foot vamp exposing the sculpted medial arch & dorsal instep
 * - Smooth, unbroken closed almond-pointed toe box & contoured heel counter enclosing the forefoot with zero clipping
 * - Warm champagne insole footbed, crimson-lacquer outsole strictly underneath, tapered stiletto heel,
 *   and delicate ankle strap with brushed-gold lateral buckle.
 */
function buildPointedStilettoPump(
  side: 1 | -1,
  rx: number,
  shoeMat: THREE.MeshStandardMaterial,
  insoleMat: THREE.MeshStandardMaterial,
  soleMat: THREE.MeshStandardMaterial,
  buckleMat: THREE.MeshStandardMaterial
): THREE.Group {
  const shoeGroup = new THREE.Group();
  shoeGroup.name = side < 0 ? 'stiletto_pump_left' : 'stiletto_pump_right';

  // 1. Open-vamp sculpted pump shell (u=0 medial rim -> u=0.5 under-sole -> u=1 lateral rim)
  const shellU = 32;
  const shellV = 34;
  const shellGeom = buildIndexedGrid(
    shellU,
    shellV,
    (u, v) => {
      // v = 0 at sculpted heel counter rear (-0.118), v = 1 at sleek pointed stiletto toe tip (+0.355)
      const z = lerp(-0.118, 0.355, v);
      // Angular coverage around bottom sole:
      // - heel counter wraps smoothly up behind the heel (v < 0.24)
      // - low d'Orsay cutaway exposes the sculpted arch/instep across v = 0.24..0.50
      // - closed almond-pointed toe box seals seamlessly (1.0 * PI) across v = 0.56..1.0
      const heelWrap = 1 - smooth(0.14, 0.30, v);
      const toeWrap = smooth(0.48, 0.64, v);
      const maxArc = lerp(0.40 * Math.PI, 1.0 * Math.PI, Math.max(heelWrap * 0.78, toeWrap));
      const phi = Math.PI + (u - 0.5) * 2.0 * maxArc;
      const sinP = Math.sin(phi); // -1 medial, +1 lateral (for side=+1)
      const cosP = Math.cos(phi); // -1 bottom, +1 top

      // Width wraps cleanly around the trim heel (0.072) and pitched forefoot (0.074), tapering to sleek stiletto tip
      const heelW = 0.088 * Math.exp(-Math.pow((v - 0.14) / 0.24, 2));
      const ballW = 0.094 * Math.exp(-Math.pow((v - 0.54) / 0.30, 2));
      const baseW = Math.max(heelW, ballW * 0.96);
      const heelCap = Math.pow(smooth(0.0, 0.055, v), 0.45);
      const pointTaper = 1 - 0.94 * Math.pow(smooth(0.60, 1.0, v), 1.35);
      const width = Math.max(0.006, baseW * heelCap * pointTaper);

      // Arched sole underside descending from heel cup (-0.104) to floor ball (-0.244) & subtle toe spring (-0.232)
      const soleY =
        -0.104 -
        0.140 * smooth(0.12, 0.60, v) +
        0.014 * smooth(0.76, 1.0, v);

      // Smooth continuous shell full-height: tall contoured heel counter + sleek d'Orsay rim + unbroken pointed toe dome
      const counterH = lerp(0.056, 0.142, 1 - smooth(0.14, 0.32, v));
      const vampDome =
        0.088 * smooth(0.40, 0.60, v) * (1 - 0.80 * Math.pow(smooth(0.64, 1.0, v), 1.15));
      const fullH = Math.max(0.015, Math.max(counterH, vampDome));
      const halfH = fullH * 0.5;

      // Smooth rounded top dome profile so u=0 and u=1 meet horizontally at top center with zero vertical pinch!
      const topDome = 0.5 + 0.5 * cosP;
      const smoothHeight = fullH * (1 - Math.pow(1 - topDome, 1.18) * 0.5 - (1 - topDome) * 0.5);
      const x = side * width * sinP;
      const y = soleY + lerp(halfH + halfH * cosP, smoothHeight, toeWrap);
      return [x, y, z];
    },
    side < 0,
    false
  );
  // Weld normals along the top-center seam (u=0 and u=1) on the closed toe-box rows so specular highlights are seamless!
  {
    const normAttr = shellGeom.attributes.normal as THREE.BufferAttribute;
    const stride = shellU + 1;
    for (let j = 0; j <= shellV; j++) {
      const v = j / shellV;
      if (v >= 0.60) {
        const a = j * stride;
        const b = a + shellU;
        const nx = normAttr.getX(a) + normAttr.getX(b);
        const ny = normAttr.getY(a) + normAttr.getY(b);
        const nz = normAttr.getZ(a) + normAttr.getZ(b);
        const len = Math.hypot(nx, ny, nz) || 1;
        normAttr.setXYZ(a, nx / len, ny / len, nz / len);
        normAttr.setXYZ(b, nx / len, ny / len, nz / len);
      }
    }
    normAttr.needsUpdate = true;
  }
  const shellMesh = new THREE.Mesh(shellGeom, shoeMat);
  shellMesh.renderOrder = 2;
  shoeGroup.add(shellMesh);

  // 2. Warm champagne leather insole footbed nestled cleanly inside the open vamp
  const insoleGeom = buildIndexedGrid(
    12,
    22,
    (u, v) => {
      const s = (u - 0.5) * 2.0;
      const z = lerp(-0.104, 0.215, v);
      const w =
        (0.056 * (1 - smooth(0.25, 0.55, v)) + 0.064 * smooth(0.35, 0.72, v)) *
        (1 - 0.65 * smooth(0.78, 1.0, v));
      const soleY = -0.098 - 0.136 * smooth(0.12, 0.64, v) + 0.005 * smooth(0.80, 1.0, v);
      const cup = 0.003 * s * s;
      return [side * s * w, soleY + cup, z];
    },
    side < 0,
    false
  );
  const insoleMesh = new THREE.Mesh(insoleGeom, insoleMat);
  insoleMesh.renderOrder = 2;
  shoeGroup.add(insoleMesh);

  // 3. Crimson-lacquer outsole strictly underneath the arched sole (terminates well behind toe tip)
  const soleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.114, -0.098),
    new THREE.Vector3(0, -0.184, 0.014),
    new THREE.Vector3(0, HEEL_OUTSOLE_LOCAL_Y + 0.005, 0.138),
    new THREE.Vector3(0, HEEL_OUTSOLE_LOCAL_Y + 0.009, 0.262),
  ]);
  const soleGeom = new THREE.TubeGeometry(soleCurve, 22, 0.0044, 8, false);
  const soleMesh = new THREE.Mesh(soleGeom, soleMat);
  soleMesh.scale.set(2.1, 1.0, 1.0);
  soleMesh.renderOrder = 2;
  shoeGroup.add(soleMesh);

  // 4. Slender tapered stiletto heel + crisp floor top-lift landing exactly at HEEL_OUTSOLE_LOCAL_Y (-0.248)
  const stilettoLen = 0.156;
  const stiletto = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.0078, stilettoLen, 16),
    shoeMat
  );
  stiletto.position.set(0, HEEL_OUTSOLE_LOCAL_Y + stilettoLen * 0.5, -0.098);
  stiletto.rotation.x = 0.045;
  stiletto.renderOrder = 2;
  shoeGroup.add(stiletto);

  const heelTip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0082, 0.0080, 0.006, 12),
    new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.65, metalness: 0.05 })
  );
  heelTip.position.set(0, HEEL_OUTSOLE_LOCAL_Y + 0.003, -0.101);
  heelTip.renderOrder = 2;
  shoeGroup.add(heelTip);

  // 5. Delicate ankle strap hugging the refined slender ankle + tiny brushed-gold lateral buckle
  const strapRadius = rx * 0.96;
  const strap = new THREE.Mesh(
    new THREE.TorusGeometry(strapRadius, 0.0088, 10, 28),
    shoeMat
  );
  strap.rotation.x = Math.PI / 2 + 0.06;
  strap.position.set(0, 0.058, -0.004);
  strap.renderOrder = 2;
  shoeGroup.add(strap);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.018, 0.020), buckleMat);
  buckle.position.set(side * (strapRadius + 0.004), 0.058, -0.002);
  buckle.renderOrder = 2;
  shoeGroup.add(buckle);

  return shoeGroup;
}

function buildFootAndShoeBundle(
  side: 1 | -1,
  leg: LegMeshBundle,
  shared: SharedShaderUniforms,
  skinTextures: SkinTexturePack,
  shoeMat: THREE.MeshStandardMaterial,
  insoleMat: THREE.MeshStandardMaterial,
  soleMat: THREE.MeshStandardMaterial,
  buckleMat: THREE.MeshStandardMaterial,
  nailMat: THREE.MeshStandardMaterial
): FootBundle {
  const group = new THREE.Group();
  group.name = side < 0 ? 'foot_bundle_left' : 'foot_bundle_right';

  const footSkinMaterial = createSkinMaterial(
    shared,
    skinTextures.dermis,
    skinTextures.grain,
    leg.maskTexture,
    side,
    false,
    true
  );

  // 1. Sculpted anatomical foot skin mesh (malleoli -> heel pad -> arch/instep -> forefoot metatarsal ball)
  const sampleFootSkin = (u: number, v: number, pitch: number): [number, number, number] => {
    const p = evaluateFootSurfacePoint(u, v, side, pitch);
    // Softly cap anterior metatarsal face (v = 0.94..1.0) so toe roots emerge smoothly with zero hollow gap
    const capT = smooth(0.92, 1.0, v);
    if (capT > 1e-4) {
      const centerY = lerp(-0.098, -0.205, pitch);
      const shrink = 1 - 0.58 * capT;
      return [p.x * (1 - 0.14 * capT), lerp(p.y, centerY, 0.55 * capT), p.z + 0.006 * capT * shrink];
    }
    return [p.x, p.y, p.z];
  };

  const skinFootGeom = buildIndexedGrid(
    FOOT_U,
    FOOT_V,
    (u, v) => sampleFootSkin(u, v, 1.0),
    side > 0,
    true
  );
  const skinFootMesh = new THREE.Mesh(skinFootGeom, footSkinMaterial);
  skinFootMesh.name = side < 0 ? 'foot_skin_left' : 'foot_skin_right';
  skinFootMesh.renderOrder = 1;
  group.add(skinFootMesh);

  // 2. 5 individually sculpted toes with smooth rose-ivory nail plates
  const toesGroup = new THREE.Group();
  toesGroup.name = side < 0 ? 'toes_group_left' : 'toes_group_right';
  const toeNodes: THREE.Group[] = [];
  for (const spec of ANATOMICAL_TOE_SPECS) {
    const toe = buildSculptedToeMesh(
      footSkinMaterial,
      nailMat,
      spec.nailWidth / spec.rx,
      spec.nailLength / spec.length
    );
    toe.name = `toe_${side < 0 ? 'L' : 'R'}_${spec.id}`;
    toesGroup.add(toe);
    toeNodes.push(toe);
  }
  group.add(toesGroup);

  // 3. Continuous sheer foot stocking shell sharing leg.clothMaterial & lower ankle/foot mask band!
  const sampleFootSock = (u: number, v: number, pitch: number): [number, number, number] => {
    // v in [0..0.76] covers main foot surface; v in [0.76..1.0] forms smooth anatomical toe-tip envelope
    const footV = Math.min(1.0, v / 0.78);
    const p = evaluateFootSurfacePoint(u, footV, side, pitch);
    const a = u * TAU;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    if (v <= 0.78) {
      const pad = 0.0044;
      return [p.x + side * sinA * pad, p.y + cosA * pad, p.z + (v < 0.05 ? -pad : 0)];
    }
    const toeT = (v - 0.78) / 0.22;
    const toeReach = lerp(0.104, 0.068, pitch);
    const tipRound = Math.sqrt(Math.max(0.015, 1 - Math.pow(toeT, 2.05)));
    // Natural diagonal hallux-to-fifth-toe taper across the sheer toe tip
    const medialBias = clamp(-sinA, 0, 1);
    const toeCurveZ = toeT * toeReach * (0.72 + 0.34 * medialBias);
    const centerY = lerp(-0.101, -0.208, pitch);
    const sockX = p.x * (0.28 + 0.72 * tipRound) + side * sinA * 0.0042 * tipRound;
    const sockY = lerp(centerY, p.y + cosA * 0.0042, 0.25 + 0.75 * tipRound);
    return [sockX, sockY, p.z + toeCurveZ];
  };

  const sockGeom = buildIndexedGrid(
    FOOT_U,
    FOOT_V,
    (u, v) => sampleFootSock(u, v, 1.0),
    side > 0,
    true
  );
  // Remap UVs to lower leg/ankle band (v = 0.014..0.105) so foot stocking shares style, denier & strips cleanly!
  const sockUv = sockGeom.attributes.uv as THREE.BufferAttribute;
  const sockVertCount = (FOOT_U + 1) * (FOOT_V + 1);
  const sockStretch = new Float32Array(sockVertCount);
  const sockWale = new Float32Array(sockVertCount * 3);
  for (let j = 0; j <= FOOT_V; j++) {
    const v = j / FOOT_V;
    const maskV = lerp(0.102, 0.016, v);
    for (let i = 0; i <= FOOT_U; i++) {
      const idx = j * (FOOT_U + 1) + i;
      const u = i / FOOT_U;
      sockUv.setXY(idx, u, maskV);
      sockWale[idx * 3] = 0;
      sockWale[idx * 3 + 1] = -0.25;
      sockWale[idx * 3 + 2] = 0.968;
    }
  }
  sockUv.needsUpdate = true;
  sockGeom.setAttribute('stretch', new THREE.BufferAttribute(sockStretch, 1));
  sockGeom.setAttribute('restWale', new THREE.BufferAttribute(sockWale, 3));

  const footStockingMesh = new THREE.Mesh(sockGeom, leg.clothMaterial);
  footStockingMesh.name = side < 0 ? 'foot_stocking_left' : 'foot_stocking_right';
  footStockingMesh.renderOrder = 3;
  group.add(footStockingMesh);

  // 4. Open-vamp stiletto pump
  const rx = sampleLegProfile(0.02, 1);
  const shoeGroup = buildPointedStilettoPump(side, rx, shoeMat, insoleMat, soleMat, buckleMat);
  group.add(shoeGroup);

  const updatePitch = (heelPitch: number, showHeels: boolean) => {
    const p = clamp(heelPitch, 0, 1);
    const sPos = skinFootGeom.attributes.position.array as Float32Array;
    const cPos = sockGeom.attributes.position.array as Float32Array;
    const stride = FOOT_U + 1;
    for (let j = 0; j <= FOOT_V; j++) {
      const v = j / FOOT_V;
      for (let i = 0; i <= FOOT_U; i++) {
        const u = i / FOOT_U;
        const k = (j * stride + i) * 3;
        const [sx, sy, sz] = sampleFootSkin(u, v, p);
        sPos[k] = sx;
        sPos[k + 1] = sy;
        sPos[k + 2] = sz;
        const [cx, cy, cz] = sampleFootSock(u, v, p);
        cPos[k] = cx;
        cPos[k + 1] = cy;
        cPos[k + 2] = cz;
      }
    }
    skinFootGeom.attributes.position.needsUpdate = true;
    skinFootGeom.computeVertexNormals();
    closeNormalSeam(skinFootGeom, FOOT_U, FOOT_V);

    sockGeom.attributes.position.needsUpdate = true;
    sockGeom.computeVertexNormals();
    closeNormalSeam(sockGeom, FOOT_U, FOOT_V);

    for (let tIdx = 0; tIdx < ANATOMICAL_TOE_SPECS.length; tIdx++) {
      const spec = ANATOMICAL_TOE_SPECS[tIdx];
      const placement = evaluateToePlacement(spec, side, p);
      const node = toeNodes[tIdx];
      node.position.set(placement.x, placement.y, placement.z);
      node.rotation.set(placement.pitchX, placement.yawY, 0);
      node.scale.set(placement.rx, placement.ry, placement.length);
    }

    shoeGroup.visible = showHeels;
    // Hide enclosed toe tips inside closed pointed stiletto toe-box to prevent any clipping;
    // reveal all 5 sculpted toes & toenails cleanly whenever barefoot!
    toesGroup.visible = !showHeels || p < 0.45;
  };

  updatePitch(1.0, true);

  return {
    side,
    group,
    shoeGroup,
    toesGroup,
    skinFootMesh,
    footStockingMesh,
    toeNodes,
    updatePitch,
  };
}

function buildStudioFloorShadow(): THREE.Mesh {
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(128, 128, 10, 128, 128, 120);
  grad.addColorStop(0, 'rgba(18, 14, 16, 0.44)');
  grad.addColorStop(0.55, 'rgba(18, 14, 16, 0.16)');
  grad.addColorStop(1, 'rgba(18, 14, 16, 0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 256, 256);

  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const shadowPlane = new THREE.Mesh(
    new THREE.CircleGeometry(1.48, 48),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    })
  );
  shadowPlane.name = 'studio_floor_shadow';
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, STUDIO_FLOOR_Y, 0.04);
  return shadowPlane;
}

export function createAnatomicalFigure(
  shared: SharedShaderUniforms,
  skinTextures: SkinTexturePack
): AnatomicalFigure {
  const root = new THREE.Group();
  root.name = 'editorial_figure_root';

  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'editorial_body_group';
  bodyGroup.position.y = computeFootGroundOffsetY(1.0);
  root.add(bodyGroup);

  const shadowPlane = buildStudioFloorShadow();
  root.add(shadowPlane);

  const edgeBins = 192;
  const edgePixels = new Uint8Array(edgeBins * 4);
  for (let i = 0; i < edgeBins; i++) {
    edgePixels[i * 4] = 135;
    edgePixels[i * 4 + 1] = 140;
    edgePixels[i * 4 + 2] = 0;
    edgePixels[i * 4 + 3] = 255;
  }
  const edgeTexture = new THREE.DataTexture(edgePixels, edgeBins, 1, THREE.RGBAFormat);
  edgeTexture.wrapS = THREE.RepeatWrapping;
  edgeTexture.minFilter = THREE.LinearFilter;
  edgeTexture.magFilter = THREE.LinearFilter;
  edgeTexture.needsUpdate = true;
  shared.uEdgeTexture.value = edgeTexture;

  const leftLeg = buildLegBundle(-1, shared, skinTextures);
  const rightLeg = buildLegBundle(1, shared, skinTextures);
  const upperTorso = buildUpperTorso(shared, skinTextures, leftLeg.maskTexture);
  const leftArm = buildSculptedArm(-1, upperTorso.material);
  const rightArm = buildSculptedArm(1, upperTorso.material);
  const headGroup = buildStudioHeadAndHair(upperTorso.material, shared);
  const cleftProxyMesh = buildCleftHitProxy();
  const briefs = buildBriefsBundle(shared, leftLeg.maskTexture);
  const bra = buildBraBundle(shared, leftLeg.maskTexture);
  const shirt = buildShirtBundle(shared);
  const skirt = buildPleatedSkirt(shared);

  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0x0b090d,
    roughness: 0.22,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const insoleMat = new THREE.MeshStandardMaterial({
    color: 0xd9bfa9,
    roughness: 0.62,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x7c121c,
    roughness: 0.20,
    metalness: 0.08,
  });
  const buckleMat = new THREE.MeshStandardMaterial({
    color: 0xdfb98a,
    roughness: 0.24,
    metalness: 0.88,
  });
  const nailMat = new THREE.MeshStandardMaterial({
    color: 0xc99384,
    roughness: 0.34,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const leftFoot = buildFootAndShoeBundle(
    -1,
    leftLeg,
    shared,
    skinTextures,
    shoeMat,
    insoleMat,
    soleMat,
    buckleMat,
    nailMat
  );
  const rightFoot = buildFootAndShoeBundle(
    1,
    rightLeg,
    shared,
    skinTextures,
    shoeMat,
    insoleMat,
    soleMat,
    buckleMat,
    nailMat
  );

  const leftAnkle = legCenter(0.02, -1);
  const rightAnkle = legCenter(0.02, 1);
  leftFoot.group.position.set(leftAnkle.x, 0.0, leftAnkle.z);
  rightFoot.group.position.set(rightAnkle.x, 0.0, rightAnkle.z);
  const heelBasePos: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(leftAnkle.x, 0.0, leftAnkle.z),
    new THREE.Vector3(rightAnkle.x, 0.0, rightAnkle.z),
  ];

  bodyGroup.add(
    leftLeg.skinMesh,
    rightLeg.skinMesh,
    upperTorso.mesh,
    leftArm,
    rightArm,
    headGroup,
    cleftProxyMesh,
    briefs.group,
    bra.group,
    leftLeg.clothMesh,
    rightLeg.clothMesh,
    skirt.mesh,
    skirt.waistbandMesh,
    shirt.group,
    leftFoot.group,
    rightFoot.group
  );

  function setFootwearPitch(heelPitch: number, showHeels: boolean): void {
    const p = clamp(heelPitch, 0, 1);
    bodyGroup.position.y = computeFootGroundOffsetY(p);
    leftFoot.updatePitch(p, showHeels);
    rightFoot.updatePitch(p, showHeels);
  }

  function rebuildUpperTorso(bustPreset: BustPresetId, motion: UpperBodyMotion = {}): void {
    const geom = upperTorso.mesh.geometry;
    const pos = geom.attributes.position.array as Float32Array;
    const stride = UPPER_TORSO_U + 1;
    for (let j = 0; j <= UPPER_TORSO_V; j++) {
      const v = j / UPPER_TORSO_V;
      const y = UPPER_TORSO_Y_START + v * (UPPER_TORSO_TOP - UPPER_TORSO_Y_START);
      for (let i = 0; i <= UPPER_TORSO_U; i++) {
        const u = i / UPPER_TORSO_U;
        const a = (u - 0.5) * TAU;
        const p = upperTorsoSurfacePoint(y, Math.sin(a), Math.cos(a), bustPreset, motion);
        const k = (j * stride + i) * 3;
        pos[k] = p.x;
        pos[k + 1] = p.y;
        pos[k + 2] = p.z;
      }
    }
    geom.attributes.position.needsUpdate = true;
    geom.computeVertexNormals();
    closeNormalSeam(geom, UPPER_TORSO_U, UPPER_TORSO_V);
  }

  function rebuildPosteriorCleft(
    cleftFlesh: Partial<PosteriorCleftConfig>,
    cleftCloth: Partial<PosteriorCleftConfig>,
    briefsState: BriefsDeformState
  ): void {
    for (const leg of [leftLeg, rightLeg]) {
      const startRow = Math.max(0, Math.floor((2.84 / TORSO_HEIGHT) * leg.V));
      const stride = leg.U + 1;
      for (let j = startRow; j <= leg.V; j++) {
        const v = j / leg.V;
        for (let i = 0; i <= leg.U; i++) {
          const u = i / leg.U;
          const p = evaluateLegPoint(u, v, leg.side, cleftFlesh);
          const k = (j * stride + i) * 3;
          leg.baseSkin[k] = p.x;
          leg.baseSkin[k + 1] = p.y;
          leg.baseSkin[k + 2] = p.z;
        }
      }
      const sPos = leg.skinMesh.geometry.attributes.position.array as Float32Array;
      sPos.set(leg.baseSkin);
      leg.skinMesh.geometry.attributes.position.needsUpdate = true;
      leg.skinMesh.geometry.computeVertexNormals();
      closeNormalSeam(leg.skinMesh.geometry, leg.U, leg.V);
      leg.baseNormals.set(leg.skinMesh.geometry.attributes.normal.array as Float32Array);

      const vertCount = (leg.U + 1) * (leg.V + 1);
      computeStockingFromSkin(
        leg.baseSkin,
        leg.baseNormals,
        leg.baseCloth,
        vertCount,
        briefsState,
        briefs.group.visible
      );
    }

    if (briefs.group.visible) {
      briefs.rebuild(briefsState, cleftCloth);
    }
  }

  const binY = new Float32Array(edgeBins);
  const binR = new Float32Array(edgeBins);
  const binCount = new Float32Array(edgeBins);

  function updateHemShadowTexture(skirtHidden = false): void {
    if (skirtHidden || !skirt.mesh.visible) {
      for (let b = 0; b < edgeBins; b++) {
        edgePixels[b * 4] = 255;
        edgePixels[b * 4 + 1] = 0;
        edgePixels[b * 4 + 2] = 255;
        edgePixels[b * 4 + 3] = 255;
      }
      edgeTexture.needsUpdate = true;
      return;
    }

    binY.fill(0);
    binR.fill(0);
    binCount.fill(0);

    const pos = skirt.mesh.geometry.attributes.position.array as Float32Array;
    for (let i = 0; i <= skirt.U; i++) {
      const k = i * 3;
      const px = pos[k];
      const py = pos[k + 1];
      const pz = pos[k + 2] + 0.048;
      const ang = Math.atan2(px, pz);
      const u = ((ang / TAU + 0.5) % 1 + 1) % 1;
      const bin = Math.min(edgeBins - 1, Math.floor(u * edgeBins));
      binY[bin] += py;
      binR[bin] += Math.hypot(px, pz);
      binCount[bin] += 1;
    }

    for (let b = 0; b < edgeBins; b++) {
      let yAvg = skirt.hemY;
      let rAvg = 0.96;
      if (binCount[b] > 0) {
        yAvg = binY[b] / binCount[b];
        rAvg = binR[b] / binCount[b];
      } else {
        const prev = (b - 1 + edgeBins) % edgeBins;
        const next = (b + 1) % edgeBins;
        const cSum = binCount[prev] + binCount[next];
        if (cSum > 0) {
          yAvg = (binY[prev] + binY[next]) / cSum;
          rAvg = (binR[prev] + binR[next]) / cSum;
        }
      }
      edgePixels[b * 4] = Math.round(clamp((yAvg - 1.6) / 2.6, 0, 1) * 255);
      edgePixels[b * 4 + 1] = Math.round(clamp((rAvg - 0.4) / 1.1, 0, 1) * 255);
      edgePixels[b * 4 + 2] = 0;
      edgePixels[b * 4 + 3] = 255;
    }
    edgeTexture.needsUpdate = true;
  }

  function applyBodyProportions(
    thighScale: number,
    hipScale: number,
    heightScale: number
  ): void {
    const sx = clamp(0.5 * thighScale + 0.5 * hipScale, 0.88, 1.16);
    const sz = clamp(0.6 * thighScale + 0.4 * hipScale, 0.88, 1.16);
    const sy = clamp(heightScale, 0.92, 1.12);
    root.scale.set(sx, sy, sz);
  }

  updateHemShadowTexture();

  return {
    root,
    bodyGroup,
    legs: [leftLeg, rightLeg],
    heelGroups: [leftFoot.group, rightFoot.group],
    heelBasePos,
    upperTorsoMesh: upperTorso.mesh,
    armMeshes: [leftArm, rightArm],
    headGroup,
    cleftProxyMesh,
    briefs,
    bra,
    shirt,
    skirt,
    edgeTexture,
    edgePixels,
    edgeBins,
    setFootwearPitch,
    rebuildUpperTorso,
    rebuildPosteriorCleft,
    updateHemShadowTexture,
    applyBodyProportions,
    dispose: () => {
      const disposedGeoms = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      const disposeObj = (obj: THREE.Object3D) => {
        if (obj instanceof THREE.Mesh) {
          if (!disposedGeoms.has(obj.geometry)) {
            disposedGeoms.add(obj.geometry);
            obj.geometry.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && !disposedMats.has(m)) {
              disposedMats.add(m);
              m.dispose();
            }
          }
        }
      };

      root.traverse(disposeObj);
      for (const leg of [leftLeg, rightLeg]) {
        leg.maskTexture.dispose();
      }
      edgeTexture.dispose();
    },
  };
}

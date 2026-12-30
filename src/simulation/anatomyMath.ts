/**
 * Pure anatomical spline & elastic mechanics math decoupled from Three.js/DOM
 * so it can be deterministically unit-tested via `node:test`.
 */

export const TAU = Math.PI * 2;
export const TORSO_HEIGHT = 3.92;
export const NAVEL_HEIGHT = 4.185;
export const LOWER_ABDOMEN_Y = 4.004;
export const DRESS_CENTER_Z = -0.048;
export const TORSO_FRAME_TOP = NAVEL_HEIGHT + 0.17;
export const TORSO_MESH_TOP = TORSO_FRAME_TOP + 0.038;
export const SKIRT_FRONT_WAIST = NAVEL_HEIGHT - 0.149;
export const SKIRT_SEAM_Y = SKIRT_FRONT_WAIST - 0.145;
export const TIGHTS_TOP = SKIRT_FRONT_WAIST - 0.023;
export const MERGED_PELVIS = 3.68;

export const LEG_COLS = 96;
export const LEG_ROWS = 120;
export const SADDLE_START_ROW = Math.round((3.18 / TORSO_HEIGHT) * LEG_ROWS);
export const SADDLE_END_ROW = Math.ceil((3.42 / TORSO_HEIGHT) * LEG_ROWS);
export const WELDED_HEIGHT = (SADDLE_END_ROW * TORSO_HEIGHT) / LEG_ROWS;
export const SADDLE_ANGLE = 0.75 * Math.PI;

export const SKIRT_PLEATS = 18;
export const SKIRT_COLS = SKIRT_PLEATS * 20;
export const SKIRT_ROWS = 28;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smooth(lo: number, hi: number, value: number): number {
  const t = clamp((value - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

export function gauss(x: number, center: number, width: number): number {
  const t = (x - center) / width;
  return Math.exp(-t * t);
}

/** Monotone cubic Hermite slope estimator (Fritsch-Carlson) */
export function computeSlopes(rows: readonly (readonly number[])[]): number[][] {
  return rows.map((row, i) =>
    row.map((_, k) => {
      if (k === 0) return 0;
      const prev = rows[Math.max(0, i - 1)];
      const next = rows[Math.min(rows.length - 1, i + 1)];
      const h0 = row[0] - prev[0];
      const h1 = next[0] - row[0];
      if (!h0) return (next[k] - row[k]) / h1;
      if (!h1) return (row[k] - prev[k]) / h0;
      const d0 = (row[k] - prev[k]) / h0;
      const d1 = (next[k] - row[k]) / h1;
      if (d0 * d1 <= 0) return 0;
      const w0 = 2 * h1 + h0;
      const w1 = h1 + 2 * h0;
      return (w0 + w1) / (w0 / d0 + w1 / d1);
    })
  );
}

export function evalSpline(
  rows: readonly (readonly number[])[],
  slopes: readonly (readonly number[])[],
  x: number,
  col: number
): number {
  let i = 0;
  while (i < rows.length - 2 && x > rows[i + 1][0]) i++;
  const a = rows[i];
  const b = rows[i + 1];
  const h = b[0] - a[0];
  const t = clamp((x - a[0]) / h, 0, 1);
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * a[col] +
    (t3 - 2 * t2 + t) * h * slopes[i][col] +
    (-2 * t3 + 3 * t2) * b[col] +
    (t3 - t2) * h * slopes[i + 1][col]
  );
}

// Sagittal anatomical leg profile: [height, halfWidth, frontZ, centerX, backZ]
export const LEG_PROFILE: readonly (readonly number[])[] = [
  [0, 0.101, 0.042, 0.535, -0.142],
  [0.20, 0.108, 0.054, 0.533, -0.168],
  [0.46, 0.166, 0.130, 0.522, -0.252],
  [0.69, 0.214, 0.192, 0.498, -0.296],
  [0.87, 0.241, 0.22, 0.464, -0.315],
  [1.08, 0.239, 0.239, 0.421, -0.304],
  [1.37, 0.219, 0.264, 0.375, -0.252],
  [1.5, 0.217, 0.29, 0.353, -0.218],
  [1.62, 0.225, 0.31, 0.343, -0.20],
  [1.71, 0.23, 0.312, 0.345, -0.20],
  [1.83, 0.237, 0.31, 0.35, -0.21],
  [2.0, 0.257, 0.328, 0.363, -0.233],
  [2.26, 0.296, 0.367, 0.382, -0.261],
  [2.54, 0.345, 0.396, 0.401, -0.315],
  [2.79, 0.389, 0.409, 0.421, -0.39],
  [3.03, 0.424, 0.413, 0.427, -0.453],
  [3.24, 0.435, 0.41, 0.425, -0.498],
  [3.42, 0.424, 0.401, 0.422, -0.508],
  [3.65, 0.405, 0.386, 0.414, -0.468],
  [3.92, 0.38, 0.35, 0.4, -0.45],
];
const LEG_SLOPES = computeSlopes(LEG_PROFILE);

export function sampleLegProfile(y: number, col: number): number {
  return evalSpline(LEG_PROFILE, LEG_SLOPES, y, col);
}

// Torso & pelvis cross-sections: [y, halfWidth, frontZ, backZ]
export const TORSO_SECTIONS: readonly (readonly number[])[] = [
  [2.86, 0.852, 0.409, -0.45],
  [2.98, 0.867, 0.411, -0.507],
  [3.12, 0.878, 0.411, -0.567],
  [3.26, 0.876, 0.41, -0.612],
  [3.39, 0.861, 0.407, -0.633],
  [3.51, 0.839, 0.407, -0.632],
  [3.65, 0.798, 0.413, -0.597],
  [3.8, 0.745, 0.427, -0.545],
  [3.92, 0.7, 0.436, -0.456],
  [4.01, 0.652, 0.432, -0.365],
  [4.115, 0.602, 0.417, -0.308],
  [NAVEL_HEIGHT, 0.566, 0.405, -0.291],
  [4.31, 0.544, 0.391, -0.289],
  [4.46, 0.548, 0.395, -0.321],
];
const TORSO_SLOPES = computeSlopes(TORSO_SECTIONS);

export function torsoSection(y: number): { width: number; front: number; back: number } {
  return {
    width: evalSpline(TORSO_SECTIONS, TORSO_SLOPES, y, 1),
    front: evalSpline(TORSO_SECTIONS, TORSO_SLOPES, y, 2),
    back: evalSpline(TORSO_SECTIONS, TORSO_SLOPES, y, 3),
  };
}

// Inner thigh arch gap: [y, medialGap, frontRail, backRail]
export const THIGH_ARCH: readonly (readonly number[])[] = [
  [2.64, 0.095, 0.148, 0.155],
  [2.82, 0.068, 0.128, 0.136],
  [2.98, 0.044, 0.104, 0.114],
  [3.12, 0.022, 0.078, 0.088],
  [3.24, 0.008, 0.048, 0.058],
  [3.36, 0.002, 0.018, 0.024],
  [3.48, 0.0, 0.0, 0.0],
];
const ARCH_SLOPES = computeSlopes(THIGH_ARCH);

export function adductorWidth(y: number, medial: number, cosA: number): number {
  const gap = evalSpline(THIGH_ARCH, ARCH_SLOPES, y, 1);
  const rail = evalSpline(THIGH_ARCH, ARCH_SLOPES, y, cosA >= 0 ? 2 : 3);
  const q = (1 - medial) / (1 - Math.SQRT1_2);
  return gap + (rail - gap) * q + 0.075 * Math.max(0, q - 1) ** 2;
}

// Knife-pleat cross-section fold profile: [phase, arcPos, radialOffset]
export const PLEAT_FOLDS: readonly (readonly number[])[] = [
  [0, 0, 0.035],
  [0.065, 0.061, 0.027],
  [0.14, 0.108, 0.002],
  [0.24, 0.151, -0.095],
  [0.3, 0.196, -0.109],
  [0.4, 0.29, -0.045],
  [0.5, 0.4, -0.012],
  [0.67, 0.56, 0.008],
  [0.86, 0.82, 0.021],
  [1, 1, 0.035],
];
const FOLD_SLOPES = computeSlopes(PLEAT_FOLDS);

export function foldDepth(phase: number): number {
  const p = ((phase % 1) + 1) % 1;
  return clamp((evalSpline(PLEAT_FOLDS, FOLD_SLOPES, p, 2) + 0.109) / 0.144, 0, 1);
}

export function foldOffset(phase: number): number {
  const p = ((phase % 1) + 1) % 1;
  return evalSpline(PLEAT_FOLDS, FOLD_SLOPES, p, 2);
}

export function pleatAmount(v: number): number {
  return (0.99 - 0.42 * smooth(0.36, 1, v)) * (1 - smooth(0.82, 1, v));
}

export function legCenter(y: number, side: 1 | -1): { x: number; z: number } {
  const bend = gauss(y, 1.6, 0.7);
  const support =
    0.407 +
    0.063 * (1 - smooth(0.32, 1.64, y)) -
    0.044 * gauss(y, 1.63, 0.56) +
    0.022 * smooth(2.1, 3.23, y);
  return {
    x: side * support + (side < 0 ? 0.009 * bend : 0),
    z:
      0.5 * (sampleLegProfile(y, 2) + sampleLegProfile(y, 4)) +
      (side < 0 ? -0.085 + 0.01 * bend : 0.018) * (1 - smooth(2.53, 3.09, y)),
  };
}

export function stanceOffset(y: number, side: 1 | -1): number {
  return side < 0 ? 0.018 * (1 - smooth(2.76, 3.19, y)) : 0;
}

export function legAzimuth(u: number, side: 1 | -1): number {
  const a = (u - 0.5) * TAU;
  return Math.atan2(Math.cos(a), side * Math.sin(a));
}

export function glutealFold(ax: number): number {
  return 3.008 + 0.72 * (ax - 0.275) ** 2 + 0.035 * gauss(ax, 0, 0.11);
}

export function inguinalCrease(x: number, y: number): number {
  const ax = Math.abs(x);
  const h = 3.14 + 1.34 * ax - 0.52 * ax * ax;
  const reach = smooth(0.042, 0.17, ax) * (1 - smooth(0.53, 0.76, ax));
  const width = 0.08 + 0.044 * ax;
  return 0.048 * reach * gauss(y, h, width) * (1 - smooth(3.83, 3.916, y));
}

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export type BriefsCoverageId = 'full_back' | 'high_cut';
export type BriefsModeId = 'on' | 'peel_side' | 'mid_thigh' | 'off';
export type PerineumSheenId = 'dry' | 'dewy';
export type PerineumCameraId = 'perineum_gusset' | 'perineum_release' | 'perineum_bare';
export type BustPresetId = 'petite' | 'balanced' | 'full';
export type BraModeId = 'on' | 'straps_down' | 'off';
export type TopLiftMode = 'draped' | 'hem_up' | 'open' | 'hidden';

/** Locked anatomical aperture = 0 (strictly continuous closed studio surface, never hollow) */
export const PERINEUM_APERTURE = 0;
/** Anterior perineal-body stop line in normalized leg V for organic rear-seam stocking tearing */
export const PERINEUM_TEAR_V_STOP = 3.12 / TORSO_HEIGHT;

export interface PosteriorCleftConfig {
  cleftDepth: number;
  cleftContact: number;
  cheekThickness: number;
  cleftSpread: number; // 0..1 interactive spread
  spreadSideBias?: number; // -1 left, 0 bilateral, +1 right
  perineumPress?: number; // 0..1 inward elastic compression when briefs are on (rebounds to 0 when off)
  perineumFullness?: number; // 0.85..1.18 mild fullness scaling
  labialContact?: number; // 0.5..1.0 closed anterior midline contact (high by default)
}

export const DEFAULT_CLEFT_CONFIG: PosteriorCleftConfig = {
  cleftDepth: 1.0,
  cleftContact: 0.82,
  cheekThickness: 1.0,
  cleftSpread: 0.0,
  spreadSideBias: 0.0,
  perineumPress: 1.0,
  perineumFullness: 1.0,
  labialContact: 0.90,
};

/**
 * Pure briefs-compression target: full elastic indentation when 'on',
 * half-released when 'peel_side', nearly free at 'mid_thigh', and strictly 0 when 'off'.
 */
export function computePerineumPressTarget(briefsMode: BriefsModeId): number {
  if (briefsMode === 'on') return 1.0;
  if (briefsMode === 'peel_side') return 0.46;
  if (briefsMode === 'mid_thigh') return 0.08;
  return 0.0;
}

/**
 * Resolves the state-gated perineum close-up sub-camera for the current skirt & briefs state.
 * Returns null when skirt is draped or only side-lifted (strict hard gate).
 */
export function resolvePerineumCamera(
  skirtLift: SkirtLiftMode,
  briefsMode: BriefsModeId
): PerineumCameraId | null {
  if (skirtLift === 'draped' || skirtLift === 'side_lift') return null;
  if (briefsMode === 'on') return 'perineum_gusset';
  if (briefsMode === 'peel_side' || briefsMode === 'mid_thigh') return 'perineum_release';
  return 'perineum_bare';
}

/**
 * Pure gating predicate for perineum close-up views:
 * - Strictly blocked when skirt is 'draped' or 'side_lift'
 * - When a specific sub-camera is requested, validates state compatibility.
 */
export function isPerineumCameraAllowed(
  skirtLift: SkirtLiftMode,
  briefsMode: BriefsModeId,
  camId?: PerineumCameraId
): boolean {
  if (skirtLift === 'draped' || skirtLift === 'side_lift') return false;
  if (!camId) return true;
  if (camId === 'perineum_gusset') return briefsMode === 'on';
  if (camId === 'perineum_release') return briefsMode === 'peel_side' || briefsMode === 'mid_thigh';
  return briefsMode === 'off';
}

export interface BustShapeParams {
  projection: number;
  radiusX: number;
  radiusY: number;
  centerX: number;
  apexY: number;
  droop: number;
  cleavageGap: number;
  imfY: number;
}

export const BUST_SHAPE_PRESETS: Record<BustPresetId, BustShapeParams> = {
  petite: {
    projection: 0.205,
    radiusX: 0.235,
    radiusY: 0.215,
    centerX: 0.245,
    apexY: 5.16,
    droop: 0.014,
    cleavageGap: 0.088,
    imfY: 4.88,
  },
  balanced: {
    projection: 0.295,
    radiusX: 0.268,
    radiusY: 0.245,
    centerX: 0.252,
    apexY: 5.14,
    droop: 0.032,
    cleavageGap: 0.068,
    imfY: 4.855,
  },
  full: {
    projection: 0.382,
    radiusX: 0.295,
    radiusY: 0.275,
    centerX: 0.260,
    apexY: 5.11,
    droop: 0.052,
    cleavageGap: 0.052,
    imfY: 4.825,
  },
};

export const UPPER_TORSO_TOP = 6.46;
export const NECK_BASE_Y = 5.88;
export const SHOULDER_Y = 5.74;
export const HEAD_BASE_Y = 6.24;
export const HEAD_CROWN_Y = 7.12;

/**
 * Evaluates a point on the sculpted pelvic/gluteal surface with continuous volumetric natal cleft
 * and continuous closed perineum surface (zero cavities, PERINEUM_APERTURE = 0):
 * - Upper sacrum (y ~ 3.66..3.88) opens gently in a soft V
 * - Mid/lower cleft (y ~ 3.16..3.54) has plump inner cheek contact walls + narrow flat-bottomed floor strip
 * - Perineal body (y ~ 3.06..3.15) forms a firm anchored plateau joining cleft floor to anterior pubic soft fullness
 * - Interactive cleftSpread (0..1) gently parts upper/mid cheek walls while keeping perineal body firmly anchored.
 */
export function pelvicSurfacePoint(
  y: number,
  sn: number,
  cs: number,
  cleft: Partial<PosteriorCleftConfig> = {}
): Vec3Tuple {
  const cleftDepth = cleft.cleftDepth ?? DEFAULT_CLEFT_CONFIG.cleftDepth;
  const cleftContact = cleft.cleftContact ?? DEFAULT_CLEFT_CONFIG.cleftContact;
  const cheekThickness = cleft.cheekThickness ?? DEFAULT_CLEFT_CONFIG.cheekThickness;
  const cleftSpread = clamp(cleft.cleftSpread ?? 0, 0, 1);
  const sideBias = clamp(cleft.spreadSideBias ?? 0, -1, 1);
  const perineumPress = clamp(cleft.perineumPress ?? DEFAULT_CLEFT_CONFIG.perineumPress ?? 1.0, 0, 1);
  const perineumFullness = cleft.perineumFullness ?? DEFAULT_CLEFT_CONFIG.perineumFullness ?? 1.0;
  const labialContact = clamp(cleft.labialContact ?? DEFAULT_CLEFT_CONFIG.labialContact ?? 0.90, 0.45, 1.0);

  const sec = torsoSection(y);
  let x = sec.width * sn;
  const ax = Math.abs(x);
  const mid = 0.5 * (sec.front + sec.back);
  const depth = 0.5 * (sec.front - sec.back);
  const front = Math.max(0, cs);
  const back = Math.max(0, -cs);
  const shaped = 1 - smooth(3.82, 4.02, y);

  // Volumetric gluteal cheek lobes + inner cheek cant
  const fY = glutealFold(ax);
  const seat = gauss(y, 3.36, 0.52) * smooth(fY - 0.16, fY + 0.15, y);
  const innerWall = gauss(ax, 0.21 + 0.045 * cleftSpread, 0.16) * seat * (0.032 * cheekThickness);
  const outerCheek = 0.056 * cheekThickness * gauss(ax, 0.36, 0.31) * seat;

  // Narrow flat-bottomed cleft floor strip (super-Gaussian avoids sharp welded cusp)
  // Wider at upper sacrum, tighter in mid/lower cleft when cleftContact is high, parts cleanly under cleftSpread
  const sacrumOpen = smooth(3.52, 3.86, y);
  const perinealAnchor = 1 - smooth(3.08, 3.22, y);
  const effSpread = cleftSpread * (1 - 0.72 * perinealAnchor);
  const floorHalfWidth =
    (0.068 - 0.024 * cleftContact) +
    0.048 * sacrumOpen +
    0.052 * effSpread * (1 - 0.35 * sacrumOpen);
  const cleftProfile = Math.exp(-Math.pow(ax / Math.max(0.028, floorHalfWidth), 2.35));
  const cleftEnvelope =
    (0.168 * gauss(y, 3.31, 0.35) + 0.054 * gauss(y, 3.63, 0.30)) *
    smooth(2.96, 3.12, y);
  const groove = cleftDepth * cleftEnvelope * cleftProfile * (1.0 + 0.14 * effSpread);

  // Continuous closed perineum relief (y = 2.96..3.28, PERINEUM_APERTURE = 0):
  // - Anterior pubic soft fullness with narrow shallow closed midline (rebounds outward when briefs leave)
  // - Firm perineal body plateau around y ~ 3.09..3.15
  // - Closed posterior perianal radial micro-relief around y ~ 3.14..3.22
  const reboundFactor = 1.0 - 0.42 * perineumPress;
  const anteriorSoft =
    0.015 *
    perineumFullness *
    reboundFactor *
    gauss(y, 3.14, 0.11) *
    gauss(ax, 0.065, 0.075) *
    smooth(0.15, 0.85, front);
  const midlineHalfW = 0.026 + 0.012 * (1 - labialContact);
  const anteriorMidline =
    0.0085 *
    gauss(y, 3.13, 0.095) *
    Math.exp(-Math.pow(ax / midlineHalfW, 2.2)) *
    smooth(0.20, 0.85, front);
  const perinealBodyPlateau =
    0.007 *
    gauss(y, 3.11, 0.042) *
    Math.exp(-Math.pow(ax / 0.058, 2.0)) *
    smooth(0.1, 0.7, back);
  // Subtle briefs elastic compression indent on lower perineum when briefsMode = 'on'
  const elasticCompress =
    0.011 *
    perineumPress *
    gauss(y, 3.14, 0.12) *
    Math.exp(-Math.pow(ax / 0.13, 2.0)) *
    (0.65 * front + 0.45 * back);

  // Subtle upper-sacrum Michaelis rhomboid dimples & center depression
  const sacrum =
    0.026 * gauss(y, 3.98, 0.24) * gauss(x, 0, 0.095) +
    0.011 * gauss(y, 3.90, 0.17) * gauss(ax, 0.235, 0.105);

  const backArc = Math.pow(back, 1 - 0.28 * shaped);
  const belly =
    0.03 * gauss(x, 0, 0.39) * gauss(y, 3.86, 0.33) +
    0.012 * gauss(x, 0, 0.3) * gauss(y, 3.54, 0.25);
  const iliac = 0.023 * gauss(ax, 0.55, 0.155) * gauss(y, 4.0, 0.25);

  // Interactive cheek wall lateral parting under cleftSpread (asymmetric bias supported, anchored at perineal body)
  if (effSpread > 1e-4 && back > 0.05 && y > 3.06 && y < 3.84) {
    const signX = x >= 0 ? 1 : -1;
    const biasMul = sideBias === 0 ? 1.0 : signX * sideBias > 0 ? 1.28 : 0.42;
    const wallBand =
      smooth(0.025, 0.14, ax) *
      (1 - smooth(0.46, 0.72, ax)) *
      gauss(y, 3.38, 0.26) *
      smooth(0.15, 0.75, back);
    x += signX * 0.068 * effSpread * biasMul * wallBand;
  }

  return {
    x,
    y,
    z:
      mid +
      depth * (front - backArc) +
      shaped *
        ((groove + sacrum - outerCheek - innerWall - perinealBodyPlateau + elasticCompress) * back +
          (belly + iliac + anteriorSoft - anteriorMidline - elasticCompress) * front),
  };
}

function halfPelvisPoint(y: number, side: 1 | -1, s: number, c: number): Vec3Tuple {
  const theta = Math.atan2(c, side * s);
  if (Math.abs(theta) <= 0.75 * Math.PI + 1e-8) {
    const phi = (theta * 2) / 3;
    return pelvicSurfacePoint(y, side * Math.cos(phi), Math.sin(phi));
  }
  const zBack = pelvicSurfacePoint(y, 0, -1).z;
  const zFront = pelvicSurfacePoint(y, 0, 1).z;
  return {
    x: 0,
    y,
    z: zBack + (zFront - zBack) * clamp(0.5 + c / Math.SQRT2, 0, 1),
  };
}

/**
 * Evaluates a point on the anatomical leg surface (ankle y=0 to waist y=TORSO_HEIGHT).
 * Includes patella facet, knee recesses, vastus medialis, tibial tuberosity,
 * popliteal fossa, gastrocnemius calf heads, hamstrings, femoral condyles,
 * inguinal crease, and seamless merge into the sculpted pelvis.
 */
export function evaluateLegPoint(
  u: number,
  v: number,
  side: 1 | -1,
  cleft: Partial<PosteriorCleftConfig> = {}
): Vec3Tuple {
  const y = clamp(v, 0, 1) * TORSO_HEIGHT;
  const a = (u - 0.5) * TAU;
  const s = Math.sin(a);
  const c = Math.cos(a);
  const medial = -s * side;
  const rx = sampleLegProfile(y, 1);
  const rz = 0.5 * (sampleLegProfile(y, 2) - sampleLegProfile(y, 4));
  const center = legCenter(y, side);

  const anterior = Math.max(0, c);
  const posterior = Math.max(0, -c);
  const joint = side < 0 ? 1.59 : 1.63;
  const h = (y - joint) / 0.147;
  const halfFace = 0.32 + 0.18 * clamp((h + 1) * 0.5, 0, 1);
  const capR = Math.hypot((medial - 0.055) / halfFace, h + 0.074 * medial);
  const facet = 0.023 * Math.exp(-Math.pow(capR, 2.65));
  const recess =
    0.023 * gauss(y, joint - 0.1, 0.1) * gauss(medial, -0.5, 0.25) +
    0.015 * gauss(y, joint - 0.05, 0.12) * gauss(medial, 0.56, 0.22) +
    0.007 * gauss(y, joint - 0.15, 0.065) * gauss(medial, 0.12, 0.36);
  const quad = 0.032 * gauss(y, joint + 0.24, 0.18) * gauss(medial, 0.58, 0.34);
  const tibial = 0.008 * gauss(y, joint - 0.245, 0.145) * gauss(medial, 0.065, 0.24);
  const plane = 0.014 * gauss(y, 2.39, 0.39) * gauss(medial, -0.25, 0.44);
  const tendon = 0.01 * gauss(y, 1.44, 0.17) * s * s;
  const calfHeads =
    0.026 * gauss(y, 0.97, 0.24) * gauss(medial, 0.44, 0.27) +
    0.016 * gauss(y, 1.05, 0.23) * gauss(medial, -0.4, 0.27);
  const hams =
    0.016 *
    gauss(y, joint + 0.1, 0.25) *
    (gauss(medial, -0.58, 0.21) + 0.78 * gauss(medial, 0.58, 0.19));
  const popliteal =
    0.02 * gauss(y, joint - 0.025 + 0.024 * medial, 0.15) * gauss(medial, 0.03, 0.58);
  const calf =
    0.022 * gauss(y, 0.87, 0.3) * Math.max(0, medial) +
    0.014 * gauss(y, 1.07, 0.24) * Math.max(0, -medial);
  const condyle = (0.01 + 0.005 * medial) * gauss(y, joint + 0.02, 0.13) * medial * medial;

  // Smoothly narrow lower ankle into slender malleoli and seat the bottom rim cleanly inside the foot talus dome
  const ankleSlim = 1 - 0.12 * (1 - smooth(0.0, 0.14, y));
  const ankleSeat = 0.042 * Math.pow(1 - smooth(0.0, 0.08, y), 1.5);
  let px = center.x + (rx * ankleSlim + calf + condyle) * s;
  let py = y + stanceOffset(y, side) - ankleSeat;
  let pz =
    center.z +
    rz * ankleSlim * c +
    (facet + quad + tibial + plane - recess - tendon) * anterior +
    (popliteal - hams - calfHeads) * posterior;

  // Inner thigh soft adductor contour preventing interpenetration
  if (y > 2.64 && y < 3.48 && medial > 0.25) {
    const minInnerX = adductorWidth(y, clamp(medial, 0, 1), c);
    const blendInner = smooth(0.25, 0.85, medial) * smooth(2.64, 2.95, y);
    const clampedX = side * Math.max(minInnerX, Math.abs(px));
    px = lerp(px, clampedX, blendInner * 0.65);
  }

  // Seamless anatomical merge into pelvis & hips above y = 2.86
  if (y > 2.86) {
    const theta = Math.atan2(c, side * s);
    let upper: Vec3Tuple;
    if (Math.abs(theta) <= 0.75 * Math.PI + 1e-8) {
      const phi = (theta * 2) / 3;
      upper = pelvicSurfacePoint(y, side * Math.cos(phi), Math.sin(phi), cleft);
    } else {
      const zBack = pelvicSurfacePoint(y, 0, -1, cleft).z;
      const zFront = pelvicSurfacePoint(y, 0, 1, cleft).z;
      upper = {
        x: 0,
        y,
        z: zBack + (zFront - zBack) * clamp(0.5 + c / Math.SQRT2, 0, 1),
      };
    }
    const blend = smooth(2.86, MERGED_PELVIS, y);
    const saddle =
      3.255 +
      0.016 * Math.min(1, Math.abs(c) / Math.SQRT1_2) -
      (0.036 + 0.033 * posterior) *
        smooth(0.5, 0.71, medial) *
        smooth(0.12, 0.65, Math.abs(c));
    const join = smooth(saddle - 0.139, saddle, y) * smooth(0.51, 0.705, medial);
    py += (y - py) * join;
    px += (upper.x - px) * blend;
    const depthBlend = lerp(smooth(2.86, 3.57, y), smooth(2.87, 3.44, y), posterior);
    pz += (upper.z - pz) * (depthBlend + (1 - depthBlend) * join);
    pz -= 0.023 * gauss(y, 3.16, 0.161) * posterior;
    pz +=
      0.009 *
      smooth(2.74, 3.14, y) *
      (1 - smooth(3.31, 3.67, y)) *
      gauss(medial, 0.1, 0.82) *
      anterior;
    if (y < 3.918) {
      const f = smooth(0.015, 0.24, pz);
      const apron = 0.018 * gauss(px, 0, 0.29) * gauss(y, 3.64, 0.21);
      const under = 0.029 * gauss(px, 0, 0.23) * gauss(y, 3.255, 0.119);
      pz += f * (apron - under) - inguinalCrease(px, y) * anterior;
    }
  }

  return { x: px, y: py, z: pz };
}

export type LegPoseId = 'stand' | 'sway' | 'step' | 'crossed';

/**
 * Pure per-height (dx, dy, dz) anatomical pose displacement for a leg.
 * Smoothly vanishes above y = 2.92 so the hip/pelvis seam remains perfectly welded
 * while thighs, knees, and calves glide naturally into each editorial stance.
 */
export function computeLegPoseOffset(
  y: number,
  side: 1 | -1,
  pose: LegPoseId
): { dx: number; dy: number; dz: number } {
  if (pose === 'stand' || y >= 2.95) return { dx: 0, dy: 0, dz: 0 };

  const belowHip = 1 - smooth(2.15, 2.95, y);
  const kneeFactor = 1 - smooth(1.25, 2.75, y);
  const lowerFactor = 1 - smooth(0.35, 1.85, y);
  const kneeFlex = gauss(y, 1.62, 0.52) * belowHip;

  if (pose === 'sway') {
    const lateral = 0.085 * belowHip;
    const kneeForward = side < 0 ? 0.14 * kneeFlex + 0.05 * lowerFactor : -0.04 * belowHip;
    const lift = side < 0 ? 0.025 * belowHip : 0;
    return { dx: lateral, dy: lift, dz: kneeForward };
  }

  if (pose === 'step') {
    const forward = side > 0
      ? 0.24 * kneeFactor + 0.14 * lowerFactor
      : -0.18 * kneeFactor - 0.12 * lowerFactor;
    const inward = side > 0 ? -0.055 * kneeFactor : 0.045 * kneeFactor;
    const bend = side > 0 ? 0.055 * kneeFlex : -0.03 * kneeFlex;
    return { dx: inward, dy: side > 0 ? 0.015 * belowHip : 0, dz: forward + bend };
  }

  const crossIn = -side * (0.145 * kneeFactor + 0.11 * lowerFactor);
  const depthSplit = side > 0
    ? 0.16 * belowHip + 0.08 * lowerFactor
    : -0.13 * belowHip - 0.06 * lowerFactor;
  return { dx: crossIn, dy: 0, dz: depthSplit };
}

/**
 * Pure elastic snap threshold calculation:
 * Higher denier and higher elasticity stretch further before snapping.
 */
export function computeElasticSnapLimit(denier: number, elasticity = 65): number {
  const clampedDenier = clamp(denier, 5, 120);
  const clampedElastic = clamp(elasticity, 20, 100);
  return 0.22 + 0.62 * ((clampedElastic - 20) / 80) + clampedDenier * 0.002;
}

/**
 * Pure optical fiber density curve (Beer-Lambert normal-angle opacity) matching the GLSL shader.
 */
export function computeOpticalDensity(denier: number, facing: number, stretch = 0): number {
  const base = clamp(0.14 + (clamp(denier, 5, 120) - 5) / 150, 0.12, 0.94);
  const f = Math.max(0.2, Math.pow(clamp(facing, 0, 1), 0.71));
  const raw = 1 - Math.pow(1 - base, 1 / f);
  const ext = Math.max(0, stretch);
  const retention = 1 / (1 + 2.4 * ext);
  return clamp(raw * retention, 0, 1);
}

/**
 * Tailored anatomical briefs lower leg-opening curve y(sinA, cosA, coverage):
 * - Front sits cleanly along the crotch saddle (~3.14) and arches over outer hip (~3.56).
 * - Rear 'full_back' hugs the lower cheek & nests gently into the cleft floor (~3.13 at center).
 * - Rear 'high_cut' lifts gracefully across the mid-lower gluteal cheek revealing lower arc & upper cleft walls,
 *   while keeping the narrow center gusset securely covering the perineum.
 */
export function briefsLowerEdgeY(
  sinA: number,
  cosA: number,
  coverage: BriefsCoverageId = 'full_back'
): number {
  const ax = Math.abs(sinA);
  const front = Math.max(0, cosA);
  const back = Math.max(0, -cosA);
  const hipArch = Math.pow(ax, 1.28) * 0.40;
  const frontDip = -0.025 * front * front;

  if (coverage === 'high_cut') {
    // Sweeps higher over gluteal cheeks while keeping center gusset anchored cleanly over perineum
    const cheekReveal = back * (0.24 * Math.sin(ax * Math.PI) + 0.075 * Math.pow(ax, 0.85));
    const centerAnchor = -0.03 * back * Math.exp(-Math.pow(ax / 0.14, 2));
    return 3.15 + hipArch + frontDip + cheekReveal + centerAnchor;
  }

  // 'full_back': classic tailored coverage cradling cheeks with subtle midline cleft dip
  const cheekLift = 0.065 * back * Math.sin(ax * Math.PI);
  const cleftDip = -0.038 * back * Math.exp(-Math.pow(ax / 0.22, 2));
  return 3.16 + hipArch + frontDip + cheekLift + cleftDip;
}

/**
 * Tailored anatomical briefs waistband upper curve y(sinA, cosA):
 * Graceful V-dip at front center (~3.70) rising smoothly around hips & rear waist (~3.83).
 */
export function briefsUpperEdgeY(sinA: number, cosA: number): number {
  const front = Math.max(0, cosA);
  const back = Math.max(0, -cosA);
  // Subtle V-nest into upper sacral dimple on rear waist
  const backDip = -0.028 * back * Math.exp(-Math.pow(Math.abs(sinA) / 0.26, 2));
  return 3.83 - 0.12 * front * front * (1 - 0.55 * Math.abs(sinA)) + backDip;
}

/**
 * Evaluates the exact anatomical pelvic surface point matching evaluateLegPoint's
 * inguinal crease, front lower-abdomen contour, and rear continuous natal cleft so
 * contoured briefs hug the skin and nest into the cleft floor with zero poke-through.
 */
export function briefsSurfacePoint(
  y: number,
  sinA: number,
  cosA: number,
  cleft: Partial<PosteriorCleftConfig> = {}
): Vec3Tuple {
  const p = pelvicSurfacePoint(y, sinA, cosA, cleft);
  const anterior = Math.max(0, cosA);
  const posterior = Math.max(0, -cosA);
  const px = p.x;
  let pz = p.z;
  pz -= 0.004 * gauss(y, 3.16, 0.161) * posterior;
  if (y < 3.918) {
    const f = smooth(0.015, 0.24, pz);
    const apron = 0.018 * gauss(px, 0, 0.29) * gauss(y, 3.64, 0.21);
    const under = 0.022 * gauss(px, 0, 0.23) * gauss(y, 3.255, 0.119);
    pz += f * (apron - under) - 0.55 * inguinalCrease(px, y) * anterior;
  }
  return { x: px, y, z: pz };
}

export interface BriefsDeformState {
  coverage: BriefsCoverageId;
  peelProgress: number; // 0 = on, 1 = peeled aside on one side
  dropProgress: number; // 0 = pelvic waist, 1 = lowered cleanly to mid-thigh
  peelSide?: 1 | -1; // +1 peels right leg opening aside, -1 peels left
}

/**
 * Evaluates a 3D point on the 4-state anatomical briefs mesh:
 * - on: contoured pelvic briefs hugging inguinal crease & nesting into cleft floor
 * - peel_side: one side stays anchored with skin tension while the opposite gusset/leg edge
 *   rolls diagonally aside with soft fabric curl, exposing rebounding skin + shallow elastic trace
 * - mid_thigh: lowered elastic band draped smoothly across upper-mid thighs (y ~ 2.38..2.76)
 */
export function briefsDeformedSurfacePoint(
  u: number,
  v: number,
  state: BriefsDeformState,
  cleft: Partial<PosteriorCleftConfig> = {}
): Vec3Tuple {
  const a = (u - 0.5) * TAU;
  const sinA = Math.sin(a);
  const cosA = Math.cos(a);
  const peelSide = state.peelSide ?? 1;
  const peel = clamp(state.peelProgress, 0, 1);
  const drop = clamp(state.dropProgress, 0, 1);

  const yLowPelvis = briefsLowerEdgeY(sinA, cosA, state.coverage);
  const yHighPelvis = briefsUpperEdgeY(sinA, cosA);
  const yPelvis = yLowPelvis + v * (yHighPelvis - yLowPelvis);

  const pPelvis = briefsSurfacePoint(yPelvis, sinA, cosA, cleft);
  const rLen = Math.hypot(pPelvis.x, pPelvis.z) || 1;
  const rim = (1 - smooth(0.0, 0.09, v)) + smooth(0.91, 1.0, v);
  const thighClear = (1 - v) * 0.0065 * Math.max(0, cosA);
  const rearLower =
    Math.max(0, -cosA) *
    Math.exp(-Math.pow(Math.abs(sinA) / 0.42, 2)) *
    (1 - smooth(3.46, 3.74, yPelvis));
  const lowerCleftClear = rearLower * 0.011;
  const pad =
    0.0145 +
    lowerCleftClear +
    thighClear +
    0.0012 * Math.sin(v * Math.PI) +
    0.0014 * rim;

  let x = pPelvis.x + (pPelvis.x / rLen) * pad;
  let y = pPelvis.y;
  let z = pPelvis.z + (pPelvis.z / rLen) * pad;

  // 1. Asymmetric diagonal peel ('peel_side'): anchor opposite hip, roll peeled gusset & edge aside
  if (peel > 1e-4) {
    const sideMatch = smooth(-0.32, 0.45, sinA * peelSide);
    const gussetZone = Math.exp(-Math.pow(Math.abs(sinA) / 0.44, 2.0)) * (1 - smooth(0.28, 0.85, v));
    const lowerBand = 1 - smooth(0.18, 0.92, v);
    const peelMask = clamp(sideMatch * lowerBand * 0.88 + gussetZone * 0.95, 0, 1) * peel;

    // Pull gusset & lower opening diagonally across toward the anchored thigh, exposing central perineum
    const shiftX = -peelSide * (0.21 * gussetZone + 0.14 * sideMatch * lowerBand) * peel;
    // Soft rolled-over cotton/lace lip thickness & gentle downward release
    const edgeRoll = Math.exp(-Math.pow((v - 0.12) / 0.14, 2)) * peelMask;
    const shiftY = -0.055 * sideMatch * (1 - v) * peel + 0.018 * edgeRoll;
    const shiftZ =
      (cosA < 0 ? -0.036 : 0.028) * peelMask +
      (cosA < 0 ? -0.024 : 0.020) * edgeRoll;

    x += shiftX;
    y += shiftY;
    z += shiftZ;
  }

  // 2. Lowered thigh band ('mid_thigh'): glides cleanly over upper-mid thighs without clipping stockings
  if (drop > 1e-4) {
    const yLowThigh = 2.38 + 0.05 * Math.abs(sinA) - 0.025 * Math.max(0, cosA);
    const yHighThigh = 2.74 + 0.035 * Math.abs(sinA) - 0.02 * Math.max(0, cosA);
    const yThigh = yLowThigh + v * (yHighThigh - yLowThigh);

    // Compute clean outer envelope wrapping both upper-mid thighs at yThigh
    const legRx = sampleLegProfile(yThigh, 1);
    const legFront = sampleLegProfile(yThigh, 2);
    const legBack = sampleLegProfile(yThigh, 4);
    const rCenter = legCenter(yThigh, 1);
    const envX = rCenter.x + legRx + 0.044;
    const envFrontZ = legFront + 0.056;
    const envBackZ = legBack - 0.052;
    const envMidZ = 0.5 * (envFrontZ + envBackZ);
    const envHalfZ = 0.5 * (envFrontZ - envBackZ);

    // Gathered soft elastic folds along lowered band
    const gather = 0.011 * Math.sin(v * Math.PI * 5.0 + sinA * 4.0) * Math.sin(v * Math.PI);
    const tx = (envX + gather) * sinA;
    const tz = envMidZ + (envHalfZ + gather) * cosA;

    const smoothDrop = smooth(0, 1, drop);
    x = lerp(x, tx, smoothDrop);
    y = lerp(y, yThigh, smoothDrop);
    z = lerp(z, tz, smoothDrop);
  }

  return { x, y, z };
}

/**
 * Anatomical thigh soft-tissue compliance weight [0..1]:
 * Peaks across the fleshy mid-to-upper thigh, inner thigh, and posterior curve,
 * and smoothly vanishes at bony landmarks (knee, shin/ankle, and upper iliac crest).
 */
export function computeThighSoftness(y: number, u: number, side: 1 | -1): number {
  const vertical =
    smooth(1.58, 2.28, y) * (1 - smooth(3.18, 3.68, y));
  if (vertical <= 1e-4) return 0;
  const a = (u - 0.5) * TAU;
  const sinA = Math.sin(a);
  const cosA = Math.cos(a);
  const medial = clamp(-side * sinA, 0, 1);
  const posterior = clamp(-cosA, 0, 1);
  const radialBoost = 0.72 + 0.28 * medial + 0.22 * posterior;
  return clamp(vertical * radialBoost, 0, 1);
}

/**
 * Damped radial elastic soft-tissue ripple traveling outward from a stocking snap point.
 * Returns normalized radial displacement in [-amplitude, +amplitude] decaying cleanly to 0.
 */
export function computeFleshRippleDisplacement(
  dist: number,
  age: number,
  amplitude = 1.0
): number {
  if (age < 0 || age > 1.35 || dist < 0) return 0;
  const timeDecay = Math.exp(-age * 4.6);
  const spaceDecay = Math.exp(-dist * 2.8);
  const wave = Math.cos(dist * 10.5 - age * 23.0);
  const rebound = 0.42 * Math.exp(-age * 9.0) * Math.exp(-dist * 4.2);
  return amplitude * (timeDecay * spaceDecay * wave + rebound);
}

export type SkirtLiftMode = 'draped' | 'side_lift' | 'full_lift' | 'hidden';

/**
 * Pure release-threshold resolver for interactive skirt hem lifting:
 * Dragging the hem upward past moderate threshold locks into 'side_lift',
 * pulling high locks into 'full_lift', and light tugs drape naturally back down.
 */
export function resolveSkirtLiftLock(liftY: number, currentMode: SkirtLiftMode): SkirtLiftMode {
  if (currentMode === 'hidden') return 'hidden';
  if (liftY >= 0.40) return 'full_lift';
  if (liftY >= 0.20) return 'side_lift';
  if (liftY <= -0.08) return 'draped';
  return currentMode === 'draped' ? 'draped' : currentMode;
}

// ==================== SEAMLESS UPPER BODY, BUST, ARMS, HEAD & SHIRT MATH ====================

// Upper-torso ribcage-to-neck base profile: [y, halfWidth, frontZ, backZ]
// Matches TORSO_SECTIONS seamlessly at y = 3.92..4.31!
export const UPPER_TORSO_SECTIONS: readonly (readonly number[])[] = [
  [3.92, 0.700, 0.436, -0.456],
  [4.01, 0.652, 0.432, -0.365],
  [4.115, 0.602, 0.417, -0.308],
  [NAVEL_HEIGHT, 0.566, 0.405, -0.291],
  [4.31, 0.532, 0.388, -0.286],
  [4.44, 0.526, 0.386, -0.296],
  [4.62, 0.556, 0.402, -0.336],
  [4.84, 0.610, 0.422, -0.390],
  [5.08, 0.662, 0.436, -0.428],
  [5.32, 0.708, 0.418, -0.426],
  [5.54, 0.752, 0.368, -0.388],
  [5.70, 0.768, 0.302, -0.338],
  [5.83, 0.620, 0.238, -0.265],
  [5.93, 0.268, 0.205, -0.210],
  [6.04, 0.205, 0.195, -0.188],
  [6.22, 0.188, 0.186, -0.180],
  [6.34, 0.186, 0.190, -0.182],
  [UPPER_TORSO_TOP, 0.178, 0.175, -0.188],
];
const UPPER_TORSO_SLOPES = computeSlopes(UPPER_TORSO_SECTIONS);

export function upperTorsoSection(y: number): { width: number; front: number; back: number } {
  return {
    width: evalSpline(UPPER_TORSO_SECTIONS, UPPER_TORSO_SLOPES, clamp(y, 3.92, UPPER_TORSO_TOP), 1),
    front: evalSpline(UPPER_TORSO_SECTIONS, UPPER_TORSO_SLOPES, clamp(y, 3.92, UPPER_TORSO_TOP), 2),
    back: evalSpline(UPPER_TORSO_SECTIONS, UPPER_TORSO_SLOPES, clamp(y, 3.92, UPPER_TORSO_TOP), 3),
  };
}

/**
 * Pure breastSoftField weight [0..1]:
 * Peaks in the lower-outer quadrant of each breast, vanishes strictly at/below IMF
 * (guaranteeing IMF zero-drift) and above the upper pectoral slope.
 */
export function computeBreastSoftness(
  x: number,
  y: number,
  cosA: number,
  bustPreset: BustPresetId = 'balanced'
): number {
  const b = BUST_SHAPE_PRESETS[bustPreset];
  if (cosA <= 0.08 || y <= b.imfY + 0.015 || y >= 5.58) return 0;
  const ax = Math.abs(x);
  const dx = (ax - (b.centerX + 0.035)) / (b.radiusX * 1.05);
  const dy = (y - (b.apexY - 0.045)) / (b.radiusY * 0.95);
  const r2 = dx * dx + dy * dy;
  if (r2 >= 1.25) return 0;
  // Strictly lock IMF (y <= imfY + 0.015 -> 0) and favor lower-outer soft tissue
  const imfLock = smooth(b.imfY + 0.015, b.imfY + 0.14, y);
  const topFade = 1 - smooth(5.30, 5.56, y);
  const outerBias = 0.72 + 0.28 * smooth(b.centerX - 0.08, b.centerX + 0.18, ax);
  const dome = Math.exp(-r2 * 1.65);
  return clamp(dome * imfLock * topFade * outerBias * smooth(0.08, 0.45, cosA), 0, 1);
}

export interface UpperBodyMotion {
  breath?: number; // -1..1 gentle lower-ribcage / upper-abdomen breath phase
  breastJiggleY?: number; // damped vertical micro-inertia
  breastJiggleX?: number; // damped lateral micro-inertia
  shoulderTilt?: number; // subtle editorial contrapposto shoulder asymmetry
}

/**
 * Evaluates a point on the seamless upper-body surface (y = 3.72 .. 6.38).
 * Mathematically welded to pelvicSurfacePoint below y = 4.18 so zero seam appears at the iliac crest.
 * Sculpted anatomy includes: navel, waist hollow, lower-rib breathing, bilateral teardrop bust
 * with crisp IMF & narrow sternum cleavage floor, clavicles, suprasternal notch, scapulae & spine groove.
 */
export function upperTorsoSurfacePoint(
  y: number,
  sinA: number,
  cosA: number,
  bustPreset: BustPresetId = 'balanced',
  motion: UpperBodyMotion = {}
): Vec3Tuple {
  // Seamless mathematical weld into pelvicSurfacePoint across the iliac/navel transition
  if (y <= 3.96) {
    return pelvicSurfacePoint(y, sinA, cosA);
  }

  const weldToUpper = smooth(3.96, 4.24, y);
  const pLow = weldToUpper < 0.999 ? pelvicSurfacePoint(y, sinA, cosA) : null;

  const sec = upperTorsoSection(y);
  const breath = motion.breath ?? 0;
  const jiggleY = motion.breastJiggleY ?? 0;
  const jiggleX = motion.breastJiggleX ?? 0;
  const shoulderTilt = motion.shoulderTilt ?? 0.014;

  // Subtle editorial contrapposto shoulder tilt above mid-torso
  const tiltY = shoulderTilt * sinA * smooth(4.65, 5.75, y);
  const effY = y + tiltY;

  let x = sec.width * sinA;
  const ax = Math.abs(x);
  const front = Math.max(0, cosA);
  const back = Math.max(0, -cosA);
  const midZ = 0.5 * (sec.front + sec.back);
  const halfD = 0.5 * (sec.front - sec.back);

  // Softly flatten chest & back cross-section like a real ribcage (superellipse feel)
  const ribMask = smooth(4.35, 5.55, y) * (1 - smooth(5.72, 5.96, y));
  const frontArc = Math.pow(front, 1 - 0.16 * ribMask);
  const backArc = Math.pow(back, 1 - 0.18 * ribMask);

  // Subtle natural breathing expansion centered on lower ribcage & upper abdomen
  const breathEnv =
    (gauss(y, 4.68, 0.34) * 0.75 + gauss(y, 4.28, 0.24) * 0.45) * breath;
  const breathOut = 0.014 * breathEnv * (0.45 + 0.55 * front);

  let z = midZ + halfD * (frontArc - backArc) + breathOut;

  // Navel dimple at y = 4.185
  const navel =
    0.022 *
    Math.exp(-Math.pow(x / 0.044, 2)) *
    Math.exp(-Math.pow((y - NAVEL_HEIGHT) / 0.055, 2)) *
    front;
  z -= navel;

  // Subtle linea alba (soft upper-abdomen midline contour) & oblique waist framing
  const lineaAlba =
    0.008 *
    gauss(x, 0, 0.048) *
    smooth(4.15, 4.35, y) *
    (1 - smooth(4.78, 4.95, y)) *
    front;
  z -= lineaAlba;

  // Posterior spine groove + sculpted medial/lateral scapula ridges + gentle lumbar lordosis
  const spineGroove =
    (0.032 * gauss(y, 4.55, 0.55) + 0.028 * gauss(y, 5.34, 0.44)) *
    gauss(x, 0, 0.062) *
    (1 - smooth(5.76, 5.96, y)) *
    back;
  const scapulaRidge =
    0.032 *
    gauss(ax, 0.30, 0.145) *
    gauss(y, 5.38, 0.24) *
    back;
  const scapulaHollow =
    0.014 *
    gauss(ax, 0.15, 0.07) *
    gauss(y, 5.42, 0.22) *
    back;
  z += (spineGroove + scapulaHollow - scapulaRidge);

  // Sculpted bilateral teardrop bust with crisp anchored IMF & narrow sternum cleavage floor
  const b = BUST_SHAPE_PRESETS[bustPreset];
  if (y > b.imfY - 0.14 && y < 5.66 && front > 0.02) {
    const soft = computeBreastSoftness(x, y, cosA, bustPreset);
    const shiftedY = y - jiggleY * 0.032 * soft;
    const shiftedAx = Math.abs(x - jiggleX * 0.022 * soft);

    // Teardrop dome: gentle slope above apex, fuller rounded underside meeting crisp IMF
    const dyAbove = Math.max(0, shiftedY - b.apexY) / (b.radiusY * 1.38);
    const dyBelow = Math.max(0, b.apexY - shiftedY) / (b.radiusY * 0.88);
    const dy = dyAbove + dyBelow;
    const dx = (shiftedAx - b.centerX) / b.radiusX;
    const r2 = dx * dx + dy * dy;

    const imfCut = smooth(b.imfY - 0.025, b.imfY + 0.065, shiftedY);
    const rawDome = Math.exp(-r2 * 1.55) * imfCut;
    // Slight lower-outer fullness & subtle natural droop
    const lowerRound =
      Math.exp(-Math.pow((shiftedY - (b.apexY - 0.08)) / (b.radiusY * 0.58), 2)) *
      Math.exp(-Math.pow((shiftedAx - (b.centerX + 0.02)) / (b.radiusX * 0.88), 2)) *
      imfCut *
      b.droop *
      2.1;

    // Narrow flat-bottomed sternum cleavage floor strip (prevents sharp pinch, holds deep AO!)
    const sternumGap = Math.exp(-Math.pow(ax / b.cleavageGap, 2.4));
    const cleavageCarve = 1 - 0.88 * sternumGap;

    // Crisp inframammary fold (IMF) inward tuck right along y = b.imfY
    const imfCrease =
      0.022 *
      gauss(y, b.imfY - 0.008, 0.030) *
      smooth(b.cleavageGap * 0.7, b.centerX, ax) *
      (1 - smooth(b.centerX + b.radiusX * 0.85, b.centerX + b.radiusX * 1.22, ax)) *
      smooth(0.15, 0.75, front);

    // Subtle sculptural areola/apex micro-contour (tasteful studio finish)
    const apexDot =
      0.009 *
      Math.exp(
        -(
          Math.pow((shiftedAx - (b.centerX + 0.018)) / 0.038, 2) +
          Math.pow((shiftedY - (b.apexY - 0.02)) / 0.038, 2)
        )
      ) *
      smooth(0.3, 0.85, front);

    const proj = (b.projection * rawDome + lowerRound + apexDot) * cleavageCarve * smooth(0.02, 0.45, front);
    z += proj - imfCrease;
    // Slight lateral fullness for fuller bust silhouette
    if (ax > 0.04) {
      x += Math.sign(x) * proj * 0.14 * smooth(0.15, 0.55, Math.abs(sinA));
    }
  }

  // Anterior axillary fold (pectoralis-to-deltoid anatomical bridge)
  if (y > 5.36 && y < 5.76 && front > 0.04) {
    const axilY = 5.44 + 0.24 * smooth(0.46, 0.72, ax);
    const axilRidge =
      0.016 *
      gauss(y, axilY, 0.055) *
      smooth(0.44, 0.56, ax) *
      (1 - smooth(0.68, 0.78, ax)) *
      smooth(0.08, 0.65, front);
    z += axilRidge;
  }

  // Clavicle shelf, suprasternal notch & supraclavicular hollows (editorial studio light catchers!)
  if (y > 5.52 && y < 6.10 && front > 0.05) {
    const clavY = 5.718 + 0.088 * smooth(0.075, 0.64, ax);
    const clavRidge =
      0.029 *
      gauss(y, clavY, 0.030) *
      smooth(0.065, 0.16, ax) *
      (1 - smooth(0.56, 0.74, ax)) *
      smooth(0.12, 0.75, front);
    const clavHollow =
      0.026 *
      gauss(y, clavY + 0.064, 0.042) *
      smooth(0.10, 0.22, ax) *
      (1 - smooth(0.48, 0.66, ax)) *
      smooth(0.12, 0.75, front);
    const sternalNotch =
      0.030 *
      gauss(x, 0, 0.064) *
      gauss(y, 5.71, 0.046) *
      smooth(0.25, 0.85, front);
    z += clavRidge - clavHollow - sternalNotch;
  }

  // Subtle neck sternocleidomastoid V-lines & posterior nuchal groove
  if (y > 5.76 && y < 6.34) {
    if (front > 0.05) {
      const scmX = 0.055 + 0.115 * smooth(5.78, 6.28, y);
      const scm = 0.011 * gauss(ax, scmX, 0.032) * smooth(0.15, 0.72, front);
      z += scm;
    }
    if (back > 0.08) {
      const nuchal = 0.010 * gauss(x, 0, 0.045) * smooth(5.84, 6.18, y) * smooth(0.2, 0.8, back);
      z += nuchal;
    }
  }

  if (pLow && weldToUpper < 0.999) {
    return {
      x: lerp(pLow.x, x, weldToUpper),
      y: lerp(pLow.y, effY, weldToUpper),
      z: lerp(pLow.z, z, weldToUpper),
    };
  }
  return { x, y: effY, z };
}

/**
 * Evaluates a point along the molded lingerie bra surface (cups + center gore + side wings + back band).
 * Derives directly from upperTorsoSurfacePoint with guaranteed positive clearance (+0.017..+0.021)
 * and crisp upper balconette V-plunge + anchored IMF lower edge.
 */
export function braEdgeBounds(
  sinA: number,
  cosA: number,
  bustPreset: BustPresetId = 'balanced'
): { yLow: number; yHigh: number } {
  const b = BUST_SHAPE_PRESETS[bustPreset];
  const ax = Math.abs(sinA);
  const front = Math.max(0, cosA);
  const back = Math.max(0, -cosA);

  // Lower band hugs right along the IMF underwire in front & horizontal rib band around back
  const yLow = b.imfY - 0.032 + 0.055 * back + 0.025 * (1 - front) * smooth(0.4, 0.9, ax);

  // Upper cup edge: deep sculpted V-plunge at sternum gore rising over bust dome & tapering into sleek back band
  const cupArch =
    front *
    (0.35 + 0.055 * (b.projection / 0.295)) *
    Math.exp(-Math.pow((ax - 0.44) / 0.34, 2));
  const goreDip = -0.16 * front * Math.exp(-Math.pow(ax / 0.16, 2));
  const backBandHeight = 0.22 * back + 0.24 * (1 - front - back);
  const yHigh = yLow + Math.max(0.14, 0.20 + cupArch + goreDip + backBandHeight * 0.45);

  return { yLow, yHigh };
}

/**
 * Evaluates a point on the 4-state tailored white button-up shirt torso surface:
 * - u in [0..1] starts at right front placket (u=0 -> a=0, front +Z), wraps around right side -> back (u=0.5) -> left side -> left front placket (u=1 -> a=2PI, front +Z)!
 * - v in [0..1] goes from hem (v=0) to collar/shoulder yoke (v=1).
 *
 * State stop-lines (matching Blueprint B):
 * - draped: buttoned down to skirt waist (y = 3.92), crisp open V-collar at y = 5.56..5.74
 * - hem_up: lower hem rolls cleanly upward to stop just above IMF (~4.96 front, ~4.66 back), exposing waist hollow & bra underband
 * - open: front plackets slide smoothly apart laterally & curl outward along bust/waist revealing cleavage AO, bra cups & IMF
 */
export interface ShirtWeights {
  hemUp: number; // 0..1
  open: number; // 0..1
}

export function evaluateShirtTorsoPoint(
  u: number,
  v: number,
  bustPreset: BustPresetId,
  weights: ShirtWeights,
  motion: UpperBodyMotion = {}
): Vec3Tuple {
  // u = 0 is right front center (+Z), u = 0.5 is center back (-Z), u = 1 is left front center (+Z)
  const sideSign = u < 0.5 ? 1 : -1;
  const distFromFront = Math.min(u, 1 - u); // 0 at front placket, 0.5 at back center
  const baseAngle = u * TAU; // 0 at +Z, PI at -Z

  // 1. Open-placket angular sweep: front panels glide smoothly outward around ribcage/bust
  const collarOpen = smooth(0.86, 1.0, v) * 0.068; // Crisp unbuttoned top collar V
  // Progressive button-unfasten profile: bottom & mid-chest part cleanly while shoulder yoke stays anchored
  const openEnvelope = (1 - smooth(0.86, 1.0, v)) * (0.48 + 0.52 * smooth(0.0, 0.45, 1 - v));
  const frontInfluence = Math.exp(-Math.pow(distFromFront / 0.24, 1.75));
  const angularPart =
    (collarOpen + weights.open * 0.46 * openEnvelope) * frontInfluence;

  const effAngle = clamp(baseAngle + sideSign * angularPart, 0.002, TAU - 0.002);
  const sinA = Math.sin(effAngle);
  const cosA = Math.cos(effAngle);
  const front = Math.max(0, cosA);

  // 2. Vertical stop-line mapping: draped spans 3.90..5.86; hem_up rolls lower edge up to ~4.96 (just above IMF!)
  const b = BUST_SHAPE_PRESETS[bustPreset];
  const hemStopFront = b.imfY + 0.115; // Half-finger above IMF so waist hollow & bra underband show cleanly!
  const hemStopBack = 4.62;
  const targetHemY = lerp(hemStopBack, hemStopFront, Math.pow(front, 0.75));
  const baseHemY = 3.91 - 0.048 * (1 - front) + 0.022 * Math.abs(sinA); // Crisp tailored curved shirttail hem
  const yLow = lerp(baseHemY, targetHemY, weights.hemUp);

  // Top neckline stays stitched to the collar stand all around shoulders & collarbones, dipping only at the crisp center-front V-notch
  const collarY = 5.92 - 0.16 * Math.pow(front, 6.0) * (1 - 0.25 * weights.open);
  const y = lerp(yLow, collarY, v);

  // Sample exact underlying upper-body surface so shirt never clips skin or bra!
  const body = upperTorsoSurfacePoint(y, sinA, cosA, bustPreset, motion);

  // Natural woven-cotton drape from bust apex down to waist when buttoned (prevents vacuum-sealed under-bust pinch!)
  let bodyZ = body.z;
  const buttoned = 1 - weights.open;
  if (buttoned > 0.01 && front > 0.05 && y > 4.38 && y < b.apexY + 0.04) {
    const apexSample = upperTorsoSurfacePoint(b.apexY - 0.02, sinA, cosA, bustPreset, motion);
    const waistSample = upperTorsoSurfacePoint(4.38, sinA, cosA, bustPreset, motion);
    const tHang = clamp((y - 4.38) / (b.apexY - 0.02 - 4.38), 0, 1);
    // Crisp slim-fit princess dart taper from bust apex into sculpted waist
    const drapedZ = lerp(waistSample.z, apexSample.z, Math.pow(tHang, 0.84));
    const hangBlend =
      buttoned *
      smooth(0.05, 0.55, front) *
      smooth(4.38, 4.62, y) *
      (1 - smooth(b.apexY - 0.08, b.apexY + 0.04, y));
    if (drapedZ > bodyZ) {
      bodyZ = lerp(bodyZ, drapedZ, hangBlend * 0.82);
    }
  }

  // Guaranteed outer clearance above skin (+0.044..0.068) & bra (+0.022+), sharper slim-fit waist cinch
  const waistEase = 0.016 * gauss(y, 4.40, 0.26); // Slim-fit waist darts hug the natural curve crisply
  const bustTent =
    0.042 *
    gauss(y, b.apexY - 0.04, 0.30) *
    Math.exp(-Math.pow(Math.abs(body.x) / 0.20, 2)) *
    front *
    buttoned; // Crisp cotton bridge across sternum cleavage when buttoned!

  // Hem-up rolled cuff thickness bulge right near v = 0..0.18
  const rollBulge =
    weights.hemUp *
    0.036 *
    Math.exp(-Math.pow((v - 0.07) / 0.09, 2)) *
    (0.65 + 0.35 * front);

  // Open placket soft lapel curl & gentle gravity sway outward
  const openFlare =
    weights.open *
    (0.056 * frontInfluence * (1 - smooth(0.82, 1.0, v)) +
      0.034 * Math.exp(-Math.pow(distFromFront / 0.09, 2)) * (1 - v));

  const upperCupEase =
    0.020 *
    gauss(y, b.apexY + 0.22, 0.22) *
    Math.exp(-Math.pow((Math.abs(body.x) - 0.28) / 0.26, 2)) *
    front *
    buttoned;

  const clearance = 0.048 + waistEase + bustTent + upperCupEase + rollBulge + openFlare;
  const rLen = Math.hypot(body.x, bodyZ) || 1;
  let px = body.x + (body.x / rLen) * clearance;
  let pz = bodyZ + (bodyZ / rLen) * clearance;

  // Extra subtle lateral drape on open front edges so the panels look like fluid cotton, not rigid boards
  if (weights.open > 0.01) {
    const edgeCurl = Math.exp(-Math.pow(distFromFront / 0.075, 2)) * (1 - smooth(0.85, 1.0, v));
    px += sideSign * 0.042 * weights.open * edgeCurl;
    pz += 0.018 * weights.open * edgeCurl;
  }

  return { x: px, y: body.y, z: pz };
}

/**
 * Evaluates centerline and radius along each natural anatomical arm (deltoid cap -> bicep ->
 * slightly bent elbow -> slender forearm -> delicate wrist at t=0.86, where sculpted palm & 5 fingers attach).
 * Graceful editorial poise with clean hip/skirt clearance (zero parenthesis bow, zero paddle tip).
 */
export function evaluateArmCenter(
  t: number,
  side: 1 | -1,
  shoulderTilt = 0.014
): { x: number; y: number; z: number; rx: number; rz: number } {
  const ct = clamp(t, 0, 1);
  // Natural anatomical arm length: acromion (y=5.74) -> elbow (y~4.42 at t=0.46) -> wrist (y~3.28 at t=0.86) -> finger base (y~2.90 at t=1.0)
  const shoulderY = SHOULDER_Y + side * shoulderTilt;
  const y = lerp(shoulderY, 2.94, ct);

  // Sleek natural silhouette: slender upper arm close to ribcage, soft outward glide at elbow/forearm clearing hip & pleated skirt
  const hipClear = Math.exp(-Math.pow((ct - 0.74) / 0.28, 2)) * 0.20;
  const wristRelax = 0.045 * smooth(0.75, 1.0, ct);
  const x = side * (0.76 + 0.11 * smooth(0.08, 0.48, ct) + hipClear + wristRelax);

  // Subtle anatomical S-curve: upper arm slightly back to elbow (t=0.46), forearm & hand poised gently forward
  const z =
    -0.055 -
    0.095 * Math.exp(-Math.pow((ct - 0.45) / 0.19, 2)) +
    0.22 * smooth(0.46, 0.94, ct);

  // Anatomical radius profile: rounded deltoid cap -> slender bicep -> subtle elbow pinch -> brachioradialis -> natural wrist
  const deltoid = 0.185 * Math.exp(-Math.pow((ct - 0.04) / 0.14, 2));
  const upperArm = 0.128 * (1 - 0.18 * smooth(0.16, 0.46, ct));
  const elbowNotch = -0.011 * Math.exp(-Math.pow((ct - 0.46) / 0.06, 2));
  const forearmMuscle = 0.028 * Math.exp(-Math.pow((ct - 0.57) / 0.14, 2));
  const forearmTaper = 1 - 0.26 * smooth(0.56, 0.88, ct);
  const wristNarrow = -0.008 * Math.exp(-Math.pow((ct - 0.86) / 0.07, 2));
  const rBase = Math.max(
    0.058,
    (upperArm + deltoid * 0.34 + elbowNotch + forearmMuscle) * forearmTaper + wristNarrow
  );

  // Forearm & wrist are gently elliptical (wider transversely along radius-ulna axis)
  const ulnaEllip = smooth(0.50, 0.86, ct);
  return {
    x,
    y,
    z,
    rx: rBase * (0.94 - 0.10 * ulnaEllip),
    rz: rBase * (1.05 + 0.08 * ulnaEllip),
  };
}

// ==================== ANATOMICAL 5-TOE FOOT & FOOTWEAR GROUNDING MATH ====================

export const STUDIO_FLOOR_Y = -0.25;
export const BAREFOOT_SOLE_LOCAL_Y = -0.118;
export const HEEL_OUTSOLE_LOCAL_Y = -0.248;

export interface AnatomicalToeSpec {
  id: 'hallux' | 'second' | 'third' | 'fourth' | 'fifth';
  /** Medial-to-lateral offset in foot local X for side=+1 (negated for side=-1; negative = medial hallux) */
  xOffset: number;
  baseZ: number;
  length: number;
  rx: number;
  ry: number;
  yaw: number;
  nailWidth: number;
  nailLength: number;
}

/**
 * 5 anatomically graduated toes from hallux (medial) to 5th toe (lateral),
 * following the natural metatarsal parabola and toe width proportions.
 */
export const ANATOMICAL_TOE_SPECS: readonly AnatomicalToeSpec[] = [
  {
    id: 'hallux',
    xOffset: -0.068,
    baseZ: 0.248,
    length: 0.098,
    rx: 0.0255,
    ry: 0.0205,
    yaw: 0.025,
    nailWidth: 0.031,
    nailLength: 0.032,
  },
  {
    id: 'second',
    xOffset: -0.023,
    baseZ: 0.256,
    length: 0.095,
    rx: 0.0172,
    ry: 0.0160,
    yaw: 0.008,
    nailWidth: 0.019,
    nailLength: 0.023,
  },
  {
    id: 'third',
    xOffset: 0.014,
    baseZ: 0.249,
    length: 0.083,
    rx: 0.0156,
    ry: 0.0148,
    yaw: -0.022,
    nailWidth: 0.017,
    nailLength: 0.020,
  },
  {
    id: 'fourth',
    xOffset: 0.047,
    baseZ: 0.235,
    length: 0.070,
    rx: 0.0144,
    ry: 0.0138,
    yaw: -0.052,
    nailWidth: 0.015,
    nailLength: 0.017,
  },
  {
    id: 'fifth',
    xOffset: 0.076,
    baseZ: 0.214,
    length: 0.054,
    rx: 0.0128,
    ry: 0.0122,
    yaw: -0.088,
    nailWidth: 0.013,
    nailLength: 0.014,
  },
];

/**
 * Computes the vertical Y offset applied to the figure's bodyGroup so both
 * barefoot soles (heelPitch=0) and stiletto outsoles (heelPitch=1) land dead-flush
 * on STUDIO_FLOOR_Y (-0.25) with zero floating or clipping.
 */
export function computeFootGroundOffsetY(heelPitch: number): number {
  const p = clamp(heelPitch, 0, 1);
  const lowestLocalY = lerp(BAREFOOT_SOLE_LOCAL_Y, HEEL_OUTSOLE_LOCAL_Y, p);
  return STUDIO_FLOOR_Y - lowestLocalY;
}

/**
 * Evaluates a continuous point on the sculpted anatomical foot (ankle collar -> malleoli & heel pad ->
 * sculpted medial plantar arch & dorsal instep -> forefoot metatarsal ball) in foot-local coordinates.
 * - u in [0..1] wraps around the foot circumference (a = 0 dorsal top +Y, a = PI plantar sole -Y,
 *   sinA > 0 lateral for side=+1, sinA < 0 medial for side=+1)
 * - v in [0..1] progresses from heel/ankle collar (v=0) to metatarsal toe-root line (v=1)
 * - heelPitch in [0..1]: 0 = flat barefoot floor contact, 1 = high-arched stiletto plantar-flexion
 */
export function evaluateFootSurfacePoint(
  u: number,
  v: number,
  side: 1 | -1,
  heelPitch: number
): Vec3Tuple {
  const p = clamp(heelPitch, 0, 1);
  const a = u * TAU;
  const sinA = Math.sin(a); // +1 lateral (for side=+1), -1 medial (for side=+1)
  const cosA = Math.cos(a); // +1 dorsal instep top, -1 plantar sole bottom
  const topMask = Math.max(0, cosA);
  const botMask = Math.max(0, -cosA);
  const medial = clamp(-sinA, 0, 1);
  const lateral = clamp(sinA, 0, 1);

  // Longitudinal Z progression from trim rounded heel (-0.112 barefoot / -0.096 heels) to metatarsal ball (+0.256 / +0.208)
  const zBack = lerp(-0.112, -0.096, p);
  const zFront = lerp(0.256, 0.208, p);
  const z = lerp(zBack, zFront, v);

  // Sole floor profile: flat barefoot at -0.118 with sculpted medial arch lift;
  // high-arched stiletto descending gracefully from heel (-0.096) to forefoot ball (-0.228)
  const barefootSole =
    BAREFOOT_SOLE_LOCAL_Y +
    0.032 * Math.exp(-Math.pow((v - 0.44) / 0.20, 2)) * (0.28 + 0.72 * medial);
  const heelSole =
    -0.096 -
    0.130 * smooth(0.14, 0.76, v) +
    0.022 * Math.exp(-Math.pow((v - 0.44) / 0.18, 2)) * (0.35 + 0.65 * medial);
  const soleY = lerp(barefootSole, heelSole, p);

  // Dorsal top contour: rises smoothly into the talus dome at v ~ 0.22..0.34 where the ankle enters,
  // then flows gracefully down the instep toward the metatarsal ball & closed stiletto vamp
  const ankleCollar =
    0.072 * Math.exp(-Math.pow((v - 0.26) / 0.16, 2)) +
    0.024 * (1 - smooth(0.0, 0.26, v));
  const instepHeightBare =
    0.088 * (1 - smooth(0.24, 0.88, v)) +
    0.044 * smooth(0.32, 0.92, v) * (1 - 0.22 * smooth(0.86, 1.0, v));
  const instepHeightHeel =
    0.068 * (1 - smooth(0.24, 0.82, v)) +
    0.028 * smooth(0.32, 0.90, v) * (1 - 0.28 * smooth(0.82, 1.0, v));
  const dorsalH =
    ankleCollar * (0.40 + 0.60 * topMask) +
    lerp(instepHeightBare, instepHeightHeel, p) +
    0.010 * Math.exp(-Math.pow((v - 0.48) / 0.16, 2)) * medial * topMask;

  // Anatomically proportioned foot width:
  // trim rounded heel (0.070) -> slender malleoli collar (0.086) -> sculpted midfoot waist (0.072) -> forefoot ball (0.092 barefoot, 0.072 heels)
  const heelZone = 0.072 * (1 - smooth(0.18, 0.44, v));
  const midZone = 0.073 * smooth(0.14, 0.42, v) * (1 - smooth(0.62, 0.88, v));
  const ballZone = 0.093 * smooth(0.56, 0.84, v);
  const heelTipPinch = Math.pow(smooth(0.0, 0.085, v), 0.55);
  const toeEndSoft = 1 - 0.10 * smooth(0.91, 1.0, v);
  const pitchNarrow = lerp(1.0, 0.77, p * smooth(0.32, 0.88, v));

  // Subtle medial/lateral ankle malleolus bony landmarks near v = 0.25
  const malleolus =
    (0.008 * medial * Math.exp(-Math.pow((v - 0.26) / 0.09, 2)) +
      0.006 * lateral * Math.exp(-Math.pow((v - 0.23) / 0.09, 2))) *
    (1 - botMask * 0.75);

  const halfW =
    Math.max(0.016, (heelZone + midZone + ballZone) * heelTipPinch * toeEndSoft * pitchNarrow) +
    malleolus;

  // Flatten plantar sole smoothly against ground while rounding dorsal arch
  const flatBot = Math.pow(botMask, 0.72);
  const topRound = Math.pow(topMask, 0.88);
  const midY = soleY + dorsalH * 0.42;
  const y = midY + topRound * (dorsalH * 0.58) - flatBot * (dorsalH * 0.42);

  // Heel rear cap rounds cleanly closed at v = 0
  const x = side * halfW * sinA;
  // Gentle anterior toe-root curve so medial hallux starts slightly forward of lateral pinky
  const zSkew = smooth(0.65, 1.0, v) * (-0.018 * lateral + 0.008 * medial);

  return { x, y, z: z + zSkew };
}

/**
 * Evaluates a toe's world-in-foot-group base transform for a given heelPitch [0..1].
 */
export function evaluateToePlacement(
  spec: AnatomicalToeSpec,
  side: 1 | -1,
  heelPitch: number
): { x: number; y: number; z: number; rx: number; ry: number; length: number; pitchX: number; yawY: number } {
  const p = clamp(heelPitch, 0, 1);
  const xScale = lerp(1.0, 0.74, p);
  const x = side * spec.xOffset * xScale;
  const z = lerp(spec.baseZ, spec.baseZ - 0.024, p);
  const y = lerp(BAREFOOT_SOLE_LOCAL_Y + spec.ry * 0.96, -0.214 + spec.ry * 0.42, p);
  const pitchX = lerp(0.04, 0.14, p);
  const yawY = side * spec.yaw * lerp(1.0, 0.55, p);
  return {
    x,
    y,
    z,
    rx: spec.rx * lerp(1.0, 0.86, p),
    ry: spec.ry * lerp(1.0, 0.86, p),
    length: spec.length * lerp(1.0, 0.84, p),
    pitchX,
    yawY,
  };
}




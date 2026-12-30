import * as THREE from 'three';

/**
 * Helper: parse a hex color directly into raw [0..1] display sRGB components
 * because custom ShaderMaterial writes directly to the sRGB framebuffer.
 */
export function makeSrgbColor(hex: string): THREE.Color {
  return setSrgbColor(new THREE.Color(), hex);
}

export function setSrgbColor(target: THREE.Color, hex: string): THREE.Color {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return target;
  const n = parseInt(clean, 16);
  return target.setRGB(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const SHADER_COMMON = /* glsl */ `
uniform float uInspectionLight;
uniform float uPerineumMacro;
uniform vec3 uKeyTint;
uniform vec3 uAmbientTint;
uniform sampler2D uEdgeTexture;

varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

const float TAU = 6.28318530718;

float filteredCos(float phase) {
  float fw = fwidth(phase);
  return cos(phase * TAU) * exp(-3.2 * fw * fw);
}

float hash21(vec2 p) {
  p = fract(p * vec2(0.1031, 0.11369));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float gaussianBell(float x, float c, float r) {
  float t = (x - c) / r;
  return exp(-t * t);
}

vec3 keyLightDir() {
  vec3 studioKey = normalize(mix(vec3(0.46, 0.68, 0.66), vec3(0.28, 0.56, 0.80), uInspectionLight));
  // 30-deg side-top grazing studio key across thigh root & gluteal fold for macro perineum close-ups
  vec3 macroKey = normalize(vec3(0.56, 0.48, -0.68));
  return normalize(mix(studioKey, macroKey, uPerineumMacro));
}

vec3 fillLightDir() {
  vec3 studioFill = normalize(vec3(-0.74, 0.34, 0.52));
  vec3 macroFill = normalize(vec3(-0.58, 0.28, -0.76));
  return normalize(mix(studioFill, macroFill, uPerineumMacro));
}

vec3 rimLightDir() {
  vec3 studioRim = normalize(vec3(-0.42, 0.44, -0.82));
  vec3 macroRim = normalize(vec3(-0.72, 0.58, 0.38));
  return normalize(mix(studioRim, macroRim, uPerineumMacro));
}

// Dynamic 1D skirt hem ambient occlusion sampled by azimuth around body center
float hemOcclusion(vec3 p) {
  float ang = atan(p.x, p.z + 0.048);
  float u = fract(ang / TAU + 0.5);
  vec4 e = texture2D(uEdgeTexture, vec2(u, 0.5));
  if (e.b > 0.5) return 1.0;
  // e.r encodes hem Y in [1.6..4.2], e.g encodes hem radial reach [0.4..1.5]
  float hemY = 1.6 + e.r * 2.6;
  float hemRad = 0.4 + e.g * 1.1;
  float below = hemY - p.y;
  float r = length(vec2(p.x, p.z + 0.048));
  float air = clamp((hemRad - r) / 0.42, 0.0, 1.0);
  float penumbra = 0.16 + 0.22 * air;
  float lower = 0.52 + 0.48 * smoothstep(-0.08, 0.42 + penumbra, below);
  float upper = 0.46 + 0.14 * air + 0.38 * smoothstep(-penumbra, 0.26 + penumbra, below);
  return mix(lower, min(1.0, upper), smoothstep(2.48, 3.05, p.y));
}
`;

export const BASE_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vLocal = position;
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const STOCKING_VERTEX_SHADER = /* glsl */ `
attribute float stretch;
attribute vec3 restWale;

varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vStretch;
varying vec3 vYarnAxis;

void main() {
  vLocal = position;
  vUv = uv;
  vStretch = stretch;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vYarnAxis = normalize(mat3(modelMatrix) * restWale);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const SKIRT_VERTEX_SHADER = /* glsl */ `
attribute float pleatDepth;

varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vPleatDepth;

void main() {
  vLocal = position;
  vUv = uv;
  vPleatDepth = pleatDepth;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKIN_FRAGMENT_SHADER = /* glsl */ `
${SHADER_COMMON}

uniform sampler2D uDermis;
uniform sampler2D uGrain;
uniform sampler2D uIntegrity;
uniform float uHasStocking;
uniform float uStockingDensity;
uniform vec3 uSkinBaseColor;
uniform float uSkinRoughBias;
uniform float uMannequinMode;
uniform float uSide;
uniform float uIsTorso;
uniform float uIsFoot;
uniform float uBriefsCoverage;
uniform float uBriefsMode;
uniform float uBriefsPeel;
uniform float uPerineumPress;
uniform float uPerineumRecovery;
uniform float uPerineumSheen;
uniform float uCleftSpread;
uniform float uBraMode;
uniform float uBraTraceFade;
uniform float uBustImfY;
uniform float uBustCleavageGap;
uniform float uShirtOpen;
uniform float uShirtHemUp;
uniform float uShirtVisible;

float ggxSkinSpec(vec3 N, vec3 V, vec3 L, float rough) {
  vec3 H = normalize(V + L);
  float nh = max(dot(N, H), 0.0);
  float nv = max(dot(N, V), 0.001);
  float nl = max(dot(N, L), 0.0);
  float vh = max(dot(V, H), 0.0);
  float a = max(0.08, rough * rough);
  float a2 = a * a;
  float denom = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159265 * denom * denom + 1e-5);
  float k = (rough + 1.0);
  k = (k * k) / 8.0;
  float G = (nv / (nv * (1.0 - k) + k)) * (nl / (nl * (1.0 - k) + k));
  float F = 0.031 + 0.969 * pow(1.0 - vh, 5.0);
  return (D * G * F) / (4.0 * nv * nl + 0.002) * nl;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 camVec = cameraPosition - vWorldPos;
  float camDist = length(camVec);
  vec3 V = camVec / max(0.001, camDist);
  if (!gl_FrontFacing) N = -N;

  // Tangent basis along circumference & vertical axis
  vec3 upRef = abs(N.y) < 0.96 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(upRef, N));
  vec3 B = normalize(cross(N, T));

  // Distance-attenuated fine dermis pores: crisp at macro/foot/upper close-up, silky at full-body distance
  float closeDetail = 1.0 - smoothstep(2.4, 8.2, camDist);
  float headSmooth = 1.0 - 0.34 * smoothstep(6.24, 6.46, vLocal.y);
  vec2 skinUv = uIsFoot > 0.5
    ? vec2(vUv.x * 1.15 + (uSide < 0.0 ? 0.29 : 0.0), vUv.y * 1.05)
    : uIsTorso > 0.5
      ? vec2(vUv.x * 2.25, vLocal.y * 0.74)
      : vec2(vUv.x * 1.50 + (uSide < 0.0 ? 0.37 : 0.0), vLocal.y * 0.56);
  vec3 derm = texture2D(uDermis, skinUv * 1.9).rgb;
  vec3 dermFine = texture2D(uDermis, skinUv * 4.4 + vec2(0.19, 0.43)).rgb;
  vec3 grainS = texture2D(uGrain, skinUv * 12.5).rgb;
  vec3 fineGrain = texture2D(uGrain, skinUv * 29.0 + vec2(0.31, 0.17)).rgb;

  float perfusion = (derm.r - 0.5) * 0.74 + (dermFine.r - 0.5) * 0.26;
  float pigment = (derm.g - 0.5) * 0.72 + (dermFine.g - 0.5) * 0.28;
  float follicle = clamp(derm.b * 0.72 + dermFine.b * (0.42 + 0.32 * closeDetail), 0.0, 1.0);
  float creaseH = mix(grainS.r, fineGrain.r, 0.38 + 0.28 * closeDetail);

  float skinDetailAmt = (1.0 - uMannequinMode * 0.88) * headSmooth;
  vec2 slope = ((grainS.gb - 0.5) * 0.74 + (fineGrain.gb - 0.5) * (0.38 + 0.36 * closeDetail)) * (0.145 + 0.055 * closeDetail) * skinDetailAmt;
  vec3 Ns = normalize(N + T * slope.x + B * slope.y);

  // Base skin albedo with vascular warmth, subtle cool/warm undertone mottling, and fine pore/follicle stipple
  vec3 baseCol = uSkinBaseColor;
  baseCol += vec3(0.058, -0.011, -0.020) * perfusion * skinDetailAmt;
  baseCol += vec3(-0.024, -0.022, -0.012) * pigment * skinDetailAmt;
  baseCol *= 1.0 - follicle * (0.044 + 0.028 * closeDetail) * skinDetailAmt;
  baseCol *= 0.972 + 0.042 * creaseH * skinDetailAmt;

  float patellaBlush = 0.0;
  float shinSheen = 0.0;
  float kneeHollow = 0.0;
  float innerAO = 1.0;
  float thinSkinWarmth = 0.0;
  float dewyMidlineMask = 0.0;

  if (uIsFoot > 0.5) {
    // Sculpted anatomical foot & 5-toe studio skin gradients:
    // Warm rosy heel pad, plantar arch edge & toe tips; cool satin sheen along dorsal instep tendons
    float toeTipWarm = smoothstep(0.16, 0.34, vLocal.z) * skinDetailAmt;
    float heelPadWarm = smoothstep(-0.06, -0.14, vLocal.z) * smoothstep(-0.06, -0.20, vLocal.y) * skinDetailAmt;
    float archEdge = smoothstep(-0.06, -0.16, vLocal.y) * (1.0 - smoothstep(0.02, 0.09, abs(vLocal.x))) * skinDetailAmt;
    float instepCool = smoothstep(0.25, 0.90, N.y) * smoothstep(-0.04, 0.22, vLocal.z) * skinDetailAmt;
    baseCol += vec3(0.046, -0.012, -0.012) * (toeTipWarm * 0.72 + heelPadWarm * 0.65 + archEdge * 0.45);
    baseCol += vec3(-0.008, 0.004, 0.012) * instepCool;
    // Soft underside floor contact & inter-toe ambient occlusion
    float soleShadow = smoothstep(0.15, -0.78, N.y);
    innerAO *= (1.0 - 0.24 * soleShadow);
    thinSkinWarmth = (toeTipWarm * 0.55 + archEdge * 0.42);
    shinSheen = instepCool * 0.65;
  } else if (uIsTorso < 0.5) {
    float jointY = uSide < 0.0 ? 1.59 : 1.63;
    float frontFace = smoothstep(-0.1, 0.75, N.z);
    patellaBlush = gaussianBell(vLocal.y, jointY, 0.22) * frontFace * skinDetailAmt;
    baseCol += vec3(0.048, -0.009, -0.006) * patellaBlush;

    // Subtle cool satin sheen along anterior tibia/shin bone & warm rosy blush at ankle malleoli
    float shinMask = smoothstep(0.26, 0.52, vLocal.y) * (1.0 - smoothstep(1.22, 1.48, vLocal.y)) * smoothstep(0.45, 0.92, N.z);
    shinSheen = shinMask * skinDetailAmt;
    baseCol += vec3(-0.008, 0.003, 0.010) * shinSheen;

    float ankleWarm = gaussianBell(vLocal.y, 0.16, 0.22) * skinDetailAmt;
    baseCol += vec3(0.036, -0.008, -0.006) * ankleWarm;

    // Subtle warm-to-cool vertical leg tone gradient (warmer inner thigh/knee, slightly cooler lateral calf)
    float lateralCool = smoothstep(0.22, 0.86, N.x * uSide) * smoothstep(0.35, 2.2, vLocal.y) * skinDetailAmt;
    baseCol += vec3(-0.010, 0.002, 0.010) * lateralCool;

    // Inner-thigh proximity ambient occlusion
    float inward = smoothstep(-0.12, 0.88, -N.x * uSide);
    float nearCenter = 1.0 - smoothstep(0.02, 0.26, abs(vLocal.x));
    innerAO = 1.0 - 0.30 * inward * nearCenter * smoothstep(1.35, 3.25, vLocal.y);
    // Warm inner-thigh capillary glow
    baseCol += vec3(0.026, -0.006, -0.008) * inward * nearCenter * smoothstep(1.75, 3.15, vLocal.y) * skinDetailAmt;

    // Subtle knee lateral hollow & popliteal crease darkening
    kneeHollow = gaussianBell(vLocal.y, jointY - 0.09, 0.12) * (1.0 - frontFace * 0.7) * 0.07;
    innerAO *= (1.0 - kneeHollow);

    // Gluteal sub-fold shadow & sculpted cheek contour
    float backFace = smoothstep(0.14, 0.72, -N.z);
    float gluteFold = backFace * gaussianBell(vLocal.y, 3.04, 0.115) * smoothstep(0.05, 0.24, abs(vLocal.x));
    innerAO *= (1.0 - 0.24 * gluteFold);

    // Volumetric posterior natal cleft AO + thin-skin inner-cheek warmth
    if (vLocal.y > 3.02 && vLocal.y < 3.92 && vLocal.z < -0.04) {
      float ax = abs(vLocal.x);
      float cleftBandY = smoothstep(3.04, 3.20, vLocal.y) * (1.0 - smoothstep(3.70, 3.90, vLocal.y));
      float floorWidth = 0.054 + 0.036 * uCleftSpread;
      float floorCore = exp(-pow(ax / floorWidth, 2.2));
      float wallZone = exp(-pow(ax / (0.145 + 0.055 * uCleftSpread), 1.8));
      float spreadLift = 1.0 - 0.24 * uCleftSpread;
      float cleftDark = (0.48 * floorCore + 0.22 * wallZone) * cleftBandY * spreadLift * smoothstep(-0.06, -0.35, vLocal.z);
      innerAO *= (1.0 - clamp(cleftDark, 0.0, 0.60));
      thinSkinWarmth = wallZone * cleftBandY * (0.65 + 0.35 * uCleftSpread) * (1.0 - uMannequinMode);
      baseCol += vec3(0.054, -0.014, -0.018) * thinSkinWarmth;
    }

    // Zoned continuous closed perineum shading (y = 2.96..3.26, aperture = 0):
    // - Closed anterior midline crease + warm vascular scatter
    // - Firm perineal body plateau (light catches subtly, stops cleanly)
    // - Closed posterior perianal radial micro-folds (soft texture + AO, NEVER a black hole!)
    if (vLocal.y > 2.96 && vLocal.y < 3.28 && abs(vLocal.x) < 0.24) {
      float ax = abs(vLocal.x);
      float periBand = smoothstep(2.97, 3.06, vLocal.y) * (1.0 - smoothstep(3.21, 3.28, vLocal.y));
      float midNarrow = exp(-pow(ax / 0.034, 2.2)) * periBand;
      float periZone = exp(-pow(ax / 0.11, 1.9)) * periBand;

      // Subtle closed radial micro-fold texture around posterior perineal-body junction
      vec2 radP = vec2(vLocal.x, (vLocal.y - 3.165) * 1.35);
      float radDist = length(radP);
      float radAng = atan(radP.y, radP.x);
      float radialFolds = (0.5 + 0.5 * cos(radAng * 12.0 + valueNoise(radP * 26.0) * 1.6)) *
        exp(-pow((radDist - 0.036) / 0.032, 2.0)) *
        smoothstep(-0.04, -0.24, vLocal.z) *
        (1.0 - uMannequinMode);
      innerAO *= (1.0 - 0.26 * midNarrow - 0.12 * radialFolds);

      // Warm thin-skin vascular tone + gentle ischemic-to-warm recovery when briefs leave
      float periWarm = periZone * (0.45 + 0.35 * (1.0 - uPerineumPress)) * (1.0 - uMannequinMode);
      baseCol += vec3(0.046, -0.015, -0.017) * periWarm;
      baseCol += vec3(0.022, -0.008, -0.010) * midNarrow * (1.0 - uMannequinMode);
      // Narrow midline floor mask for optional dewy sheen (strictly localized to midline!)
      dewyMidlineMask = exp(-pow(ax / 0.028, 2.2)) * periBand * smoothstep(2.98, 3.14, vLocal.y) * (1.0 - uMannequinMode);
    }
  } else {
    float frontFace = smoothstep(0.05, 0.78, N.z);
    float backFace = smoothstep(0.05, 0.78, -N.z);
    float ax = abs(vLocal.x);

    // Navel subtle dimple
    float navel = gaussianBell(vLocal.x, 0.0, 0.046) * gaussianBell(vLocal.y, 4.185, 0.06) * frontFace;
    innerAO *= (1.0 - 0.26 * navel);

    // Sternum cleavage valley AO (strictly darker than surrounding lighted bust domes)
    float cleavBandY = smoothstep(uBustImfY + 0.02, uBustImfY + 0.16, vLocal.y) * (1.0 - smoothstep(5.32, 5.52, vLocal.y));
    float cleavFloor = exp(-pow(ax / max(0.055, uBustCleavageGap * 1.38), 2.1)) * cleavBandY * frontFace;
    innerAO *= (1.0 - 0.46 * cleavFloor);
    baseCol += vec3(0.036, -0.010, -0.012) * cleavFloor * (1.0 - uMannequinMode);

    // Inframammary fold (IMF) shadow + smoothly fading bra underband compression trace
    float imfSpan = smoothstep(0.05, 0.18, ax) * (1.0 - smoothstep(0.38, 0.54, ax));
    float imfCrease = gaussianBell(vLocal.y, uBustImfY - 0.008, 0.036) * imfSpan * frontFace;
    innerAO *= (1.0 - 0.36 * imfCrease);
    float bandMemory = uBraTraceFade * (1.0 - uMannequinMode);
    float underbandTrace = gaussianBell(vLocal.y, uBustImfY - 0.022, 0.026) * (0.65 * frontFace + 0.55 * backFace);
    innerAO *= (1.0 - 0.14 * underbandTrace * bandMemory);
    baseCol += vec3(0.046, -0.014, -0.016) * underbandTrace * bandMemory;

    // Subtle shoulder-strap compression memory trace over clavicle/deltoid (fades smoothly over 1-2s on bra off!)
    if (vLocal.y > 5.34 && vLocal.y < 5.84 && uMannequinMode < 0.5) {
      float strapTrackX = 0.385 + 0.055 * smoothstep(5.36, 5.76, vLocal.y);
      float strapLine = exp(-pow((ax - strapTrackX) / 0.022, 2.0)) * smoothstep(5.34, 5.46, vLocal.y) * (1.0 - smoothstep(5.75, 5.84, vLocal.y));
      float strapVis = (uBraMode > 0.5 ? 0.95 : 0.35) * uBraTraceFade;
      innerAO *= (1.0 - 0.11 * strapLine * strapVis);
      baseCol += vec3(0.044, -0.013, -0.015) * strapLine * strapVis;
    }

    // Anterior axillary fold subtle shadow + clavicle shelf, suprasternal notch & supraclavicular hollows
    if (vLocal.y > 5.36 && vLocal.y < 6.08) {
      float axilAO = gaussianBell(vLocal.y, 5.48 + 0.18 * smoothstep(0.44, 0.68, ax), 0.065) *
        smoothstep(0.44, 0.58, ax) * (1.0 - smoothstep(0.68, 0.78, ax)) * frontFace;
      innerAO *= (1.0 - 0.16 * axilAO);

      float clavY = 5.718 + 0.088 * smoothstep(0.075, 0.64, ax);
      float clavHollow = gaussianBell(vLocal.y, clavY + 0.064, 0.044) * smoothstep(0.10, 0.22, ax) * (1.0 - smoothstep(0.48, 0.66, ax)) * frontFace;
      float sternalNotch = gaussianBell(vLocal.x, 0.0, 0.066) * gaussianBell(vLocal.y, 5.71, 0.048) * frontFace;
      innerAO *= (1.0 - 0.28 * clavHollow - 0.32 * sternalNotch);
      float clavBlush = gaussianBell(vLocal.y, clavY, 0.036) * smoothstep(0.07, 0.20, ax) * (1.0 - smoothstep(0.52, 0.72, ax)) * frontFace * skinDetailAmt;
      float shoulderWarm = gaussianBell(vLocal.y, 5.72, 0.18) * smoothstep(0.46, 0.76, ax) * skinDetailAmt;
      baseCol += vec3(0.036, -0.005, -0.006) * clavBlush;
      baseCol += vec3(0.024, -0.006, -0.008) * shoulderWarm;
      // Subtle cool neck-side highlight transition
      float neckSide = smoothstep(5.84, 6.18, vLocal.y) * smoothstep(0.04, 0.16, ax) * skinDetailAmt;
      baseCol += vec3(-0.008, 0.002, 0.010) * neckSide;
      thinSkinWarmth += (clavBlush * 0.45 + shoulderWarm * 0.32);
    }

    // Posterior dorsal spine groove AO, medial scapular hollow & sacral dimples
    if (backFace > 0.05 && vLocal.y < 5.95) {
      float spineAO = exp(-pow(ax / 0.066, 2.0)) * smoothstep(3.86, 4.15, vLocal.y) * (1.0 - smoothstep(5.65, 5.90, vLocal.y)) * backFace;
      float scapHollow = gaussianBell(ax, 0.15, 0.068) * gaussianBell(vLocal.y, 5.42, 0.22) * backFace;
      float dimples = gaussianBell(ax, 0.145, 0.048) * gaussianBell(vLocal.y, 3.88, 0.065) * backFace;
      innerAO *= (1.0 - 0.24 * spineAO - 0.12 * scapHollow - 0.18 * dimples);
    }

    // Soft neck-under-chin editorial shadow & sculpted facial plane warmth (lip/cheek blush, brow & nostril soft AO)
    float underChin = smoothstep(6.18, 6.32, vLocal.y) * (1.0 - smoothstep(6.34, 6.46, vLocal.y)) * frontFace;
    innerAO *= (1.0 - 0.24 * underChin);
    if (vLocal.y > 6.26 && frontFace > 0.1 && uMannequinMode < 0.5) {
      // Subtle editorial cheekbone warmth & sculpted natural rose-nude lip plane
      float cheekGlow = gaussianBell(ax, 0.125, 0.058) * gaussianBell(vLocal.y, 6.56, 0.055) * frontFace;
      float lipZone = gaussianBell(ax, 0.0, 0.058) * gaussianBell(vLocal.y, 6.42, 0.022) * frontFace;
      float orbitalSoft = gaussianBell(ax, 0.088, 0.046) * gaussianBell(vLocal.y, 6.66, 0.032) * frontFace;
      innerAO *= (1.0 - 0.14 * orbitalSoft);
      baseCol += vec3(0.034, -0.008, -0.006) * cheekGlow;
      baseCol += vec3(0.062, -0.036, -0.028) * lipZone;
    }
  }

  // Dynamic elastic compression indentation & vascular recovery trace along briefs waistband & active leg-opening
  if (vLocal.y > 3.00 && vLocal.y < 3.92 && uMannequinMode < 0.5) {
    float pAng = atan(vLocal.x, vLocal.z + 0.048);
    float sA = sin(pAng);
    float cA = cos(pAng);
    float ax = abs(sA);
    float fr = max(0.0, cA);
    float bk = max(0.0, -cA);
    float hipArch = pow(ax, 1.28) * 0.40;
    float frontDip = -0.025 * fr * fr;
    float lowFull = 3.16 + hipArch + frontDip + 0.065 * bk * sin(ax * 3.14159265) - 0.038 * bk * exp(-pow(ax / 0.22, 2.0));
    float lowHigh = 3.15 + hipArch + frontDip + bk * (0.24 * sin(ax * 3.14159265) + 0.075 * pow(ax, 0.85)) - 0.03 * bk * exp(-pow(ax / 0.14, 2.0));
    float bLow = mix(lowFull, lowHigh, uBriefsCoverage);
    float bHigh = 3.83 - 0.12 * fr * fr * (1.0 - 0.55 * ax) - 0.028 * bk * exp(-pow(ax / 0.26, 2.0));

    // Trace stays visible while worn and lingers smoothly via uPerineumRecovery (1-2s vascular rebound) after peel/off
    float traceVis = clamp(max(uPerineumPress, uPerineumRecovery * 0.92), 0.0, 1.0);
    float floorSoften = 1.0 - 0.52 * bk * exp(-pow(ax / 0.14, 2.0));
    float lowTrace = exp(-pow((vLocal.y - (bLow - 0.018)) / 0.026, 2.0)) * floorSoften;
    float highTrace = exp(-pow((vLocal.y - (bHigh + 0.015)) / 0.024, 2.0)) * floorSoften;
    float briefsMark = clamp(lowTrace * 0.88 + highTrace * 0.76, 0.0, 1.0) * traceVis;
    innerAO *= (1.0 - 0.15 * briefsMark);
    // Freshly released trace shows subtle warm vascular blush
    baseCol += vec3(0.052, -0.016, -0.018) * briefsMark * (0.75 + 0.45 * uPerineumRecovery);
  }

  // Dynamic skirt hem shadow + soft shirt-edge penumbra on exposed upper torso
  float hemAO = uIsFoot > 0.5
    ? 1.0
    : uIsTorso > 0.5
      ? smoothstep(3.86, 4.08, vLocal.y) * 0.22 + 0.78
      : hemOcclusion(vLocal);
  if (uIsTorso > 0.5 && uShirtVisible > 0.5 && vLocal.y < 5.76) {
    float frontFace = max(0.0, N.z);
    float openExpose = uShirtOpen * exp(-pow(abs(vLocal.x) / 0.34, 1.6)) * frontFace;
    float hemExpose = uShirtHemUp * (1.0 - smoothstep(uBustImfY + 0.02, uBustImfY + 0.14, vLocal.y));
    float exposed = clamp(max(openExpose, hemExpose), 0.0, 1.0);
    float shirtPenumbra = mix(0.86, 1.0, exposed);
    hemAO *= mix(1.0, shirtPenumbra, smoothstep(3.96, 4.18, vLocal.y));
  }

  // Subtle shadow & warm compression-release flush cast on skin right at torn stocking edges
  float stockShadow = 1.0;
  float edgeBlush = 0.0;
  if (uHasStocking > 0.5 && uIsTorso < 0.5 && uIsFoot < 0.5) {
    vec2 ts = vec2(1.0 / 1024.0, 1.0 / 1536.0);
    float c0 = texture2D(uIntegrity, vUv).g;
    float cOff = texture2D(uIntegrity, vUv + vec2(-ts.x * 2.8, ts.y * 2.8)).g;
    float cRing = texture2D(uIntegrity, vUv + vec2(ts.x * 3.6, -ts.y * 3.6)).g;
    float edgeShadow = max(0.0, cOff - c0);
    stockShadow = 1.0 - edgeShadow * 0.32 * clamp(uStockingDensity, 0.22, 1.0);
    edgeBlush = clamp((max(cOff, cRing) - c0) * 1.65, 0.0, 1.0) * (1.0 - uMannequinMode);
    baseCol += vec3(0.056, -0.016, -0.018) * edgeBlush;
  }

  float ao = innerAO * hemAO * stockShadow;

  // 3-point studio lighting + subsurface wrap scatter (adapts automatically in macro perineum views)
  vec3 Lkey = keyLightDir();
  vec3 Lfill = fillLightDir();
  vec3 Lrim = rimLightDir();

  float nlKey = dot(Ns, Lkey);
  float diffKey = max(nlKey, 0.0);
  float wrapKey = clamp((nlKey + 0.46) / 1.46, 0.0, 1.0);
  float sssBand = pow(clamp(1.0 - abs(nlKey - 0.06), 0.0, 1.0), 2.15) * smoothstep(-0.48, 0.28, nlKey);
  vec3 sssTint = vec3(0.28, 0.088, 0.052) * (1.0 - uMannequinMode);

  float diffFill = max(dot(Ns, Lfill), 0.0);
  float diffRim = max(dot(Ns, Lrim), 0.0);
  // In perineum macro mode, rim light stops on the gluteal fold / thigh contour instead of blasting the midline
  float macroRimMask = mix(1.0, smoothstep(0.06, 0.24, abs(vLocal.x)), uPerineumMacro);
  float fresnelRim = pow(1.0 - max(dot(Ns, V), 0.0), 3.1) * macroRimMask;

  // Dual-lobe GGX skin specular with micro-pore & crease roughness modulation
  float dewyAmt = uPerineumSheen * dewyMidlineMask;
  float microRoughMod = (0.5 - creaseH) * 0.065 * skinDetailAmt + follicle * 0.04 * skinDetailAmt;
  float roughBroad = clamp(0.45 + uSkinRoughBias + microRoughMod - 0.05 * patellaBlush - 0.05 * shinSheen - 0.04 * thinSkinWarmth - 0.14 * dewyAmt, 0.19, 0.78);
  float roughTight = clamp(0.22 + uSkinRoughBias * 0.65 + microRoughMod * 0.6 - 0.03 * shinSheen - 0.11 * dewyAmt, 0.10, 0.55);
  float specKey =
    ggxSkinSpec(Ns, V, Lkey, roughBroad) * 0.58 +
    ggxSkinSpec(Ns, V, Lkey, roughTight) * (0.42 * skinDetailAmt + 0.62 * dewyAmt);
  float specFill = ggxSkinSpec(Ns, V, Lfill, roughBroad + 0.1) * 0.22;
  float specRim = ggxSkinSpec(Ns, V, Lrim, 0.34) * 0.42 * macroRimMask;

  // Ambient studio bounce (softer fill lift in macro mode to keep folds readable)
  vec3 amb = mix(vec3(0.24, 0.20, 0.19), vec3(0.36, 0.34, 0.35), Ns.y * 0.5 + 0.5) * uAmbientTint;
  float fillWeight = mix(0.24, 0.32, uPerineumMacro);

  vec3 lit = baseCol * (
    amb * (0.82 + 0.18 * ao) +
    uKeyTint * (diffKey * 0.68 + wrapKey * 0.15) * ao +
    vec3(0.68, 0.76, 0.88) * diffFill * fillWeight * ao +
    vec3(0.96, 0.90, 0.86) * diffRim * 0.42 * macroRimMask * ao
  );

  // Subsurface scattering warmth + soft translucent terminator glow
  lit += baseCol * sssTint * (sssBand * 0.94 + thinSkinWarmth * 0.38) * (0.38 + 0.62 * ao);

  // Specular highlights (restrained in macro mode except optional narrow dewy midline)
  vec3 specCol = mix(vec3(1.0, 0.96, 0.93), vec3(0.95, 0.95, 0.96), uMannequinMode);
  float macroSpecDamp = mix(1.0, 0.76, uPerineumMacro * (1.0 - dewyAmt));
  lit += specCol * uKeyTint * specKey * (0.88 - 0.42 * uMannequinMode) * macroSpecDamp * ao;
  lit += vec3(0.84, 0.90, 0.98) * specFill * 0.72 * ao;
  lit += mix(vec3(1.0, 0.91, 0.83), vec3(0.88, 0.92, 0.98), uInspectionLight) * (
    specRim * 0.52 + fresnelRim * (0.12 + 0.16 * diffRim) * (1.0 - 0.35 * uMannequinMode)
  ) * ao;

  // Half-stop macro exposure control prevents waxy overexposure in close-ups
  lit *= mix(1.0, 0.84, uPerineumMacro);

  // Gentle soft-knee studio tone curve in sRGB space
  lit = lit / (1.0 + 0.16 * max(lit.r, max(lit.g, lit.b)));
  lit = clamp(lit, 0.0, 1.0);
  gl_FragColor = vec4(lit, 1.0);
}
`;

const STOCKING_FRAGMENT_SHADER = /* glsl */ `
${SHADER_COMMON}

uniform sampler2D uIntegrity;
uniform sampler2D uPatternMap;
uniform vec3 uBaseColor;
uniform vec3 uSheenColor;
uniform vec3 uCustomTint;
uniform float uCustomTintMix;
uniform float uColorMode;   // 0 = dark/black, 1 = white silk, 2 = nude sheer
uniform float uPatternMode; // 0 = plain, 1 = fishnet_wide, 2 = fishnet_fine, 3 = floral_lace, 4 = garter_lace, 5 = polka, 6 = seam
uniform float uDenier;
uniform float uGlossBoost;
uniform float uGlossMultiplier;
uniform float uThighTopY;
uniform float uSide;

varying float vStretch;
varying vec3 vYarnAxis;

// Cylindrical anisotropic strip reflection along knit yarn axes (wale & course)
float stripReflection(vec3 L, vec3 V, vec3 axis, float width) {
  vec3 H = normalize(L + V);
  float ha = dot(H, axis);
  return exp(-(ha * ha) / max(0.004, width * width));
}

// Micro-knit yarn loop shimmer (resolves smoothly with fwidth AA as user zooms in)
float knitMicro(vec2 uv, float stretch) {
  float wales = uv.x * 185.0;
  float courses = uv.y * 520.0;
  float waleRib = 0.5 + 0.5 * filteredCos(wales);
  float courseLoop = 0.5 + 0.5 * filteredCos(courses + 0.35 * sin(wales * TAU));
  float slub = valueNoise(vec2(wales * 0.18, courses * 0.06)) - 0.5;
  float stretchOpen = clamp(stretch * 0.9, 0.0, 0.85);
  return (waleRib * 0.58 + courseLoop * 0.42) * (1.0 - 0.25 * stretchOpen) + slub * 0.14;
}

void main() {
  // Thigh-high stay-up cutoff for garter_lace
  float cuffMask = 0.0;
  float garterStrap = 0.0;
  if (uPatternMode > 3.5 && uPatternMode < 4.5) {
    float scallop = 0.022 * sin(vUv.x * TAU * 18.0);
    float topLine = uThighTopY + scallop;
    // Narrow front & back garter straps rising smoothly from the lace cuff into the skirt
    float frontStrap = smoothstep(0.028, 0.012, abs(fract(vUv.x + 0.5) - 0.5));
    float backStrap = smoothstep(0.028, 0.012, abs(fract(vUv.x) - 0.5));
    float strapZone = smoothstep(topLine - 0.03, topLine + 0.02, vLocal.y) * (1.0 - smoothstep(3.52, 3.60, vLocal.y));
    garterStrap = max(frontStrap, backStrap) * strapZone;

    if (vLocal.y > topLine && garterStrap < 0.15) {
      discard;
    }
    cuffMask = smoothstep(topLine - 0.24, topLine - 0.18, vLocal.y) * (1.0 - smoothstep(topLine - 0.01, topLine + 0.015, vLocal.y));
  }

  // Sample 1024x1536 high-res tear integrity map:
  // R = intact density (0 = open hole, 0.2..0.7 = ladder run, 1 = intact)
  // G = structural fabric mask (0 = torn hole, 1 = continuous fabric including ladder runs)
  // B = frayed fibers / loose thread halo
  vec3 dmg = texture2D(uIntegrity, vUv).rgb;
  float intact = dmg.r;
  float solidMask = dmg.g;
  float fray = dmg.b;

  if (intact < 0.02 && fray < 0.04 && garterStrap < 0.2) {
    discard;
  }

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (!gl_FrontFacing) N = -N;

  // Orthonormal yarn frame: W = wale (vertical along leg), T = course (circumferential)
  vec3 W = normalize(vYarnAxis - N * dot(vYarnAxis, N) + vec3(0.0, 1e-4, 0.0));
  vec3 T = normalize(cross(N, W));

  // Real-time 3D lit curled torn lip from neighboring integrity pixels (WebGL1/2 compatible)
  vec2 texel = vec2(1.0 / 1024.0, 1.0 / 1536.0);
  float cutL = texture2D(uIntegrity, vUv - vec2(texel.x * 2.2, 0.0)).g;
  float cutR = texture2D(uIntegrity, vUv + vec2(texel.x * 2.2, 0.0)).g;
  float cutD = texture2D(uIntegrity, vUv - vec2(0.0, texel.y * 2.2)).g;
  float cutU = texture2D(uIntegrity, vUv + vec2(0.0, texel.y * 2.2)).g;
  vec2 lipGrad = vec2(cutR - cutL, cutU - cutD);
  float lipMag = clamp(length(lipGrad) * 1.45, 0.0, 1.0);
  vec3 Nlit = normalize(N - T * lipGrad.x * 0.65 - W * lipGrad.y * 0.65);

  float facing = clamp(abs(dot(Nlit, V)), 0.04, 1.0);
  float fresnel = pow(1.0 - facing, 2.2);

  // Physical Beer-Lambert optical density + live stretch-dependent thinning
  float denNorm = clamp((uDenier - 5.0) / 115.0, 0.0, 1.0);
  float baseDensity = mix(0.15, 0.88, pow(denNorm, 0.78));
  float optical = 1.0 - pow(1.0 - baseDensity, 1.0 / max(0.24, pow(facing, 0.72)));
  float ext = max(0.0, vStretch);
  float stretchThin = 1.0 / (1.0 + 2.45 * ext);

  float knit = knitMicro(vUv, ext);

  // Pattern modulation across all 10 stocking styles
  float patternAlpha = 1.0;
  float patternRelief = 0.0;
  float patternDarken = 0.0;

  if (uPatternMode > 0.5 && uPatternMode < 2.5) {
    // Fishnet wide (1) or fine (2)
    vec2 rep = uPatternMode < 1.5 ? vec2(3.2, 9.5) : vec2(5.2, 15.5);
    vec3 net = texture2D(uPatternMap, vUv * rep).rgb;
    float strand = smoothstep(0.18, 0.58, net.r);
    patternAlpha = strand * (0.86 + 0.14 * fresnel);
    patternRelief = net.g * 0.55 + net.b * 0.45;
    optical = mix(0.0, 0.94, strand);
  } else if (uPatternMode > 2.5 && uPatternMode < 3.5) {
    // Delicate French Chantilly botanical lace (3)
    vec3 lace = texture2D(uPatternMap, vec2(vUv.x * 2.8, vUv.y * 7.2)).rgb;
    float floral = smoothstep(0.12, 0.86, lace.r);
    optical = clamp(optical * 0.48 + floral * 0.56, 0.10, 0.94);
    patternRelief = lace.g * 1.15;
  } else if (uPatternMode > 3.5 && uPatternMode < 4.5) {
    // Garter thigh-high lace cuff (4)
    if (cuffMask > 0.01) {
      vec3 lace = texture2D(uPatternMap, vec2(vUv.x * 4.0, (vLocal.y - uThighTopY + 0.26) * 4.2)).rgb;
      float cuffDensity = clamp(0.45 + lace.r * 0.52, 0.0, 0.96);
      optical = mix(optical, cuffDensity, cuffMask);
      patternRelief = lace.g * cuffMask;
    }
    if (garterStrap > 0.15) {
      optical = max(optical, 0.94 * garterStrap);
    }
  } else if (uPatternMode > 4.5 && uPatternMode < 5.5) {
    // French flocked polka dot (5)
    vec3 dotSample = texture2D(uPatternMap, vec2(vUv.x * 6.0, vUv.y * 18.0)).rgb;
    float dotMask = smoothstep(0.2, 0.72, dotSample.r);
    optical = mix(optical * 0.88, 0.92, dotMask);
    patternRelief = dotMask * 0.45;
    patternDarken = dotMask * 0.25;
  } else if (uPatternMode > 5.5) {
    // Classic vintage back seam (6) + Cuban heel reinforcement
    float backDist = abs(fract(vUv.x) - 0.5);
    // Seam runs down back center (u ≈ 0.0 or 1.0 -> sin(a)=0, cos(a)=-1 -> u=0.0/1.0)
    float seamCenter = min(vUv.x, 1.0 - vUv.x);
    float seamLine = smoothstep(0.011, 0.003, seamCenter);
    float cubanHeel = smoothstep(0.46, 0.28, vLocal.y) * smoothstep(0.068, 0.036, seamCenter);
    float rein = max(seamLine, cubanHeel * 0.72);
    optical = mix(optical, 0.95, rein);
    patternRelief = rein * 0.5;
    patternDarken = rein * 0.3;
  }

  // Final alpha combines optical coverage, stretch thinning, tear integrity, ladder runs & soft curled lip
  float alpha = optical * stretchThin * intact * patternAlpha;
  // Ladder runs show faint stretched cross-rungs & frayed fiber threads
  alpha = max(alpha, fray * 0.32 * (0.55 + 0.45 * knit));
  // Soft rolled nylon lip right at a torn boundary (subtle physical gather, never a hard black outline)
  float curledLip = lipMag * smoothstep(0.18, 0.82, solidMask);
  alpha = clamp(alpha + curledLip * 0.16, 0.0, 0.95);
  // Smooth grazing-angle anti-aliasing so leg silhouette stays photographic with zero dark ink rim
  alpha *= smoothstep(0.03, 0.14, facing);
  if (garterStrap > 0.15) {
    alpha = max(alpha, 0.94 * garterStrap);
  }
  if (alpha < 0.015) discard;

  // Lighting & anisotropic silk sheen
  vec3 Lkey = keyLightDir();
  vec3 Lfill = fillLightDir();
  vec3 Lrim = rimLightDir();
  float hemAO = hemOcclusion(vLocal);
  float inward = smoothstep(-0.1, 0.88, -Nlit.x * uSide);
  float innerAO = 1.0 - 0.26 * inward * (1.0 - smoothstep(0.02, 0.28, abs(vLocal.x))) * smoothstep(1.3, 3.2, vLocal.y);
  float ao = hemAO * innerAO;

  float diffKey = max(dot(Nlit, Lkey), 0.0);
  float diffFill = max(dot(Nlit, Lfill), 0.0);
  float diffRim = max(dot(Nlit, Lrim), 0.0);

  // Dual-axis anisotropic filament sheen (stronger along circumferential course & vertical wale)
  float sheenWale = stripReflection(Lkey, V, W, 0.22) * pow(max(dot(Nlit, normalize(Lkey + V)), 0.0), 4.0);
  float sheenCourse = stripReflection(Lkey, V, T, 0.34) * pow(max(dot(Nlit, normalize(Lkey + V)), 0.0), 2.5);
  float sheenRim = stripReflection(Lrim, V, W, 0.28) * (0.35 + 0.65 * fresnel);

  // Gloss & micro-knit shimmer modulated by user Oil-Gloss slider (uGlossMultiplier)
  float totalGloss = uGlossBoost * uGlossMultiplier;
  float glossScale = totalGloss * (0.72 + 0.42 * knit) * (1.0 - 0.26 * patternDarken);
  vec3 effectiveBase = mix(uBaseColor, uCustomTint, uCustomTintMix);
  vec3 yarnBase = effectiveBase * (0.86 + 0.26 * knit);
  if (uColorMode < 0.5 && uCustomTintMix < 0.2) {
    // Black/dark nylon: rich deep charcoal-black with crisp silk specular band
    yarnBase *= (0.88 - 0.18 * patternDarken);
  } else if (uColorMode < 1.5 && uCustomTintMix < 0.2) {
    // White silk: soft milky translucency with warm luminous bounce
    yarnBase = mix(yarnBase, vec3(0.98, 0.96, 0.94), 0.24 * fresnel);
  }

  vec3 col = yarnBase * (
    vec3(0.28, 0.26, 0.27) * uAmbientTint +
    uKeyTint * (0.64 * diffKey + 0.16) * ao +
    vec3(0.68, 0.75, 0.88) * 0.22 * diffFill * ao +
    vec3(0.92, 0.88, 0.86) * 0.36 * diffRim * ao
  );

  // Anisotropic silk highlight bands & controllable wet-look oil gloss
  vec3 tintSheen = mix(uCustomTint + vec3(0.26, 0.24, 0.24), vec3(1.0, 0.97, 0.95), 0.48);
  vec3 sheenCol = mix(mix(uSheenColor, vec3(1.0, 0.97, 0.95), 0.35), tintSheen, uCustomTintMix);
  float specBroad = (sheenWale * 0.52 + sheenCourse * 0.38) * glossScale * (0.45 + 0.55 * diffKey);
  // Crisp oil-gloss liquid specular highlight scales dynamically with totalGloss
  float wetHighlight = pow(max(dot(Nlit, normalize(Lkey + V)), 0.0), 30.0) * max(0.0, totalGloss - 0.72) * 0.58;
  col += sheenCol * uKeyTint * (specBroad + wetHighlight) * ao;

  // Rim sheen catches silhouette edges and curled torn lips
  col += mix(sheenCol, vec3(0.92, 0.95, 1.0), 0.45) * (sheenRim * 0.36 + fresnel * 0.18 * (0.3 + 0.7 * diffRim)) * glossScale * ao;

  // Raised relief lighting on lace / fishnet knots / curled torn rim
  col += sheenCol * (patternRelief * 0.12 + curledLip * 0.28 * (0.35 + 0.65 * diffKey)) * ao;

  // Strong tactile tension gleam when user actively stretches the stocking!
  if (ext > 0.01) {
    col += sheenCol * min(0.36, ext * 0.56) * (0.5 + 0.5 * knit);
  }

  // Frayed loose threads catch bright grazing light
  col += mix(yarnBase, sheenCol, 0.55) * fray * 0.25 * (0.5 + 0.5 * diffKey);

  col = col / (1.0 + 0.14 * max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha);
}
`;

const SKIRT_FRAGMENT_SHADER = /* glsl */ `
${SHADER_COMMON}

uniform sampler2D uSkirtMap;
uniform float uSkirtStyle; // 0 = noir wool + twin white stripes, 1 = tartan plaid, 2 = ivory wool
uniform vec3 uSkirtTint;

varying float vPleatDepth;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (!gl_FrontFacing) N = -N;

  // Sample brushed wool or woven twill tartan
  vec2 texUv = uSkirtStyle > 0.5 && uSkirtStyle < 1.5
    ? vec2(vUv.x * 9.0, vUv.y * 2.2)
    : vec2(vUv.x * 6.0, vUv.y * 2.4);
  vec3 fabric = texture2D(uSkirtMap, texUv).rgb;

  // Fine woven wool micro-nap
  float nap = valueNoise(vec2(vUv.x * 380.0, vUv.y * 140.0)) - 0.5;
  fabric *= (0.94 + 0.12 * nap);

  // Twin crisp couture hem stripes on noir_stripe style
  if (uSkirtStyle < 0.5) {
    float s1 = smoothstep(0.024, 0.016, abs(vUv.y - 0.095));
    float s2 = smoothstep(0.016, 0.009, abs(vUv.y - 0.152));
    float stripe = clamp(s1 + s2, 0.0, 1.0);
    fabric = mix(fabric, vec3(0.86, 0.85, 0.83), stripe * 0.92);
  }

  // Knife-pleat fold ambient occlusion (deep inner creases naturally darken)
  float pleatAO = 0.52 + 0.48 * smoothstep(0.05, 0.92, vPleatDepth);
  // Subtle underside shadow near hem
  float hemSoft = 0.88 + 0.12 * smoothstep(0.0, 0.18, vUv.y);

  vec3 Lkey = keyLightDir();
  vec3 Lfill = fillLightDir();
  vec3 Lrim = rimLightDir();

  float diffKey = max(dot(N, Lkey), 0.0);
  float diffFill = max(dot(N, Lfill), 0.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);

  // Soft velvet/wool grazing sheen (Charlie/cloth scatter)
  float woolRim = fresnel * (0.14 + 0.16 * max(dot(N, Lrim), 0.0));

  vec3 amb = vec3(0.30, 0.29, 0.31) * uAmbientTint;
  vec3 col = fabric * (
    amb * (0.72 + 0.28 * pleatAO) +
    uKeyTint * diffKey * 0.68 * pleatAO +
    vec3(0.70, 0.76, 0.86) * diffFill * 0.26 * pleatAO
  ) * hemSoft;

  col += mix(fabric, vec3(0.92, 0.90, 0.88), 0.35) * woolRim * pleatAO;
  col = col / (1.0 + 0.14 * max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const BRIEFS_FRAGMENT_SHADER = /* glsl */ `
${SHADER_COMMON}

uniform sampler2D uBriefsMap;
uniform vec3 uBriefsColor;
uniform vec3 uBriefsTrimColor;
uniform vec3 uSkinBaseColor;
uniform float uBriefsRoughness;
uniform float uBriefsSheen;
uniform float uUseMap;
uniform float uLaceMode; // 0 = cotton, 1 = sheer lace, 2 = satin
uniform float uIsBra;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (!gl_FrontFacing) N = -N;

  // Sample procedural French lace / silk satin / ribbed cotton pattern
  vec2 texUv = uIsBra > 0.5 ? vec2(vUv.x * 3.2, vUv.y * 1.4) : vec2(vUv.x * 2.5, vUv.y);
  vec3 pattern = uUseMap > 0.5 ? texture2D(uBriefsMap, texUv).rgb : vec3(0.94);
  float patLum = dot(pattern, vec3(0.299, 0.587, 0.114));

  float micro = (valueNoise(vec2(vUv.x * 260.0, vUv.y * 120.0)) - 0.5) * 0.06;
  float edgeBand = (1.0 - smoothstep(0.0, 0.11, vUv.y)) + smoothstep(0.89, 1.0, vUv.y);
  vec3 fabricCol = mix(uBriefsColor, uBriefsTrimColor, clamp(edgeBand * 0.45 + max(0.0, patLum - 0.84) * 1.4, 0.0, 0.65));
  fabricCol *= clamp(0.76 + 0.32 * patLum + micro, 0.58, 1.12);

  // Delicate sheer lace peek-through: eyelets reveal warm skin tone underneath while raised floral threads stay crisp!
  vec3 baseCol = fabricCol;
  float laceRelief = 0.0;
  if (uLaceMode > 0.5 && uLaceMode < 1.5 && uUseMap > 0.5) {
    float eyelet = 1.0 - smoothstep(0.42, 0.82, patLum);
    vec3 skinPeek = mix(uSkinBaseColor * 0.90, uBriefsColor * 0.72, 0.32);
    baseCol = mix(fabricCol, skinPeek, eyelet * 0.62 * (1.0 - edgeBand * 0.75));
    laceRelief = smoothstep(0.68, 0.96, patLum);
  }

  // Contour AO: skirt hem shadow for briefs, cleft-midline nesting AO on rear briefs, gentle gore & underwire shadow on bra
  float hemAO = uIsBra > 0.5 ? 1.0 : hemOcclusion(vLocal);
  float borderCrease = 1.0 - 0.14 * (smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.04, 0.11, vUv.y)));
  float cleftNestAO = 1.0;
  if (uIsBra < 0.5 && vLocal.z < -0.10) {
    float midNest = exp(-pow(abs(vLocal.x) / 0.085, 2.0)) * smoothstep(-0.10, -0.34, vLocal.z);
    cleftNestAO = 1.0 - 0.28 * midNest;
  } else if (uIsBra > 0.5 && vLocal.z > 0.15) {
    float goreShadow = exp(-pow(abs(vLocal.x) / 0.075, 2.0)) * (1.0 - smoothstep(0.0, 0.35, vUv.y));
    cleftNestAO = 1.0 - 0.22 * goreShadow;
  }
  float ao = hemAO * borderCrease * cleftNestAO;

  vec3 Lkey = keyLightDir();
  vec3 Lfill = fillLightDir();
  vec3 Lrim = rimLightDir();
  float diffKey = max(dot(N, Lkey), 0.0);
  float diffFill = max(dot(N, Lfill), 0.0);
  float diffRim = max(dot(N, Lrim), 0.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);

  // Curvature-focused silk satin highlight (tighter exponent for satin, softer matte for cotton)
  vec3 H = normalize(Lkey + V);
  float specExp = uLaceMode > 1.5 ? 38.0 : mix(30.0, 10.0, clamp(uBriefsRoughness, 0.15, 0.95));
  float spec = pow(max(dot(N, H), 0.0), specExp) * (0.12 + 0.52 * uBriefsSheen);

  vec3 amb = vec3(0.32, 0.30, 0.31) * uAmbientTint;
  vec3 col = baseCol * (
    amb * (0.80 + 0.20 * ao) +
    uKeyTint * (0.64 * diffKey + 0.10) * ao +
    vec3(0.70, 0.77, 0.88) * 0.24 * diffFill * ao +
    vec3(0.96, 0.90, 0.86) * 0.44 * diffRim * ao
  );

  vec3 sheenCol = mix(uBriefsTrimColor, vec3(1.0, 0.97, 0.95), 0.5);
  col += sheenCol * uKeyTint * (spec + laceRelief * 0.12 * (0.35 + 0.65 * diffKey)) * ao;
  col += sheenCol * fresnel * (0.10 + 0.20 * uBriefsSheen + 0.12 * laceRelief) * (0.4 + 0.6 * diffRim) * ao;

  // Match skin macro exposure control when viewing close-up gusset/peeled edge
  if (uIsBra < 0.5) {
    col *= mix(1.0, 0.86, uPerineumMacro);
  }

  // Identical soft-knee studio tone curve as skin/stocking/skirt -> zero whiteout!
  col = col / (1.0 + 0.16 * max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const SHIRT_FRAGMENT_SHADER = /* glsl */ `
${SHADER_COMMON}

uniform vec3 uShirtColor;
uniform vec3 uSkinBaseColor;
uniform float uPartType; // 0 = torso with placket/buttons, 1 = collar, 2 = 3/4 rolled sleeves
uniform float uShirtHemUp;
uniform float uShirtOpen;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (!gl_FrontFacing) N = -N;

  // Crisp fine cotton poplin warp/weft micro-weave
  float warp = 0.5 + 0.5 * filteredCos(vUv.x * 260.0);
  float weft = 0.5 + 0.5 * filteredCos(vUv.y * 220.0);
  float weave = (warp * 0.52 + weft * 0.48 - 0.5) * 0.045;
  float nap = (valueNoise(vec2(vUv.x * 180.0, vUv.y * 160.0)) - 0.5) * 0.032;

  vec3 baseCol = uShirtColor * (1.0 + weave + nap);
  float detailAO = 1.0;
  float pearlSpecBoost = 0.0;

  if (uPartType < 0.5) {
    // Front placket strip right along u = 0 (right panel) and u = 1 (left panel)
    float distFront = min(vUv.x, 1.0 - vUv.x);
    float placket = 1.0 - smoothstep(0.022, 0.030, distFront);
    float stitchLine = exp(-pow((distFront - 0.022) / 0.0022, 2.0));
    detailAO *= (1.0 - 0.09 * stitchLine - 0.04 * placket * (1.0 - smoothstep(0.0, 0.006, distFront)));
    // Slight warm thickness contrast on double-layer placket
    baseCol = mix(baseCol, baseCol * vec3(0.985, 0.982, 0.975), placket * 0.55);

    // 5 sculpted mother-of-pearl buttons along right front placket (u ~ 0.011)
    if (vUv.x < 0.035 && vUv.y > 0.14 && vUv.y < 0.84) {
      float btnSpace = fract((vUv.y - 0.14) / 0.155);
      float btnY = abs(btnSpace - 0.5) * 0.155;
      float btnX = abs(vUv.x - 0.0115);
      float btnR = length(vec2(btnX * 2.6, btnY));
      float btnDisk = 1.0 - smoothstep(0.011, 0.016, btnR);
      float btnShadow = (1.0 - smoothstep(0.014, 0.024, btnR)) * (1.0 - btnDisk);
      detailAO *= (1.0 - 0.24 * btnShadow);
      baseCol = mix(baseCol, vec3(0.95, 0.93, 0.89), btnDisk * 0.82);
      pearlSpecBoost = btnDisk;
    }

    // Subtle left-placket stitched buttonhole slots (u ~ 0.988) matching 3D right-placket buttons
    if (vUv.x > 0.968 && vUv.y > 0.14 && vUv.y < 0.84) {
      float holeSpace = fract((vUv.y - 0.14) / 0.155);
      float holeY = abs(holeSpace - 0.5) * 0.155;
      float holeX = abs(vUv.x - 0.988);
      float slot = (1.0 - smoothstep(0.0025, 0.0055, holeX)) * (1.0 - smoothstep(0.009, 0.014, holeY));
      detailAO *= (1.0 - 0.24 * slot);
    }

    // Tailored front & back princess/waist dart seam lines for crisp slim-fit couture structure
    float dartLineFront = (exp(-pow((abs(vLocal.x) - 0.22) / 0.011, 2.0))) *
      smoothstep(3.98, 4.16, vLocal.y) * (1.0 - smoothstep(4.68, 4.86, vLocal.y)) * max(0.0, N.z);
    float dartLineBack = (exp(-pow((abs(vLocal.x) - 0.21) / 0.012, 2.0))) *
      smoothstep(4.02, 4.20, vLocal.y) * (1.0 - smoothstep(4.78, 4.98, vLocal.y)) * max(0.0, -N.z);
    float hemStitch = exp(-pow((vUv.y - 0.018) / 0.008, 2.0)) * (1.0 - uShirtHemUp);
    detailAO *= (1.0 - 0.095 * dartLineFront - 0.075 * dartLineBack - 0.06 * hemStitch);

    // Rolled hem fold shadow when hem_up is active
    float hemFold = uShirtHemUp * exp(-pow((vUv.y - 0.075) / 0.045, 2.0));
    detailAO *= (1.0 - 0.18 * hemFold);

    // Subtle warm skin/body translucency across taut bust area so cotton feels weighted & alive
    float bustWarm = smoothstep(4.78, 5.15, vLocal.y) * (1.0 - smoothstep(5.42, 5.68, vLocal.y)) * max(0.0, N.z);
    baseCol = mix(baseCol, mix(baseCol, uSkinBaseColor, 0.14), bustWarm * 0.45);

    // Subtle waist tuck & under-bust drape shadow (soft ivory cotton, never harsh metallic shadow)
    float underBustShadow = exp(-pow((vLocal.y - 4.78) / 0.14, 2.0)) * max(0.0, N.z) * (1.0 - uShirtOpen * 0.65);
    detailAO *= (1.0 - 0.045 * underBustShadow);
    // Warm clean interior lining tone when front lapel curls open (zero dark paper flip!)
    if (!gl_FrontFacing) {
      baseCol *= vec3(0.96, 0.95, 0.94);
      detailAO *= 0.92;
    }
  } else if (uPartType < 1.5) {
    // Crisp tailored shirt collar stand crease, outer fold & topstitch edge
    float foldLine = exp(-pow((vUv.y - 0.45) / 0.055, 2.0));
    float edgeStitch = exp(-pow((vUv.y - 0.93) / 0.020, 2.0));
    detailAO *= (1.0 - 0.20 * foldLine - 0.08 * edgeStitch);
  } else {
    // 3/4 rolled sleeve double-turn cuff lip crease, topstitch & underarm drape shadow
    float cuffFold = exp(-pow((vUv.y - 0.85) / 0.036, 2.0));
    float cuffTopStitch = exp(-pow((vUv.y - 0.955) / 0.014, 2.0));
    float armpitAO = 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.22, vUv.y));
    detailAO *= (1.0 - 0.18 * cuffFold - 0.06 * cuffTopStitch) * armpitAO;
  }

  vec3 Lkey = keyLightDir();
  vec3 Lfill = fillLightDir();
  vec3 Lrim = rimLightDir();
  // Cotton poplin diffuse wrap (soft woven subsurface scatter prevents dark gray crevices on white cloth!)
  float diffKey = clamp((dot(N, Lkey) + 0.36) / 1.36, 0.0, 1.0);
  float diffFill = clamp((dot(N, Lfill) + 0.28) / 1.28, 0.0, 1.0);
  float diffRim = max(dot(N, Lrim), 0.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  // Soft matte cotton scatter + tiny pearl sheen on buttons
  vec3 H = normalize(Lkey + V);
  float cottonSpec = pow(max(dot(N, H), 0.0), 14.0) * 0.055;
  float pearlSpec = pow(max(dot(N, H), 0.0), 44.0) * 0.55 * pearlSpecBoost;

  vec3 amb = mix(vec3(0.36, 0.35, 0.36), vec3(0.46, 0.45, 0.46), N.y * 0.5 + 0.5) * uAmbientTint;
  vec3 col = baseCol * (
    amb * (0.82 + 0.18 * detailAO) +
    uKeyTint * (0.56 * diffKey + 0.10) * detailAO +
    vec3(0.76, 0.80, 0.88) * 0.24 * diffFill * detailAO
  );

  col += vec3(0.99, 0.98, 0.96) * uKeyTint * (cottonSpec + pearlSpec) * detailAO;
  col += vec3(0.96, 0.94, 0.92) * fresnel * (0.09 + 0.14 * diffRim) * detailAO;

  // Identical soft-knee studio tone curve -> crisp ivory highlight roll-off, NEVER blown out white!
  col = col / (1.0 + 0.18 * max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const HAIR_FRAGMENT_SHADER = /* glsl */ `
${SHADER_COMMON}

uniform vec3 uHairColor;
uniform vec3 uHairSheenColor;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (!gl_FrontFacing) N = -N;

  // Hair strand tangent along vertical flow (Kajiya-Kay anisotropic reflection)
  vec3 upRef = abs(N.y) < 0.96 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 sideT = normalize(cross(upRef, N));
  vec3 strandT = normalize(cross(N, sideT));

  // Fine longitudinal hair-strand micro-grooves
  float strandNoise = valueNoise(vec2(vUv.x * 165.0, vUv.y * 14.0));
  float fineStrand = 0.5 + 0.5 * filteredCos(vUv.x * 110.0 + strandNoise * 1.4);
  float shift = (strandNoise - 0.5) * 0.18;
  vec3 T1 = normalize(strandT + N * (shift - 0.08));
  vec3 T2 = normalize(strandT + N * (shift + 0.14));

  vec3 Lkey = keyLightDir();
  vec3 Lfill = fillLightDir();
  vec3 Lrim = rimLightDir();

  vec3 Hkey = normalize(Lkey + V);
  float th1 = dot(T1, Hkey);
  float sinTH1 = sqrt(max(0.0, 1.0 - th1 * th1));
  float spec1 = pow(sinTH1, 42.0) * (0.45 + 0.55 * fineStrand);

  float th2 = dot(T2, Hkey);
  float sinTH2 = sqrt(max(0.0, 1.0 - th2 * th2));
  float spec2 = pow(sinTH2, 16.0) * 0.35;

  float diffKey = clamp((dot(N, Lkey) + 0.35) / 1.35, 0.0, 1.0);
  float diffFill = max(dot(N, Lfill), 0.0);
  float diffRim = max(dot(N, Lrim), 0.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  vec3 base = uHairColor * (0.84 + 0.30 * fineStrand);
  vec3 col = base * (
    vec3(0.32, 0.28, 0.27) * uAmbientTint +
    uKeyTint * (0.72 * diffKey + 0.10) +
    vec3(0.68, 0.74, 0.84) * 0.24 * diffFill +
    vec3(0.95, 0.84, 0.76) * 0.32 * diffRim
  );

  // Primary satin halo + warm chestnut secondary scatter + rim separation glow
  col += vec3(0.98, 0.94, 0.90) * uKeyTint * spec1 * 0.34 * (0.35 + 0.65 * diffKey);
  col += uHairSheenColor * spec2 * 0.42 * (0.35 + 0.65 * diffKey);
  col += uHairSheenColor * fresnel * (0.16 + 0.28 * diffRim);

  col = col / (1.0 + 0.16 * max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const BACKDROP_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uTopColor;
uniform vec3 uBottomColor;
varying vec2 vUv;

void main() {
  // Smooth cyclorama studio vignette
  float v = smoothstep(0.0, 1.0, vUv.y);
  vec2 centered = vUv - vec2(0.5, 0.56);
  float radial = clamp(length(centered * vec2(1.15, 0.95)), 0.0, 1.0);
  vec3 col = mix(uBottomColor, uTopColor, 0.22 + 0.78 * v);
  // Subtle overhead studio softbox glow behind figure
  float halo = exp(-radial * radial * 3.4) * 0.14;
  col += vec3(halo * 1.04, halo * 1.0, halo * 0.96);
  col *= (1.0 - 0.22 * radial * radial);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export interface SharedShaderUniforms {
  uInspectionLight: { value: number };
  uPerineumMacro: { value: number };
  uKeyTint: { value: THREE.Vector3 };
  uAmbientTint: { value: THREE.Vector3 };
  uEdgeTexture: { value: THREE.DataTexture };
  uSkinBaseColor: { value: THREE.Color };
  uSkinRoughBias: { value: number };
  uMannequinMode: { value: number };
  uStockingBaseColor: { value: THREE.Color };
  uStockingSheenColor: { value: THREE.Color };
  uCustomTint: { value: THREE.Color };
  uCustomTintMix: { value: number };
  uStockingColorMode: { value: number };
  uStockingPatternMode: { value: number };
  uStockingPatternMap: { value: THREE.Texture };
  uDenier: { value: number };
  uGlossBoost: { value: number };
  uGlossMultiplier: { value: number };
  uThighTopY: { value: number };
  uSkirtMap: { value: THREE.Texture };
  uSkirtStyle: { value: number };
  uSkirtTint: { value: THREE.Color };
  uBriefsCoverage: { value: number };
  uBriefsMode: { value: number };
  uBriefsPeel: { value: number };
  uPerineumPress: { value: number };
  uPerineumRecovery: { value: number };
  uPerineumSheen: { value: number };
  uCleftSpread: { value: number };
  uBraMode: { value: number };
  uBraTraceFade: { value: number };
  uBustImfY: { value: number };
  uBustCleavageGap: { value: number };
  uShirtOpen: { value: number };
  uShirtHemUp: { value: number };
  uShirtVisible: { value: number };
}

export function createSkinMaterial(
  shared: SharedShaderUniforms,
  dermis: THREE.DataTexture,
  grain: THREE.DataTexture,
  integrityTex: THREE.Texture,
  side: 1 | -1,
  isTorso: boolean,
  isFoot = false
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInspectionLight: shared.uInspectionLight,
      uPerineumMacro: shared.uPerineumMacro,
      uKeyTint: shared.uKeyTint,
      uAmbientTint: shared.uAmbientTint,
      uEdgeTexture: shared.uEdgeTexture,
      uDermis: { value: dermis },
      uGrain: { value: grain },
      uIntegrity: { value: integrityTex },
      uHasStocking: { value: isTorso || isFoot ? 0 : 1 },
      uStockingDensity: { value: 0.45 },
      uSkinBaseColor: shared.uSkinBaseColor,
      uSkinRoughBias: shared.uSkinRoughBias,
      uMannequinMode: shared.uMannequinMode,
      uSide: { value: side },
      uIsTorso: { value: isTorso ? 1 : 0 },
      uIsFoot: { value: isFoot ? 1 : 0 },
      uBriefsCoverage: shared.uBriefsCoverage,
      uBriefsMode: shared.uBriefsMode,
      uBriefsPeel: shared.uBriefsPeel,
      uPerineumPress: shared.uPerineumPress,
      uPerineumRecovery: shared.uPerineumRecovery,
      uPerineumSheen: shared.uPerineumSheen,
      uCleftSpread: shared.uCleftSpread,
      uBraMode: shared.uBraMode,
      uBraTraceFade: shared.uBraTraceFade,
      uBustImfY: shared.uBustImfY,
      uBustCleavageGap: shared.uBustCleavageGap,
      uShirtOpen: shared.uShirtOpen,
      uShirtHemUp: shared.uShirtHemUp,
      uShirtVisible: shared.uShirtVisible,
    },
    vertexShader: BASE_VERTEX_SHADER,
    fragmentShader: SKIN_FRAGMENT_SHADER,
    side: THREE.FrontSide,
  });
}

export function createStockingMaterial(
  shared: SharedShaderUniforms,
  integrityTex: THREE.Texture,
  side: 1 | -1
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInspectionLight: shared.uInspectionLight,
      uPerineumMacro: shared.uPerineumMacro,
      uKeyTint: shared.uKeyTint,
      uAmbientTint: shared.uAmbientTint,
      uEdgeTexture: shared.uEdgeTexture,
      uIntegrity: { value: integrityTex },
      uPatternMap: shared.uStockingPatternMap,
      uBaseColor: shared.uStockingBaseColor,
      uSheenColor: shared.uStockingSheenColor,
      uCustomTint: shared.uCustomTint,
      uCustomTintMix: shared.uCustomTintMix,
      uColorMode: shared.uStockingColorMode,
      uPatternMode: shared.uStockingPatternMode,
      uDenier: shared.uDenier,
      uGlossBoost: shared.uGlossBoost,
      uGlossMultiplier: shared.uGlossMultiplier,
      uThighTopY: shared.uThighTopY,
      uSide: { value: side },
    },
    vertexShader: STOCKING_VERTEX_SHADER,
    fragmentShader: STOCKING_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
}

export function createSkirtMaterial(shared: SharedShaderUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInspectionLight: shared.uInspectionLight,
      uPerineumMacro: shared.uPerineumMacro,
      uKeyTint: shared.uKeyTint,
      uAmbientTint: shared.uAmbientTint,
      uEdgeTexture: shared.uEdgeTexture,
      uSkirtMap: shared.uSkirtMap,
      uSkirtStyle: shared.uSkirtStyle,
      uSkirtTint: shared.uSkirtTint,
    },
    vertexShader: SKIRT_VERTEX_SHADER,
    fragmentShader: SKIRT_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
  });
}

export function createBriefsMaterial(
  shared: SharedShaderUniforms,
  initialMap: THREE.Texture,
  useMap = true,
  isBra = false
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInspectionLight: shared.uInspectionLight,
      uPerineumMacro: shared.uPerineumMacro,
      uKeyTint: shared.uKeyTint,
      uAmbientTint: shared.uAmbientTint,
      uEdgeTexture: shared.uEdgeTexture,
      uSkinBaseColor: shared.uSkinBaseColor,
      uBriefsMap: { value: initialMap },
      uBriefsColor: { value: makeSrgbColor('#f5efe8') },
      uBriefsTrimColor: { value: makeSrgbColor('#ffffff') },
      uBriefsRoughness: { value: 0.68 },
      uBriefsSheen: { value: 0.25 },
      uUseMap: { value: useMap ? 1.0 : 0.0 },
      uLaceMode: { value: 1.0 },
      uIsBra: { value: isBra ? 1.0 : 0.0 },
    },
    vertexShader: BASE_VERTEX_SHADER,
    fragmentShader: BRIEFS_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

export function createShirtMaterial(
  shared: SharedShaderUniforms,
  partType: 0 | 1 | 2 = 0
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInspectionLight: shared.uInspectionLight,
      uPerineumMacro: shared.uPerineumMacro,
      uKeyTint: shared.uKeyTint,
      uAmbientTint: shared.uAmbientTint,
      uEdgeTexture: shared.uEdgeTexture,
      uSkinBaseColor: shared.uSkinBaseColor,
      uShirtColor: { value: makeSrgbColor('#eee9e1') },
      uPartType: { value: partType },
      uShirtHemUp: shared.uShirtHemUp,
      uShirtOpen: shared.uShirtOpen,
    },
    vertexShader: BASE_VERTEX_SHADER,
    fragmentShader: SHIRT_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
  });
}

export function createHairMaterial(shared: SharedShaderUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInspectionLight: shared.uInspectionLight,
      uPerineumMacro: shared.uPerineumMacro,
      uKeyTint: shared.uKeyTint,
      uAmbientTint: shared.uAmbientTint,
      uEdgeTexture: shared.uEdgeTexture,
      uHairColor: { value: makeSrgbColor('#241a17') },
      uHairSheenColor: { value: makeSrgbColor('#6e4b3c') },
    },
    vertexShader: BASE_VERTEX_SHADER,
    fragmentShader: HAIR_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
  });
}

export function createBackdropMaterial(topHex: string, bottomHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTopColor: { value: makeSrgbColor(topHex) },
      uBottomColor: { value: makeSrgbColor(bottomHex) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: BACKDROP_FRAGMENT_SHADER,
    depthWrite: false,
    depthTest: false,
  });
}

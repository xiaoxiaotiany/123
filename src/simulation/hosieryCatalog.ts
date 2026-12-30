export type StockingStyleId =
  | 'black_sheer'
  | 'oil_gloss_black'
  | 'white_silk'
  | 'fishnet_wide'
  | 'fishnet_fine'
  | 'nude_gloss'
  | 'garter_lace'
  | 'floral_lace'
  | 'polka_dot'
  | 'vertical_seam';

export type TearToolId = 'rip' | 'snag' | 'slash' | 'shred';
export type InteractionMode = 'tear' | 'orbit';
export type PosePresetId = 'stand' | 'sway' | 'step' | 'crossed';
export type FootwearMode = 'heels' | 'barefoot';
export type PerineumCameraId = 'perineum_gusset' | 'perineum_release' | 'perineum_bare';
export type CameraPresetId =
  | 'full'
  | 'upper'
  | 'thigh'
  | 'macro'
  | 'foot'
  | 'side'
  | 'back34'
  | 'back'
  | PerineumCameraId;
export type LightingPresetId = 'studio' | 'warm' | 'cool';
export type TearStageId = 'intact' | 'runs' | 'ripping' | 'shredded' | 'thigh_ring' | 'stripped';
export type SkirtStyleId = 'noir_stripe' | 'tartan_slate' | 'tartan_crimson' | 'ivory_pleat';
export type SkirtLiftMode = 'draped' | 'side_lift' | 'full_lift' | 'hidden';
export type BriefsStyleId = 'lace' | 'satin' | 'cotton_bow';
export type BriefsColorId = 'ivory' | 'obsidian' | 'blush' | 'burgundy';
export type BriefsCoverageId = 'full_back' | 'high_cut';
export type BriefsModeId = 'on' | 'peel_side' | 'mid_thigh' | 'off';
export type PerineumSheenId = 'dry' | 'dewy';
export type BustPresetId = 'petite' | 'balanced' | 'full';
export type BraModeId = 'on' | 'straps_down' | 'off';
export type TopLiftMode = 'draped' | 'hem_up' | 'open' | 'hidden';
export type BodyPresetId = 'classic' | 'curvy' | 'tall' | 'athletic' | 'mannequin';

export interface FootwearModeConfig {
  id: FootwearMode;
  label: string;
}

export const FOOTWEAR_MODES: FootwearModeConfig[] = [
  { id: 'heels', label: '高跟鞋' },
  { id: 'barefoot', label: '赤足' },
];

export interface BriefsModeConfig {
  id: BriefsModeId;
  label: string;
}

export const BRIEFS_MODES: BriefsModeConfig[] = [
  { id: 'on', label: '穿戴' },
  { id: 'peel_side', label: '褪一侧' },
  { id: 'mid_thigh', label: '褪大腿' },
  { id: 'off', label: '褪去' },
];

export interface PerineumSheenConfig {
  id: PerineumSheenId;
  label: string;
}

export const PERINEUM_SHEEN_MODES: PerineumSheenConfig[] = [
  { id: 'dry', label: '干爽' },
  { id: 'dewy', label: '微湿' },
];

export interface TopLiftConfig {
  id: TopLiftMode;
  label: string;
}

export const TOP_LIFT_MODES: TopLiftConfig[] = [
  { id: 'draped', label: '垂坠' },
  { id: 'hem_up', label: '掀下摆' },
  { id: 'open', label: '解扣敞开' },
  { id: 'hidden', label: '隐藏' },
];

export interface BraModeConfig {
  id: BraModeId;
  label: string;
}

export const BRA_MODES: BraModeConfig[] = [
  { id: 'on', label: '穿戴' },
  { id: 'straps_down', label: '肩带滑落' },
];

export interface BustPresetConfig {
  id: BustPresetId;
  label: string;
}

export const BUST_PRESETS: BustPresetConfig[] = [
  { id: 'petite', label: '清秀' },
  { id: 'balanced', label: '匀称' },
  { id: 'full', label: '丰满' },
];

export interface BriefsCoverageConfig {
  id: BriefsCoverageId;
  label: string;
}

export const BRIEFS_COVERAGES: BriefsCoverageConfig[] = [
  { id: 'full_back', label: '全包' },
  { id: 'high_cut', label: '高叉' },
];

export interface SkirtLiftConfig {
  id: SkirtLiftMode;
  label: string;
}

export const SKIRT_LIFT_MODES: SkirtLiftConfig[] = [
  { id: 'draped', label: '垂坠' },
  { id: 'side_lift', label: '单侧撩起' },
  { id: 'full_lift', label: '全掀固定' },
  { id: 'hidden', label: '隐藏裙装' },
];

export interface BriefsStyleConfig {
  id: BriefsStyleId;
  label: string;
  roughness: number;
  clearcoat: number;
  hasBow: boolean;
}

export const BRIEFS_STYLES: BriefsStyleConfig[] = [
  { id: 'lace', label: '薄蕾丝', roughness: 0.68, clearcoat: 0.08, hasBow: true },
  { id: 'satin', label: '光泽缎面', roughness: 0.26, clearcoat: 0.55, hasBow: false },
  { id: 'cotton_bow', label: '柔棉', roughness: 0.86, clearcoat: 0.0, hasBow: true },
];

export interface BriefsColorConfig {
  id: BriefsColorId;
  label: string;
  hex: string;
  trimHex: string;
  bowHex: string;
}

export const BRIEFS_COLORS: BriefsColorConfig[] = [
  { id: 'ivory', label: '奶霜白', hex: '#f5efe8', trimHex: '#ffffff', bowHex: '#f1dde0' },
  { id: 'obsidian', label: '暗夜黑', hex: '#19161d', trimHex: '#352f3d', bowHex: '#2c2533' },
  { id: 'blush', label: '樱花粉', hex: '#efc1ca', trimHex: '#fbe2e7', bowHex: '#e396a6' },
  { id: 'burgundy', label: '酒红', hex: '#6c1b2c', trimHex: '#942c42', bowHex: '#862236' },
];

export interface PosePresetConfig {
  id: PosePresetId;
  label: string;
}

export const POSE_PRESETS: PosePresetConfig[] = [
  { id: 'stand', label: '优雅站姿' },
  { id: 'sway', label: '重心微倾' },
  { id: 'step', label: '轻步微屈' },
  { id: 'crossed', label: '内收轻靠' },
];

export interface DyeSwatchConfig {
  id: string;
  label: string;
  hex: string | null; // null = use stocking style's original dye
}

export const DYE_SWATCHES: DyeSwatchConfig[] = [
  { id: 'default', label: '原色', hex: null },
  { id: 'burgundy', label: '酒红', hex: '#5c1422' },
  { id: 'coffee', label: '焦糖咖', hex: '#4a2c22' },
  { id: 'midnight', label: '午夜蓝', hex: '#14203b' },
  { id: 'plum', label: '烟紫', hex: '#3a1d3d' },
  { id: 'emerald', label: '墨绿', hex: '#133329' },
];

export interface StockingStyleConfig {
  id: StockingStyleId;
  name: string;
  shortName: string;
  subtitle: string;
  defaultDenier: number;
  /** Shader color mode index for knit color/sheen response */
  colorMode: number;
  baseColor: string;
  sheenColor: string;
  glossBoost: number;
  pattern:
    | 'plain'
    | 'fishnet_wide'
    | 'fishnet_fine'
    | 'garter_lace'
    | 'floral_lace'
    | 'polka'
    | 'seam';
  thighTopY: number; // > 4.0 = full pantyhose, ~3.15 = thigh-high stay-up
  swatchPrimary: string;
  swatchSecondary: string;
}

export const STOCKING_STYLES: StockingStyleConfig[] = [
  {
    id: 'black_sheer',
    name: '经典黑丝',
    shortName: '黑丝',
    subtitle: '超薄透肤 · 丝光编织',
    defaultDenier: 18,
    colorMode: 0,
    baseColor: '#121015',
    sheenColor: '#484052',
    glossBoost: 1.0,
    pattern: 'plain',
    thighTopY: 4.5,
    swatchPrimary: '#19161b',
    swatchSecondary: '#866f62',
  },
  {
    id: 'oil_gloss_black',
    name: '油亮黑丝',
    shortName: '油亮黑',
    subtitle: '水光镜面 · 高亮反光',
    defaultDenier: 15,
    colorMode: 0,
    baseColor: '#0e0c12',
    sheenColor: '#9c92ac',
    glossBoost: 1.75,
    pattern: 'plain',
    thighTopY: 4.5,
    swatchPrimary: '#0c0a0f',
    swatchSecondary: '#b2a6be',
  },
  {
    id: 'white_silk',
    name: '纯欲白丝',
    shortName: '白丝',
    subtitle: '乳白微透 · 柔缎光泽',
    defaultDenier: 35,
    colorMode: 1,
    baseColor: '#f4efea',
    sheenColor: '#ffffff',
    glossBoost: 0.92,
    pattern: 'plain',
    thighTopY: 4.5,
    swatchPrimary: '#f4efea',
    swatchSecondary: '#d8b7a5',
  },
  {
    id: 'nude_gloss',
    name: '极薄肉丝',
    shortName: '透明肉丝',
    subtitle: '第二层肤 · 细腻柔光',
    defaultDenier: 10,
    colorMode: 2,
    baseColor: '#e2baa2',
    sheenColor: '#fff4ea',
    glossBoost: 1.38,
    pattern: 'plain',
    thighTopY: 4.5,
    swatchPrimary: '#e3bfa8',
    swatchSecondary: '#fff4ec',
  },
  {
    id: 'fishnet_wide',
    name: '大格渔网',
    shortName: '大渔网',
    subtitle: '弹力菱格 · 紧致勒感',
    defaultDenier: 55,
    colorMode: 0,
    baseColor: '#121014',
    sheenColor: '#3f3944',
    glossBoost: 0.72,
    pattern: 'fishnet_wide',
    thighTopY: 4.5,
    swatchPrimary: '#171518',
    swatchSecondary: '#cfa994',
  },
  {
    id: 'fishnet_fine',
    name: '细格渔网',
    shortName: '细渔网',
    subtitle: '精致密网 · 轻盈透肤',
    defaultDenier: 40,
    colorMode: 0,
    baseColor: '#161318',
    sheenColor: '#4c4454',
    glossBoost: 0.8,
    pattern: 'fishnet_fine',
    thighTopY: 4.5,
    swatchPrimary: '#242026',
    swatchSecondary: '#d4b09b',
  },
  {
    id: 'floral_lace',
    name: '暗纹花蕾',
    shortName: '花纹蕾丝',
    subtitle: '植物提花 · 立体刺绣',
    defaultDenier: 24,
    colorMode: 0,
    baseColor: '#141118',
    sheenColor: '#5c5266',
    glossBoost: 0.9,
    pattern: 'floral_lace',
    thighTopY: 4.5,
    swatchPrimary: '#1a1620',
    swatchSecondary: '#ad8d7d',
  },
  {
    id: 'garter_lace',
    name: '吊带蕾丝',
    shortName: '吊带袜',
    subtitle: '蕾丝袜口 · 大腿吊袜',
    defaultDenier: 20,
    colorMode: 0,
    baseColor: '#131016',
    sheenColor: '#564d5e',
    glossBoost: 1.05,
    pattern: 'garter_lace',
    thighTopY: 2.86,
    swatchPrimary: '#18141c',
    swatchSecondary: '#caa08a',
  },
  {
    id: 'polka_dot',
    name: '法式波点',
    shortName: '波点丝',
    subtitle: '植绒波点 · 复古轻纱',
    defaultDenier: 15,
    colorMode: 0,
    baseColor: '#120f15',
    sheenColor: '#4a4254',
    glossBoost: 0.96,
    pattern: 'polka',
    thighTopY: 4.5,
    swatchPrimary: '#1f1b24',
    swatchSecondary: '#b28f7c',
  },
  {
    id: 'vertical_seam',
    name: '复古后缝',
    shortName: '带缝黑丝',
    subtitle: '经典后缝 · 纵向显瘦',
    defaultDenier: 22,
    colorMode: 0,
    baseColor: '#110f14',
    sheenColor: '#4c4454',
    glossBoost: 1.12,
    pattern: 'seam',
    thighTopY: 4.5,
    swatchPrimary: '#16131a',
    swatchSecondary: '#73615c',
  },
];

export const STOCKING_STYLE_MAP: Record<StockingStyleId, StockingStyleConfig> =
  Object.fromEntries(STOCKING_STYLES.map((s) => [s.id, s])) as Record<
    StockingStyleId,
    StockingStyleConfig
  >;

export interface SkirtStyleConfig {
  id: SkirtStyleId;
  label: string;
  shaderStyle: number; // 0 = brushed wool + twin stripes, 1 = tartan, 2 = ivory brushed wool
  baseHex: string;
  swatchA: string;
  swatchB: string;
}

export const SKIRT_STYLES: SkirtStyleConfig[] = [
  {
    id: 'noir_stripe',
    label: '墨黑双线',
    shaderStyle: 0,
    baseHex: '#181a1f',
    swatchA: '#17191e',
    swatchB: '#d8d4ce',
  },
  {
    id: 'tartan_slate',
    label: '灰蓝格纹',
    shaderStyle: 1,
    baseHex: '#6c7c8c',
    swatchA: '#4e6378',
    swatchB: '#c5cbd1',
  },
  {
    id: 'tartan_crimson',
    label: '红黑格纹',
    shaderStyle: 1,
    baseHex: '#6e2329',
    swatchA: '#6c1f25',
    swatchB: '#1d1c22',
  },
  {
    id: 'ivory_pleat',
    label: '奶白百褶',
    shaderStyle: 2,
    baseHex: '#ece6df',
    swatchA: '#ebe5dd',
    swatchB: '#c5b8ab',
  },
];

export interface BodyPresetConfig {
  id: BodyPresetId;
  label: string;
  desc: string;
  skinHex: string;
  roughBias: number;
  mannequin: number;
  thighScale: number;
  hipScale: number;
  heightScale: number;
}

export const BODY_PRESETS: BodyPresetConfig[] = [
  {
    id: 'classic',
    label: '经典比例',
    desc: '自然暖调肌肤',
    skinHex: '#e6b8a2',
    roughBias: 0.0,
    mannequin: 0,
    thighScale: 1.0,
    hipScale: 1.0,
    heightScale: 1.0,
  },
  {
    id: 'curvy',
    label: '丰润曲线',
    desc: '暖粉瓷肌 · 丰盈大腿',
    skinHex: '#f0c5b8',
    roughBias: -0.02,
    mannequin: 0,
    thighScale: 1.11,
    hipScale: 1.12,
    heightScale: 0.98,
  },
  {
    id: 'tall',
    label: '高挑修长',
    desc: '清冷白皙 · 纤长腿型',
    skinHex: '#f3d1c7',
    roughBias: 0.01,
    mannequin: 0,
    thighScale: 0.93,
    hipScale: 0.95,
    heightScale: 1.08,
  },
  {
    id: 'athletic',
    label: '蜜桃小麦',
    desc: '健康光泽 · 紧致线条',
    skinHex: '#d59c7b',
    roughBias: -0.06,
    mannequin: 0,
    thighScale: 1.05,
    hipScale: 1.02,
    heightScale: 1.02,
  },
  {
    id: 'mannequin',
    label: '素描人台',
    desc: '哑光石膏 · 纯粹观织',
    skinHex: '#dad7d0',
    roughBias: 0.2,
    mannequin: 1,
    thighScale: 1.0,
    hipScale: 1.0,
    heightScale: 1.0,
  },
];

export const BODY_PRESET_MAP: Record<BodyPresetId, BodyPresetConfig> =
  Object.fromEntries(BODY_PRESETS.map((b) => [b.id, b])) as Record<
    BodyPresetId,
    BodyPresetConfig
  >;

export interface CameraPresetConfig {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
  fov?: number;
  isPerineum?: boolean;
}

// Full figure spans Y = -0.22 (stiletto heel base) to Y = 7.22 (sculpted head & hair crown)
export const CAMERA_PRESETS: CameraPresetConfig[] = [
  {
    id: 'full',
    label: '棚拍全身',
    position: [0.34, 3.58, 13.85],
    target: [0, 3.42, 0.0],
    fov: 34,
  },
  {
    id: 'upper',
    label: '上半身特写',
    position: [0.22, 5.20, 3.48],
    target: [0, 5.04, 0.14],
    fov: 34,
  },
  {
    id: 'thigh',
    label: '大腿特写',
    position: [0.16, 2.92, 3.72],
    target: [0, 2.84, 0.04],
    fov: 34,
  },
  {
    id: 'macro',
    label: '微距织纹',
    position: [0.44, 2.26, 1.38],
    target: [0.36, 2.22, 0.26],
    fov: 32,
  },
  {
    id: 'foot',
    label: '足部鞋履',
    position: [0.78, 0.34, 2.15],
    target: [0.02, -0.06, 0.08],
    fov: 28,
  },
  {
    id: 'side',
    label: '侧面轮廓',
    position: [6.4, 3.72, 2.35],
    target: [0, 3.45, 0.0],
    fov: 34,
  },
  {
    id: 'back34',
    label: '3/4 后',
    position: [-2.65, 3.68, -3.65],
    target: [0, 3.36, -0.14],
    fov: 34,
  },
  {
    id: 'back',
    label: '背面后缝',
    position: [-0.36, 3.56, -4.35],
    target: [0, 3.32, -0.16],
    fov: 34,
  },
  // Three state-gated 85-100mm slightly-downward/level editorial close-ups (NEVER looking up from underneath!)
  {
    id: 'perineum_gusset',
    label: '裆布特写',
    position: [-0.36, 3.52, -2.58],
    target: [0.0, 3.20, -0.14],
    fov: 27,
    isPerineum: true,
  },
  {
    id: 'perineum_release',
    label: '褪边特写',
    position: [0.84, 3.46, -2.42],
    target: [0.05, 3.18, -0.14],
    fov: 27,
    isPerineum: true,
  },
  {
    id: 'perineum_bare',
    label: '会阴特写',
    position: [-0.94, 3.44, -2.38],
    target: [-0.02, 3.16, -0.12],
    fov: 27,
    isPerineum: true,
  },
];

export interface LightingPresetConfig {
  id: LightingPresetId;
  label: string;
  bgTopHex: string;
  bgBottomHex: string;
  inspectLight: number; // 0 = studio neutral, 0.5 = warm editorial, 1.0 = high-contrast inspection
  keyTint: [number, number, number];
  ambientTint: [number, number, number];
  exposure: number;
}

export const LIGHTING_PRESETS: LightingPresetConfig[] = [
  {
    id: 'studio',
    label: '柔光棚拍',
    bgTopHex: '#8d8784',
    bgBottomHex: '#353133',
    inspectLight: 0.0,
    keyTint: [1.0, 0.96, 0.91],
    ambientTint: [0.95, 0.94, 0.96],
    exposure: 1.02,
  },
  {
    id: 'warm',
    label: '午后暖光',
    bgTopHex: '#8e7c71',
    bgBottomHex: '#2f2523',
    inspectLight: 0.25,
    keyTint: [1.06, 0.92, 0.80],
    ambientTint: [1.02, 0.91, 0.84],
    exposure: 1.0,
  },
  {
    id: 'cool',
    label: '影棚暗调',
    bgTopHex: '#383d48',
    bgBottomHex: '#15171d',
    inspectLight: 0.85,
    keyTint: [0.96, 0.97, 1.04],
    ambientTint: [0.80, 0.86, 0.96],
    exposure: 1.04,
  },
];

export interface TearStagePresetConfig {
  id: TearStageId;
  label: string;
}

export const TEAR_STAGE_PRESETS: TearStagePresetConfig[] = [
  { id: 'intact', label: '完整穿戴' },
  { id: 'runs', label: '精细抽丝' },
  { id: 'ripping', label: '大腿撕口' },
  { id: 'shredded', label: '大面积撕破' },
  { id: 'thigh_ring', label: '大腿根残圈' },
  { id: 'stripped', label: '彻底撕净' },
];

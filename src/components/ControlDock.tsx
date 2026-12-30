import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronUp,
  Footprints,
  Hand,
  Heart,
  Layers,
  Palette,
  RotateCcw,
  Scissors,
  Shirt,
  Sparkles,
  Sun,
  Undo2,
  User,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import { isPerineumCameraAllowed } from '../simulation/anatomyMath';
import {
  BODY_PRESETS,
  BRA_MODES,
  BRIEFS_COLORS,
  BRIEFS_COVERAGES,
  BRIEFS_MODES,
  BRIEFS_STYLES,
  BUST_PRESETS,
  CAMERA_PRESETS,
  DYE_SWATCHES,
  FOOTWEAR_MODES,
  LIGHTING_PRESETS,
  PERINEUM_SHEEN_MODES,
  POSE_PRESETS,
  SKIRT_LIFT_MODES,
  SKIRT_STYLES,
  STOCKING_STYLES,
  TEAR_STAGE_PRESETS,
  TOP_LIFT_MODES,
  type BodyPresetId,
  type BraModeId,
  type BriefsColorId,
  type BriefsCoverageId,
  type BriefsModeId,
  type BriefsStyleId,
  type BustPresetId,
  type CameraPresetId,
  type FootwearMode,
  type InteractionMode,
  type LightingPresetId,
  type PerineumSheenId,
  type PosePresetId,
  type SkirtLiftMode,
  type SkirtStyleId,
  type StockingStyleId,
  type TearStageId,
  type TearToolId,
  type TopLiftMode,
} from '../simulation/hosieryCatalog';
import type { IntegrityStats } from '../simulation/elasticPhysics';

export interface ControlDockProps {
  activeStyle: StockingStyleId;
  denier: number;
  customDye: string | null;
  glossMultiplier: number;
  elasticity: number;
  interactionMode: InteractionMode;
  tearTool: TearToolId;
  activeStage: TearStageId | 'custom';
  activeSkirt: SkirtStyleId;
  skirtLiftMode: SkirtLiftMode;
  topLiftMode: TopLiftMode;
  briefsStyle: BriefsStyleId;
  briefsColor: BriefsColorId;
  briefsCoverage: BriefsCoverageId;
  briefsMode: BriefsModeId;
  perineumSheen: PerineumSheenId;
  braStyle: BriefsStyleId;
  braColor: BriefsColorId;
  braMode: BraModeId;
  bustPreset: BustPresetId;
  cleftSpread: number;
  activeBody: BodyPresetId;
  activePose: PosePresetId;
  footwearMode: FootwearMode;
  activeCamera: CameraPresetId;
  activeLighting: LightingPresetId;
  windEnabled: boolean;
  tension: number;
  integrity: IntegrityStats;
  audioEnabled: boolean;
  dockCollapsed: boolean;
  onSelectStyle: (style: StockingStyleId) => void;
  onChangeDenier: (denier: number) => void;
  onChangeCustomDye: (hex: string | null) => void;
  onChangeGloss: (gloss: number) => void;
  onChangeElasticity: (elasticity: number) => void;
  onChangeMode: (mode: InteractionMode) => void;
  onSelectTool: (tool: TearToolId) => void;
  onSelectStage: (stage: TearStageId) => void;
  onSelectSkirt: (skirt: SkirtStyleId) => void;
  onSelectSkirtLift: (mode: SkirtLiftMode) => void;
  onQuickToggleSkirtLift: () => void;
  onSelectTopLift: (mode: TopLiftMode) => void;
  onQuickToggleTopLift: () => void;
  onSelectBriefsStyle: (style: BriefsStyleId) => void;
  onSelectBriefsColor: (color: BriefsColorId) => void;
  onSelectBriefsCoverage: (coverage: BriefsCoverageId) => void;
  onSelectBriefsMode: (mode: BriefsModeId) => void;
  onSelectPerineumSheen: (sheen: PerineumSheenId) => void;
  onSelectBraStyle: (style: BriefsStyleId) => void;
  onSelectBraColor: (color: BriefsColorId) => void;
  onSelectBraMode: (mode: BraModeId) => void;
  onSelectBustPreset: (preset: BustPresetId) => void;
  onSelectBody: (body: BodyPresetId) => void;
  onSelectPose: (pose: PosePresetId) => void;
  onSelectFootwear: (mode: FootwearMode) => void;
  onSelectCamera: (cam: CameraPresetId) => void;
  onSelectPerineumView: () => void;
  onSelectLighting: (light: LightingPresetId) => void;
  onToggleWind: () => void;
  onUndo: () => void;
  onReset: () => void;
  onToggleAudio: () => void;
  onToggleDock: () => void;
}

type DockTab = 'styles' | 'tear' | 'wardrobe';

function SwatchPreview({
  pattern,
  primary,
  secondary,
}: {
  pattern: string;
  primary: string;
  secondary: string;
}) {
  if (pattern === 'fishnet_wide' || pattern === 'fishnet_fine') {
    const gap = pattern === 'fishnet_wide' ? 8 : 5;
    return (
      <span
        className="w-7 h-7 rounded-md shrink-0 border border-white/15 block overflow-hidden"
        style={{
          backgroundColor: secondary,
          backgroundImage: `repeating-linear-gradient(45deg, ${primary} 0 1.5px, transparent 1.5px ${gap}px), repeating-linear-gradient(-45deg, ${primary} 0 1.5px, transparent 1.5px ${gap}px)`,
        }}
        aria-hidden="true"
      />
    );
  }
  if (pattern === 'polka') {
    return (
      <span
        className="w-7 h-7 rounded-md shrink-0 border border-white/15 block"
        style={{
          backgroundColor: secondary,
          backgroundImage: `radial-gradient(${primary} 28%, transparent 32%), linear-gradient(135deg, ${primary}bb, ${secondary}66)`,
          backgroundSize: '8px 8px, 100% 100%',
        }}
        aria-hidden="true"
      />
    );
  }
  if (pattern === 'garter_lace') {
    return (
      <span
        className="w-7 h-7 rounded-md shrink-0 border border-white/15 block"
        style={{
          background: `linear-gradient(90deg, transparent 43%, ${primary} 43% 57%, transparent 57%), linear-gradient(180deg, ${secondary} 0 34%, ${primary} 34% 52%, ${primary}cc 100%)`,
        }}
        aria-hidden="true"
      />
    );
  }
  if (pattern === 'floral_lace') {
    return (
      <span
        className="w-7 h-7 rounded-md shrink-0 border border-white/15 block"
        style={{
          backgroundColor: secondary,
          backgroundImage: `radial-gradient(circle, ${primary} 36%, transparent 38%), radial-gradient(circle, ${primary}aa 22%, transparent 26%)`,
          backgroundPosition: '0 0, 5px 5px',
          backgroundSize: '10px 10px',
        }}
        aria-hidden="true"
      />
    );
  }
  if (pattern === 'seam') {
    return (
      <span
        className="w-7 h-7 rounded-md shrink-0 border border-white/15 block"
        style={{
          background: `linear-gradient(90deg, ${primary}cc 0 43%, #08070a 43% 57%, ${primary}cc 57% 100%)`,
        }}
        aria-hidden="true"
      />
    );
  }
  return (
    <span
      className="w-7 h-7 rounded-md shrink-0 border border-white/15 block"
      style={{
        background: `linear-gradient(135deg, ${primary} 15%, ${secondary} 100%)`,
      }}
      aria-hidden="true"
    />
  );
}

function resolveSensoryPhrase(props: ControlDockProps): string {
  if (props.activeCamera === 'perineum_gusset') {
    return props.briefsCoverage === 'high_cut'
      ? '全掀 · 高叉裆布特写'
      : '全掀 · 裆布特写';
  }
  if (props.activeCamera === 'perineum_release') {
    return '褪至一侧 · 布边与压痕';
  }
  if (props.activeCamera === 'perineum_bare') {
    return props.perineumSheen === 'dewy'
      ? '会阴特写 · 微湿柔光'
      : '会阴特写 · 干爽柔光';
  }
  if (props.activeCamera === 'foot') {
    return props.footwearMode === 'barefoot'
      ? '足部特写 · 赤足五趾与足弓'
      : '足部特写 · 漆皮尖头细跟';
  }
  if (props.cleftSpread > 0.08) {
    return '臀峰微拉 · 沟壁进光';
  }
  if (props.briefsMode === 'peel_side') {
    return '底裤褪一侧 · 边缘微卷';
  }
  if (props.briefsMode === 'mid_thigh') {
    return '底裤褪至大腿 · 勒痕回弹';
  }
  if (props.briefsMode === 'off') {
    return '底裤已褪去 · 会阴进光';
  }
  if (props.topLiftMode === 'open') {
    if (props.braMode === 'straps_down') return '衬衫敞开 · 肩带滑落';
    if (props.braMode === 'off') return '衬衫敞开 · 勒痕尚在';
    return '衬衫敞开 · 肩带仍在';
  }
  if (props.topLiftMode === 'hem_up') {
    return '下摆上卷 · 下围进光';
  }
  if (props.topLiftMode === 'hidden') {
    return props.braMode === 'straps_down' ? '肩带滑落 · 锁骨入画' : '上装已收 · 剪影贴肤';
  }
  if (props.skirtLiftMode !== 'draped') {
    if (props.briefsCoverage === 'high_cut') return '裙摆已挂住 · 高叉可拉';
    return '裙摆已挂住 · 后缝进光';
  }
  return '可撩裙掀衣 · 拖拽褪一侧 · 滚轮微距';
}

export function ControlDock(props: ControlDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab>('styles');

  const currentStyleCfg =
    STOCKING_STYLES.find((s) => s.id === props.activeStyle) ?? STOCKING_STYLES[0];
  const isFishnet =
    currentStyleCfg.pattern === 'fishnet_wide' ||
    currentStyleCfg.pattern === 'fishnet_fine';
  const sensoryPhrase = resolveSensoryPhrase(props);
  const perineumAllowed = isPerineumCameraAllowed(props.skirtLiftMode, props.briefsMode);
  const perineumActive = props.activeCamera.startsWith('perineum_');
  const perineumLabel =
    props.activeCamera === 'perineum_gusset'
      ? '裆布特写'
      : props.activeCamera === 'perineum_release'
        ? '褪边特写'
        : '会阴特写';
  const standardCameras = CAMERA_PRESETS.filter((c) => !c.isPerineum);

  return (
    <>
      {/* Minimal Top-Left Editorial Title & Sensory Readout */}
      <header className="pointer-events-none fixed top-4 left-4 sm:top-5 sm:left-6 z-20 flex flex-col gap-1 max-w-[calc(100vw-2rem)]">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight whitespace-nowrap text-[#f7f1eb]">
            丝韵工坊
          </h1>
          <span className="text-xs font-medium whitespace-nowrap hidden sm:inline text-[#e5dbd2]/80">
            Atelier Silk · 高定棚拍试衣间
          </span>
        </div>
        <div
          className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs font-medium rounded-md px-2.5 py-1 w-fit border text-[#f3ebe3] bg-[#181416]/84 border-white/12"
          data-testid="status-summary"
        >
          <span className="whitespace-nowrap">{currentStyleCfg.name}</span>
          <span aria-hidden="true" className="opacity-45">
            ·
          </span>
          <span className="tabular-nums whitespace-nowrap">
            {isFishnet ? currentStyleCfg.shortName : `${props.denier}D`}
          </span>
          <span aria-hidden="true" className="opacity-45">
            ·
          </span>
          <span className="tabular-nums whitespace-nowrap" data-testid="integrity-readout">
            完好度{' '}
            {props.integrity.tearCount > 0 && props.integrity.overall > 99.0
              ? props.integrity.overall.toFixed(1)
              : Math.round(props.integrity.overall)}
            %
          </span>
          {props.tension > 0.04 ? (
            <>
              <span aria-hidden="true" className="opacity-45">
                ·
              </span>
              <span
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
                data-testid="tension-readout"
              >
                <span className="tabular-nums text-[#f2b885]">
                  张力 {Math.min(100, Math.round(props.tension * 100))}%
                </span>
                <span
                  className="w-16 h-1.5 rounded-full bg-white/15 overflow-hidden block"
                  aria-hidden="true"
                >
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.round(props.tension * 100))}%`,
                      backgroundColor: props.tension > 0.72 ? '#e6765c' : '#e4b386',
                    }}
                  />
                </span>
              </span>
            </>
          ) : (
            <>
              <span aria-hidden="true" className="opacity-45 hidden md:inline">
                ·
              </span>
              <span
                className="text-[#e8c6a6] whitespace-nowrap hidden md:inline"
                data-testid="sensory-readout"
              >
                {sensoryPhrase}
              </span>
            </>
          )}
        </div>
      </header>

      {/* Unified Collapsible Bottom Control Dock (Zero Mid-Screen Occlusion, No backdrop-filter) */}
      <div className="fixed bottom-3 sm:bottom-5 left-1/2 -translate-x-1/2 z-20 w-[min(980px,96vw)] flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={props.onToggleDock}
          aria-expanded={!props.dockCollapsed}
          aria-label={props.dockCollapsed ? '展开控制面板' : '收起控制面板'}
          className="pointer-events-auto mb-1.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-t-lg rounded-b-md bg-[#1a1618]/92 hover:bg-[#262023] text-[#efe7df] border border-[#e6d5c5]/18 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {props.dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5 text-[#dfb995]" aria-hidden="true" />
              <span>展开面板</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5 text-[#dfb995]" aria-hidden="true" />
              <span>收起面板</span>
            </>
          )}
        </button>

        <section
          aria-label="丝袜模拟器控制台"
          className={`pointer-events-auto w-full rounded-xl bg-[#181416]/94 border border-[#e6d5c5]/16 text-[#f3ece6] shadow-[0_14px_40px_rgba(0,0,0,0.42)] transition-transform duration-200 ease-out ${
            props.dockCollapsed
              ? 'translate-y-[125%] opacity-0 pointer-events-none h-0 overflow-hidden border-0'
              : 'translate-y-0 opacity-100'
          }`}
        >
          {/* Row 1: Interaction Mode + Tabs + Quick Garment & Utility */}
          <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-white/10 overflow-x-auto atelier-scroll">
            <div
              className="flex items-center gap-1 bg-white/6 p-0.5 rounded-lg shrink-0"
              role="group"
              aria-label="交互模式"
            >
              <button
                type="button"
                onClick={() => props.onChangeMode('tear')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  props.interactionMode === 'tear'
                    ? 'bg-[#c99570] text-[#171214]'
                    : 'text-[#d9cfc6] hover:text-white'
                }`}
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>拉扯撕裂</span>
              </button>
              <button
                type="button"
                onClick={() => props.onChangeMode('orbit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  props.interactionMode === 'orbit'
                    ? 'bg-[#e6dcd3] text-[#171214]'
                    : 'text-[#d9cfc6] hover:text-white'
                }`}
              >
                <Hand className="w-3.5 h-3.5" aria-hidden="true" />
                <span>旋转观景</span>
              </button>
            </div>

            <nav className="flex items-center gap-1 shrink-0" aria-label="功能分区">
              <button
                type="button"
                onClick={() => setActiveTab('styles')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'styles'
                    ? 'bg-white/14 text-white'
                    : 'text-[#bfb4aa] hover:text-white'
                }`}
              >
                丝袜款式
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('tear')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'tear'
                    ? 'bg-white/14 text-white'
                    : 'text-[#bfb4aa] hover:text-white'
                }`}
              >
                撕裂与抽丝
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('wardrobe')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'wardrobe'
                    ? 'bg-white/14 text-white'
                    : 'text-[#bfb4aa] hover:text-white'
                }`}
              >
                姿态与穿搭
              </button>
            </nav>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={props.onQuickToggleTopLift}
                aria-pressed={props.topLiftMode !== 'draped'}
                aria-label={props.topLiftMode === 'draped' ? '一键敞开衬衫' : '合上衬衫'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  props.topLiftMode !== 'draped'
                    ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                    : 'bg-white/8 border-transparent hover:bg-white/14 text-[#f0e8e0]'
                }`}
              >
                <Shirt className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{props.topLiftMode === 'draped' ? '敞衣' : '合衣'}</span>
              </button>
              <button
                type="button"
                onClick={props.onQuickToggleSkirtLift}
                aria-pressed={props.skirtLiftMode !== 'draped'}
                aria-label={props.skirtLiftMode === 'draped' ? '一键撩起裙摆' : '放下裙摆'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  props.skirtLiftMode !== 'draped'
                    ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                    : 'bg-white/8 border-transparent hover:bg-white/14 text-[#f0e8e0]'
                }`}
              >
                {props.skirtLiftMode === 'draped' ? (
                  <>
                    <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>撩裙</span>
                  </>
                ) : (
                  <>
                    <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>放裙</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={props.onUndo}
                disabled={props.integrity.tearCount === 0}
                aria-label="撤销上一步撕裂"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-white/8 hover:bg-white/14 disabled:opacity-35 disabled:cursor-not-allowed text-[#f0e8e0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>撤销</span>
              </button>
              <button
                type="button"
                onClick={props.onReset}
                aria-label="换新丝袜并修复全部破损"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-white/8 hover:bg-white/14 text-[#f0e8e0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>换新</span>
              </button>
              <button
                type="button"
                onClick={props.onToggleAudio}
                aria-label={props.audioEnabled ? '静音撕裂音效' : '开启撕裂音效'}
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-white/8 hover:bg-white/14 text-[#e5d9ce] transition-colors shrink-0 cursor-pointer"
              >
                {props.audioEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Row 2: Active Tab Content */}
          <div className="px-3 sm:px-4 py-2.5">
            {activeTab === 'styles' && (
              <div className="flex flex-col gap-2.5">
                <div
                  className="flex items-center gap-2 overflow-x-auto pb-1 atelier-scroll"
                  role="radiogroup"
                  aria-label="选择丝袜款式"
                >
                  {STOCKING_STYLES.map((style) => {
                    const selected = style.id === props.activeStyle;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => props.onSelectStyle(style.id)}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors shrink-0 cursor-pointer ${
                          selected
                            ? 'bg-[#e6cbb3]/16 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d8cec5] hover:bg-white/8 hover:border-white/20'
                        }`}
                      >
                        <SwatchPreview
                          pattern={style.pattern}
                          primary={style.swatchPrimary}
                          secondary={style.swatchSecondary}
                        />
                        <span className="flex flex-col leading-tight">
                          <span className="text-xs font-medium whitespace-nowrap">
                            {style.name}
                          </span>
                          <span className="text-[11px] text-[#b4a9a0] whitespace-nowrap">
                            {style.subtitle}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2 pt-0.5">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="denier-slider"
                      className="text-xs text-[#cfc4ba] whitespace-nowrap shrink-0"
                    >
                      丹尼透肤
                    </label>
                    <input
                      id="denier-slider"
                      type="range"
                      min={5}
                      max={120}
                      step={1}
                      value={props.denier}
                      disabled={isFishnet}
                      onChange={(e) => props.onChangeDenier(Number(e.target.value))}
                      className="atelier-slider flex-1 disabled:opacity-35"
                    />
                    <span className="text-xs font-medium tabular-nums text-[#e6cbb3] w-9 text-right shrink-0">
                      {props.denier}D
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="gloss-slider"
                      className="text-xs text-[#cfc4ba] whitespace-nowrap shrink-0"
                    >
                      油亮反光
                    </label>
                    <input
                      id="gloss-slider"
                      type="range"
                      min={40}
                      max={220}
                      step={5}
                      value={Math.round(props.glossMultiplier * 100)}
                      onChange={(e) =>
                        props.onChangeGloss(Number(e.target.value) / 100)
                      }
                      className="atelier-slider flex-1"
                    />
                    <span className="text-xs font-medium tabular-nums text-[#e6cbb3] w-10 text-right shrink-0">
                      {Math.round(props.glossMultiplier * 100)}%
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="elasticity-slider"
                      className="text-xs text-[#cfc4ba] whitespace-nowrap shrink-0"
                    >
                      弹性韧性
                    </label>
                    <input
                      id="elasticity-slider"
                      type="range"
                      min={20}
                      max={100}
                      step={5}
                      value={props.elasticity}
                      onChange={(e) => props.onChangeElasticity(Number(e.target.value))}
                      className="atelier-slider flex-1"
                    />
                    <span className="text-xs font-medium tabular-nums text-[#e6cbb3] w-9 text-right shrink-0">
                      {props.elasticity}%
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1 border-t border-white/8 overflow-x-auto atelier-scroll">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Palette className="w-3.5 h-3.5 text-[#dfb995] shrink-0" aria-hidden="true" />
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      自由调色
                    </span>
                    {DYE_SWATCHES.map((swatch) => {
                      const active =
                        swatch.hex === null
                          ? props.customDye === null
                          : props.customDye?.toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          onClick={() => props.onChangeCustomDye(swatch.hex)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                              : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                          }`}
                        >
                          {swatch.hex && (
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0"
                              style={{ backgroundColor: swatch.hex }}
                              aria-hidden="true"
                            />
                          )}
                          <span>{swatch.label}</span>
                        </button>
                      );
                    })}
                    <label
                      htmlFor="custom-dye-picker"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border border-white/15 bg-white/6 hover:bg-white/12 text-[#e6dcd3] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <input
                        id="custom-dye-picker"
                        type="color"
                        aria-label="自定义丝袜颜色"
                        value={props.customDye ?? '#5c1422'}
                        onChange={(e) => props.onChangeCustomDye(e.target.value)}
                        className="w-3.5 h-3.5 rounded-sm bg-transparent border-0 p-0 cursor-pointer"
                      />
                      <span>自选色</span>
                    </label>
                  </div>

                  <div className="hidden md:flex items-center gap-2 text-xs text-[#b7aca2] shrink-0">
                    <span>左腿 {Math.round(props.integrity.left)}%</span>
                    <span aria-hidden="true">·</span>
                    <span>右腿 {Math.round(props.integrity.right)}%</span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'tear' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto atelier-scroll">
                  <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0">
                    撕裂手法
                  </span>
                  <button
                    type="button"
                    data-testid="tear-tool-rip"
                    onClick={() => props.onSelectTool('rip')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      props.tearTool === 'rip'
                        ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                        : 'bg-white/5 border-white/10 text-[#dfd6ce] hover:bg-white/10'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>弹性拉破</span>
                  </button>
                  <button
                    type="button"
                    data-testid="tear-tool-shred"
                    onClick={() => props.onSelectTool('shred')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      props.tearTool === 'shred'
                        ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                        : 'bg-white/5 border-white/10 text-[#dfd6ce] hover:bg-white/10'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>大块扯碎</span>
                  </button>
                  <button
                    type="button"
                    data-testid="tear-tool-snag"
                    onClick={() => props.onSelectTool('snag')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      props.tearTool === 'snag'
                        ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                        : 'bg-white/5 border-white/10 text-[#dfd6ce] hover:bg-white/10'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>指甲勾丝</span>
                  </button>
                  <button
                    type="button"
                    data-testid="tear-tool-slash"
                    onClick={() => props.onSelectTool('slash')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      props.tearTool === 'slash'
                        ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                        : 'bg-white/5 border-white/10 text-[#dfd6ce] hover:bg-white/10'
                    }`}
                  >
                    <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>利刃划口</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                  <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-1">
                    破损阶段
                  </span>
                  {TEAR_STAGE_PRESETS.map((stage) => {
                    const active = props.activeStage === stage.id;
                    return (
                      <button
                        key={stage.id}
                        type="button"
                        data-testid={`tear-stage-${stage.id}`}
                        onClick={() => props.onSelectStage(stage.id)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {stage.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={props.onReset}
                    data-testid="reset-stockings-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#e2b898]/40 bg-white/8 hover:bg-white/14 text-[#f5e6d8] transition-colors whitespace-nowrap shrink-0 cursor-pointer ml-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>重置丝袜</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'wardrobe' && (
              <div className="flex flex-col gap-1.5">
                {/* Row 1: 4-State White Shirt + Footwear + Bust Preset */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                    <Shirt className="w-3.5 h-3.5 text-[#dfb995] shrink-0" aria-hidden="true" />
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      白衬衫
                    </span>
                    {TOP_LIFT_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`top-lift-${m.id}`}
                        onClick={() => props.onSelectTopLift(m.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.topLiftMode === m.id
                            ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto atelier-scroll">
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                        鞋履
                      </span>
                      {FOOTWEAR_MODES.map((fw) => (
                        <button
                          key={fw.id}
                          type="button"
                          data-testid={`footwear-${fw.id}`}
                          onClick={() => props.onSelectFootwear(fw.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            props.footwearMode === fw.id
                              ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                              : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                          }`}
                        >
                          {fw.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                        胸型
                      </span>
                      {BUST_PRESETS.map((bp) => (
                        <button
                          key={bp.id}
                          type="button"
                          onClick={() => props.onSelectBustPreset(bp.id)}
                          className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            props.bustPreset === bp.id
                              ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                              : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                          }`}
                        >
                          {bp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Row 1b: Independent Bra Styling (Clothed Mode + Material + Color) */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 pt-1 border-t border-white/8">
                  <div className="flex items-center gap-2 overflow-x-auto atelier-scroll">
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                        文胸
                      </span>
                      {BRA_MODES.map((bm) => (
                        <button
                          key={bm.id}
                          type="button"
                          data-testid={`bra-mode-${bm.id}`}
                          onClick={() => props.onSelectBraMode(bm.id)}
                          className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            props.braMode === bm.id
                              ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                              : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                          }`}
                        >
                          {bm.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                        材质
                      </span>
                      {BRIEFS_STYLES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          data-testid={`bra-style-${st.id}`}
                          onClick={() => props.onSelectBraStyle(st.id)}
                          className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            props.braStyle === st.id
                              ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                              : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      文胸配色
                    </span>
                    {BRIEFS_COLORS.map((col) => (
                      <button
                        key={col.id}
                        type="button"
                        data-testid={`bra-color-${col.id}`}
                        onClick={() => props.onSelectBraColor(col.id)}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.braColor === col.id
                            ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/35 shrink-0"
                          style={{ backgroundColor: col.hex }}
                          aria-hidden="true"
                        />
                        <span>{col.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Row 2: Skirt Lift-Lock Controls + Skirt Fabrics */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 pt-1 border-t border-white/8">
                  <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                    <ArrowUp className="w-3.5 h-3.5 text-[#dfb995] shrink-0" aria-hidden="true" />
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      裙摆状态
                    </span>
                    {SKIRT_LIFT_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`skirt-lift-${m.id}`}
                        onClick={() => props.onSelectSkirtLift(m.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.skirtLiftMode === m.id
                            ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      百褶裙
                    </span>
                    {SKIRT_STYLES.map((sk) => (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() => props.onSelectSkirt(sk.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.activeSkirt === sk.id
                            ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-sm border border-white/25 shrink-0"
                          style={{
                            background: `linear-gradient(135deg, ${sk.swatchA} 55%, ${sk.swatchB} 55%)`,
                          }}
                          aria-hidden="true"
                        />
                        <span>{sk.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Row 3: Lingerie Material + Rear Cut (Full-Back / High-Cut) + Color Swatches */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 pt-1 border-t border-white/8">
                  <div className="flex items-center gap-2 overflow-x-auto atelier-scroll">
                    <div className="flex items-center gap-1 shrink-0">
                      <Heart className="w-3.5 h-3.5 text-[#dfb995] shrink-0" aria-hidden="true" />
                      <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                        底裤材质
                      </span>
                      {BRIEFS_STYLES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => props.onSelectBriefsStyle(st.id)}
                          className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            props.briefsStyle === st.id
                              ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                              : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                        后幅版型
                      </span>
                      {BRIEFS_COVERAGES.map((cov) => (
                        <button
                          key={cov.id}
                          type="button"
                          onClick={() => props.onSelectBriefsCoverage(cov.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            props.briefsCoverage === cov.id
                              ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                              : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                          }`}
                        >
                          {cov.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      底裤配色
                    </span>
                    {BRIEFS_COLORS.map((col) => (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => props.onSelectBriefsColor(col.id)}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.briefsColor === col.id
                            ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/35 shrink-0"
                          style={{ backgroundColor: col.hex }}
                          aria-hidden="true"
                        />
                        <span>{col.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Row 3b: 4-State Briefs Mode + Perineum Macro Skin Sheen */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 pt-1 border-t border-white/8">
                  <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      底裤状态
                    </span>
                    {BRIEFS_MODES.map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        data-testid={`briefs-mode-${bm.id}`}
                        onClick={() => props.onSelectBriefsMode(bm.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.briefsMode === bm.id
                            ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {bm.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      特写质感
                    </span>
                    {PERINEUM_SHEEN_MODES.map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        data-testid={`perineum-sheen-${sh.id}`}
                        onClick={() => props.onSelectPerineumSheen(sh.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.perineumSheen === sh.id
                            ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {sh.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Row 4: Multi-Pose Switcher + Body/Skin */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 pt-1 border-t border-white/8">
                  <div className="flex items-center gap-1.5 overflow-x-auto atelier-scroll">
                    <Footprints className="w-3.5 h-3.5 text-[#dfb995] shrink-0" aria-hidden="true" />
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      人物姿态
                    </span>
                    {POSE_PRESETS.map((pose) => (
                      <button
                        key={pose.id}
                        type="button"
                        onClick={() => props.onSelectPose(pose.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.activePose === pose.id
                            ? 'bg-[#c99570] border-[#e2b898] text-[#171214]'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {pose.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto atelier-scroll">
                    <User className="w-3.5 h-3.5 text-[#dfb995] shrink-0" aria-hidden="true" />
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      肤色体型
                    </span>
                    {BODY_PRESETS.map((body) => (
                      <button
                        key={body.id}
                        type="button"
                        onClick={() => props.onSelectBody(body.id)}
                        className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.activeBody === body.id
                            ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {body.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Row 5: All 7 Camera Presets + Lighting & Breeze */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 pt-1 border-t border-white/8">
                  <div className="flex items-center gap-1 overflow-x-auto atelier-scroll">
                    <Camera className="w-3.5 h-3.5 text-[#dfb995] shrink-0" aria-hidden="true" />
                    <span className="text-xs text-[#b9aea4] whitespace-nowrap shrink-0 mr-0.5">
                      镜头视角
                    </span>
                    {standardCameras.map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        data-testid={`camera-${cam.id}`}
                        onClick={() => props.onSelectCamera(cam.id)}
                        className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.activeCamera === cam.id
                            ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      data-testid="perineum-camera-btn"
                      disabled={!perineumAllowed}
                      title={
                        perineumAllowed
                          ? '85-100mm 微俯棚拍特写（随底裤状态自动切裆布/褪边/会阴）'
                          : '需先全掀或隐藏裙摆后解锁会阴特写'
                      }
                      onClick={props.onSelectPerineumView}
                      className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                        perineumActive
                          ? 'bg-[#c99570] border-[#e2b898] text-[#171214] cursor-pointer'
                          : perineumAllowed
                            ? 'bg-white/6 border-[#e2b898]/40 text-[#f3e1cf] hover:bg-white/12 cursor-pointer'
                            : 'bg-white/4 border-white/8 text-[#8f857e] opacity-45 cursor-not-allowed'
                      }`}
                    >
                      {perineumLabel}
                    </button>
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto atelier-scroll">
                    <Sun className="w-3.5 h-3.5 text-[#dfb995] shrink-0" aria-hidden="true" />
                    {LIGHTING_PRESETS.map((light) => (
                      <button
                        key={light.id}
                        type="button"
                        onClick={() => props.onSelectLighting(light.id)}
                        className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          props.activeLighting === light.id
                            ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                            : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                        }`}
                      >
                        {light.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={props.onToggleWind}
                      aria-pressed={props.windEnabled}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        props.windEnabled
                          ? 'bg-[#e6cbb3]/20 border-[#dfb995] text-white'
                          : 'bg-white/4 border-white/10 text-[#d3c9c0] hover:bg-white/10'
                      }`}
                    >
                      <Wind className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>微风</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

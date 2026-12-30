import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import {
  resolvePerineumCamera,
} from './simulation/anatomyMath';
import {
  STOCKING_STYLE_MAP,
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
} from './simulation/hosieryCatalog';
import type { IntegrityStats } from './simulation/elasticPhysics';
import { StudioScene } from './three/StudioScene';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<StudioScene | null>(null);

  const [activeStyle, setActiveStyle] = useState<StockingStyleId>('black_sheer');
  const [denier, setDenier] = useState<number>(
    STOCKING_STYLE_MAP.black_sheer.defaultDenier
  );
  const [customDye, setCustomDye] = useState<string | null>(null);
  const [glossMultiplier, setGlossMultiplier] = useState<number>(1.0);
  const [elasticity, setElasticity] = useState<number>(65);
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('tear');
  const [tearTool, setTearTool] = useState<TearToolId>('rip');
  const [activeStage, setActiveStage] = useState<TearStageId | 'custom'>('intact');
  const [activeSkirt, setActiveSkirt] = useState<SkirtStyleId>('noir_stripe');
  const [skirtLiftMode, setSkirtLiftMode] = useState<SkirtLiftMode>('draped');
  const [topLiftMode, setTopLiftMode] = useState<TopLiftMode>('draped');
  const [briefsStyle, setBriefsStyle] = useState<BriefsStyleId>('lace');
  const [briefsColor, setBriefsColor] = useState<BriefsColorId>('ivory');
  const [briefsCoverage, setBriefsCoverage] = useState<BriefsCoverageId>('full_back');
  const [briefsMode, setBriefsMode] = useState<BriefsModeId>('on');
  const [perineumSheen, setPerineumSheen] = useState<PerineumSheenId>('dry');
  const [braStyle, setBraStyle] = useState<BriefsStyleId>('lace');
  const [braColor, setBraColor] = useState<BriefsColorId>('ivory');
  const [braMode, setBraMode] = useState<BraModeId>('on');
  const [bustPreset, setBustPreset] = useState<BustPresetId>('balanced');
  const [cleftSpread, setCleftSpread] = useState<number>(0);
  const [activeBody, setActiveBody] = useState<BodyPresetId>('classic');
  const [activePose, setActivePose] = useState<PosePresetId>('stand');
  const [footwearMode, setFootwearMode] = useState<FootwearMode>('heels');
  const [activeCamera, setActiveCamera] = useState<CameraPresetId>('full');
  const [activeLighting, setActiveLighting] = useState<LightingPresetId>('studio');
  const [windEnabled, setWindEnabled] = useState<boolean>(true);
  const [tension, setTension] = useState<number>(0);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(true);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [integrity, setIntegrity] = useState<IntegrityStats>({
    left: 100,
    right: 100,
    overall: 100,
    tearCount: 0,
    damageVersion: 0,
  });

  const lastTensionUpdateRef = useRef(0);

  // Mount Three.js WebGLRenderer & scene once in isolated ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const studio = new StudioScene(mount, {
      onIntegrityChange: (stats) => {
        setIntegrity(stats);
      },
      onActiveTearChange: (tearing) => {
        if (tearing) setActiveStage('custom');
      },
      onTensionChange: (val) => {
        const now = performance.now();
        if (val === 0 || now - lastTensionUpdateRef.current >= 95) {
          lastTensionUpdateRef.current = now;
          setTension(val);
        }
      },
      onSkirtLiftChange: (mode) => {
        setSkirtLiftMode(mode);
      },
      onTopLiftChange: (mode) => {
        setTopLiftMode(mode);
      },
      onBriefsModeChange: (mode) => {
        setBriefsMode(mode);
      },
      onCameraChange: (cam) => {
        setActiveCamera(cam);
      },
      onCleftSpreadChange: (spread) => {
        setCleftSpread(spread);
      },
      onWebGLContextLost: (lost) => {
        setContextLost(lost);
      },
    });
    sceneRef.current = studio;

    return () => {
      studio.dispose();
      sceneRef.current = null;
    };
  }, []);

  const handleSelectStyle = useCallback((style: StockingStyleId) => {
    const nextDenier = STOCKING_STYLE_MAP[style].defaultDenier;
    setActiveStyle(style);
    setDenier(nextDenier);
    sceneRef.current?.setStyle(style, nextDenier);
  }, []);

  const handleChangeDenier = useCallback((next: number) => {
    setDenier(next);
    sceneRef.current?.setDenier(next);
  }, []);

  const handleChangeCustomDye = useCallback((hex: string | null) => {
    setCustomDye(hex);
    sceneRef.current?.setCustomDye(hex);
  }, []);

  const handleChangeGloss = useCallback((next: number) => {
    setGlossMultiplier(next);
    sceneRef.current?.setGlossMultiplier(next);
  }, []);

  const handleChangeElasticity = useCallback((next: number) => {
    setElasticity(next);
    sceneRef.current?.setElasticity(next);
  }, []);

  const handleChangeMode = useCallback((mode: InteractionMode) => {
    setInteractionMode(mode);
    sceneRef.current?.setInteractionMode(mode);
  }, []);

  const handleSelectTool = useCallback((tool: TearToolId) => {
    setTearTool(tool);
    setInteractionMode('tear');
    sceneRef.current?.setTearTool(tool);
    sceneRef.current?.setInteractionMode('tear');
  }, []);

  const handleSelectStage = useCallback((stage: TearStageId) => {
    setActiveStage(stage);
    sceneRef.current?.applyTearStage(stage);
  }, []);

  const handleSelectSkirt = useCallback((skirt: SkirtStyleId) => {
    setActiveSkirt(skirt);
    sceneRef.current?.setSkirtStyle(skirt);
  }, []);

  const handleSelectSkirtLift = useCallback((mode: SkirtLiftMode) => {
    setSkirtLiftMode(mode);
    sceneRef.current?.setSkirtLiftMode(mode);
  }, []);

  const handleQuickToggleSkirtLift = useCallback(() => {
    setSkirtLiftMode((prev) => {
      const next: SkirtLiftMode = prev === 'draped' ? 'full_lift' : 'draped';
      sceneRef.current?.setSkirtLiftMode(next);
      return next;
    });
  }, []);

  const handleSelectTopLift = useCallback((mode: TopLiftMode) => {
    setTopLiftMode(mode);
    sceneRef.current?.setTopLiftMode(mode);
  }, []);

  const handleQuickToggleTopLift = useCallback(() => {
    setTopLiftMode((prev) => {
      const next: TopLiftMode = prev === 'draped' ? 'open' : 'draped';
      sceneRef.current?.setTopLiftMode(next);
      return next;
    });
  }, []);

  const handleSelectBriefsStyle = useCallback((style: BriefsStyleId) => {
    setBriefsStyle(style);
    sceneRef.current?.setBriefsStyle(style);
  }, []);

  const handleSelectBriefsColor = useCallback((color: BriefsColorId) => {
    setBriefsColor(color);
    sceneRef.current?.setBriefsColor(color);
  }, []);

  const handleSelectBriefsCoverage = useCallback((coverage: BriefsCoverageId) => {
    setBriefsCoverage(coverage);
    sceneRef.current?.setBriefsCoverage(coverage);
  }, []);

  const handleSelectBriefsMode = useCallback((mode: BriefsModeId) => {
    setBriefsMode(mode);
    sceneRef.current?.setBriefsMode(mode);
  }, []);

  const handleSelectPerineumSheen = useCallback((sheen: PerineumSheenId) => {
    setPerineumSheen(sheen);
    sceneRef.current?.setPerineumSheen(sheen);
  }, []);

  const handleSelectBraStyle = useCallback((style: BriefsStyleId) => {
    setBraStyle(style);
    sceneRef.current?.setBraStyle(style);
  }, []);

  const handleSelectBraColor = useCallback((color: BriefsColorId) => {
    setBraColor(color);
    sceneRef.current?.setBraColor(color);
  }, []);

  const handleSelectBraMode = useCallback((mode: BraModeId) => {
    setBraMode(mode);
    sceneRef.current?.setBraMode(mode);
  }, []);

  const handleSelectBustPreset = useCallback((preset: BustPresetId) => {
    setBustPreset(preset);
    sceneRef.current?.setBustPreset(preset);
  }, []);

  const handleSelectBody = useCallback((body: BodyPresetId) => {
    setActiveBody(body);
    sceneRef.current?.setBodyPreset(body);
  }, []);

  const handleSelectPose = useCallback((pose: PosePresetId) => {
    setActivePose(pose);
    sceneRef.current?.setPose(pose);
  }, []);

  const handleSelectFootwear = useCallback((mode: FootwearMode) => {
    setFootwearMode(mode);
    sceneRef.current?.setFootwearMode(mode);
  }, []);

  const handleSelectCamera = useCallback((cam: CameraPresetId) => {
    setActiveCamera(cam);
    sceneRef.current?.setCameraPreset(cam);
  }, []);

  const handleSelectPerineumView = useCallback(() => {
    const resolved = resolvePerineumCamera(skirtLiftMode, briefsMode);
    if (!resolved) return;
    setActiveCamera(resolved);
    sceneRef.current?.setCameraPreset(resolved);
  }, [skirtLiftMode, briefsMode]);

  const handleSelectLighting = useCallback((light: LightingPresetId) => {
    setActiveLighting(light);
    sceneRef.current?.setLightingPreset(light);
  }, []);

  const handleToggleWind = useCallback(() => {
    setWindEnabled((prev) => {
      const next = !prev;
      sceneRef.current?.setWindEnabled(next);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setActiveStage('custom');
    sceneRef.current?.undoTear();
  }, []);

  const handleReset = useCallback(() => {
    setActiveStage('intact');
    sceneRef.current?.resetTears();
  }, []);

  const handleToggleAudio = useCallback(() => {
    setAudioEnabled((prev) => {
      const next = !prev;
      sceneRef.current?.setAudioEnabled(next);
      return next;
    });
  }, []);

  const handleToggleDock = useCallback(() => {
    setDockCollapsed((prev) => !prev);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'h') {
        setDockCollapsed((prev) => !prev);
      } else if (key === 'z') {
        handleUndo();
      } else if (key === 'r') {
        handleReset();
      } else if (key === 't') {
        setInteractionMode((prev) => {
          const next = prev === 'tear' ? 'orbit' : 'tear';
          sceneRef.current?.setInteractionMode(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleReset, handleUndo]);

  return (
    <main
      className="relative w-screen h-screen overflow-hidden bg-[#5d5755] select-none"
      data-style={activeStyle}
      data-skirt={activeSkirt}
      data-skirt-lift={skirtLiftMode}
      data-top-lift={topLiftMode}
      data-bra={braMode}
      data-bra-style={braStyle}
      data-bra-color={braColor}
      data-bust={bustPreset}
      data-briefs-style={briefsStyle}
      data-briefs-color={briefsColor}
      data-briefs-coverage={briefsCoverage}
      data-briefs-mode={briefsMode}
      data-perineum-sheen={perineumSheen}
      data-cleft-spread={cleftSpread.toFixed(2)}
      data-body={activeBody}
      data-pose={activePose}
      data-footwear={footwearMode}
      data-camera={activeCamera}
      data-view={activeCamera.startsWith('perineum_') ? 'perineum' : activeCamera}
      data-dye={customDye ?? 'default'}
      data-gloss={glossMultiplier.toFixed(2)}
      data-elasticity={elasticity}
      data-mode={interactionMode}
      data-tear-tool={tearTool}
      data-integrity={Math.round(integrity.overall)}
      data-stocking-integrity={(integrity.overall / 100).toFixed(2)}
      data-stocking-damage-version={integrity.damageVersion}
    >
      <div
        ref={canvasMountRef}
        data-testid="studio-canvas-container"
        className="w-full h-full"
      />

      {contextLost && (
        <div
          role="alert"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#181416]/90 text-[#f3ece6] p-6"
        >
          <div className="max-w-sm text-center space-y-2">
            <h2 className="font-display text-xl font-semibold">3D 渲染上下文已暂停</h2>
            <p className="text-sm text-[#cfc4ba]">
              请稍候恢复，或刷新页面以重新初始化 3D 丝袜工坊。
            </p>
          </div>
        </div>
      )}

      <ControlDock
        activeStyle={activeStyle}
        denier={denier}
        customDye={customDye}
        glossMultiplier={glossMultiplier}
        elasticity={elasticity}
        interactionMode={interactionMode}
        tearTool={tearTool}
        activeStage={activeStage}
        activeSkirt={activeSkirt}
        skirtLiftMode={skirtLiftMode}
        topLiftMode={topLiftMode}
        briefsStyle={briefsStyle}
        briefsColor={briefsColor}
        briefsCoverage={briefsCoverage}
        briefsMode={briefsMode}
        perineumSheen={perineumSheen}
        braStyle={braStyle}
        braColor={braColor}
        braMode={braMode}
        bustPreset={bustPreset}
        cleftSpread={cleftSpread}
        activeBody={activeBody}
        activePose={activePose}
        footwearMode={footwearMode}
        activeCamera={activeCamera}
        activeLighting={activeLighting}
        windEnabled={windEnabled}
        tension={tension}
        integrity={integrity}
        audioEnabled={audioEnabled}
        dockCollapsed={dockCollapsed}
        onSelectStyle={handleSelectStyle}
        onChangeDenier={handleChangeDenier}
        onChangeCustomDye={handleChangeCustomDye}
        onChangeGloss={handleChangeGloss}
        onChangeElasticity={handleChangeElasticity}
        onChangeMode={handleChangeMode}
        onSelectTool={handleSelectTool}
        onSelectStage={handleSelectStage}
        onSelectSkirt={handleSelectSkirt}
        onSelectSkirtLift={handleSelectSkirtLift}
        onQuickToggleSkirtLift={handleQuickToggleSkirtLift}
        onSelectTopLift={handleSelectTopLift}
        onQuickToggleTopLift={handleQuickToggleTopLift}
        onSelectBriefsStyle={handleSelectBriefsStyle}
        onSelectBriefsColor={handleSelectBriefsColor}
        onSelectBriefsCoverage={handleSelectBriefsCoverage}
        onSelectBriefsMode={handleSelectBriefsMode}
        onSelectPerineumSheen={handleSelectPerineumSheen}
        onSelectBraStyle={handleSelectBraStyle}
        onSelectBraColor={handleSelectBraColor}
        onSelectBraMode={handleSelectBraMode}
        onSelectBustPreset={handleSelectBustPreset}
        onSelectBody={handleSelectBody}
        onSelectPose={handleSelectPose}
        onSelectFootwear={handleSelectFootwear}
        onSelectCamera={handleSelectCamera}
        onSelectPerineumView={handleSelectPerineumView}
        onSelectLighting={handleSelectLighting}
        onToggleWind={handleToggleWind}
        onUndo={handleUndo}
        onReset={handleReset}
        onToggleAudio={handleToggleAudio}
        onToggleDock={handleToggleDock}
      />
    </main>
  );
}

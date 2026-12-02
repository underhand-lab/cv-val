import { useState, useRef, useCallback, useEffect, useMemo, ChangeEvent, Dispatch, SetStateAction } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CVValData } from '@cv-val/core/data/cvval-data';
import { AnalysisModule } from '@cv-val/gui/types/analysis-module';
import { createDesktopFrameReader, getDesktopVideo } from '@cv-val/gui/browser/desktop-video';
import { useProcessor } from '@cv-val/gui/hooks/useProcessor';
import { convertAnalysisFile } from '../analysis-file-converters';
import { FEATURE_REGISTRY, ALL_AVAILABLE_MODULES } from '../../../FeatureRegistry';
import { openAnalysisDetector } from '@apps/models/desktop';
import { createBrowserCore } from '@apps/models/browser-core';
import { useModelTransfer } from '@apps/models/useModelTransfer';
import { applyPipelineOverlays } from '../pipeline-overlays';
import { PIPELINE_RESULT_LIMIT, readPipelineResult, type PipelineResult } from '@shared/models/pipeline/result';
import type { ModelProgress } from '@shared/models/contract';
import { useTrackBallFrame } from '@apps/features/track-ball/hooks/useTrackBallFrame';
import { useTrackBatFrame } from '@apps/features/track-bat/hooks/useTrackBatFrame';

export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.avi', '.mkv', '.webm'];

export interface AppLogic {
  processedData: CVValData;
  currentIdx: number;
  pipelineResult: PipelineResult | null;
  setCurrentIdx: Dispatch<SetStateAction<number>>;
  activeModules: AnalysisModule<any>[];
  setActiveModules: Dispatch<SetStateAction<AnalysisModule<any>[]>>;
  confValue: number;
  editingType: 'ball' | 'bat' | null;
  setEditingType: Dispatch<SetStateAction<'ball' | 'bat' | null>>;
  status: string;
  errorMessage: string | null;
  progress: { current: number; total: number };
  isProcessing: boolean;
  modelProgress: ModelProgress | null;
  cancellingModel: boolean;
  cancelProcessing: () => void;
  ballFrame: ReturnType<typeof useTrackBallFrame>;
  batFrame: ReturnType<typeof useTrackBatFrame>;
  loadData: (file: File) => Promise<string | undefined>;
  handleVideoSelect: (files: FileList | null) => Promise<boolean | undefined>;
  handleProcessVideo: (type: string, modelKey: string) => Promise<void>;
  handleAddModule: (type: string) => AnalysisModule<any> | undefined;
  handleConfChange: (type: string, e: ChangeEvent<HTMLInputElement>) => void;
  handleEditorCandidateSelect: (type: string, frameIdx: number, candIdx: number) => void;
  removeModule: (item: AnalysisModule<any>) => void;
}

export const useAppLogic = (): AppLogic => {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as { externalFile?: File };

  const [processedData, setProcessedData] = useState<CVValData>(() => new CVValData());
  const [currentIdx, setCurrentIdx] = useState(0);
  const [pipelineResult, setPipelineResult] = useState<PipelineResult | null>(null);
  const [activeModules, setActiveModules] = useState<AnalysisModule<any>[]>([
    // 초기 모듈에도 ID를 부여하지 않습니다. (레이아웃 시스템이 부여)
    { ...ALL_AVAILABLE_MODULES["Video"] }
  ]);
  const [confValue, setConfValue] = useState(0.5);
  const videoSession = useRef<{ id: string; close(): void } | undefined>(undefined);
  useEffect(() => () => videoSession.current?.close(), []);
  const videoSource = useRef<Blob | undefined>(undefined);
  const analysisRunning = useRef(false);
  const modelTransfer = useModelTransfer();
  const core = useMemo(() => getDesktopVideo() ?? createBrowserCore((type, model) =>
    modelTransfer.run(options => openAnalysisDetector(type, model, options))), []);
  const [editingType, setEditingType] = useState<'ball' | 'bat' | null>(null);

  const { status, progress, isProcessing, errorMessage, loadVideo, runRemoteInference, cancelProcessing } = useProcessor();
  const loadVideoWithSource: typeof loadVideo = useCallback(async (files, data) => {
    const result = await loadVideo(files, data, async () => {
      const file = files[0];
      const info = await core.video.open(file);
      const { id, width, height, fps, duration, frameCount, backend } = info;
      const metadata = { width, height, fps, duration, frameCount, backend, decoding: !info.complete };
      videoSession.current?.close();
      const reader = createDesktopFrameReader(core.video, info);

      if (file instanceof File) data.setName(file.name);
      data.setRawImgList(reader.images, 0);
      data.setVideoMetadata([metadata]);
      data.setFrameReader(reader.read);
      const update = (latest: Awaited<ReturnType<typeof core.video.info>>) => {
        if (latest.id !== id || videoSession.current?.id !== id) return;
        reader.images.length = Math.max(reader.images.length, latest.frameCount);
        metadata.frameCount = reader.images.length;
        metadata.duration = latest.duration;
        metadata.decoding = !latest.complete;
        setProcessedData(current => current.getRawImgList(0) === reader.images
          ? Object.assign(Object.create(Object.getPrototypeOf(current)), current) : current);
      };
      data.waitForVideo = async () => update(await core.video.wait(id));
      const detach = core.video.onUpdate(update);
      videoSession.current = { id, close() { detach(); reader.close(); } };
      void core.video.info(id).then(update).catch(console.error);
    });
    videoSource.current = files[0];
    return result;
  }, [core, loadVideo]);
  const ballFrame = useTrackBallFrame(processedData);
  const batFrame = useTrackBatFrame(processedData);

  const loadData = useCallback(async (file: File) => {
    if (!file) return;
    try {
      if (file.name.toLowerCase().endsWith('.pipeline.json')) {
        if (file.size > PIPELINE_RESULT_LIMIT) throw new Error('Pipeline result exceeds size limit');
        const result = await readPipelineResult(await file.text());
        videoSession.current?.close();
        videoSession.current = undefined;
        videoSource.current = undefined;
        const standalone = new CVValData();
        standalone.setName(file.name);
        setProcessedData(standalone);
        setPipelineResult(result);
        setCurrentIdx(0);
        return;
      }
      if (VIDEO_EXTENSIONS.some(ext => file.name.toLowerCase().endsWith(ext))) {
        const result = await loadVideoWithSource([file], new CVValData());
        setProcessedData(result);
        setPipelineResult(null);
        setCurrentIdx(0);
        return "openProcessModal";
      }
      videoSource.current = undefined;
      const converted = await convertAnalysisFile(file, loadVideoWithSource);
      if (!videoSource.current) {
        videoSession.current?.close();
        videoSession.current = undefined;
      }
      setProcessedData(converted);
      setPipelineResult(null);
      setCurrentIdx(0);
    } catch (err) {
      console.error(err);
      alert("데이터 파일을 불러오는 데 실패했습니다.");
    }
  }, [loadVideoWithSource]);

  useEffect(() => {
    if (state?.externalFile) {
      loadData(state.externalFile);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [state, loadData, navigate, location.pathname]);

  const handleVideoSelect = async (files: FileList | null) => {
    if (!files || files.length < 1) return;
    try {
      const result = await loadVideoWithSource(files, new CVValData());
      setProcessedData(result);
      setPipelineResult(null);
      setCurrentIdx(0);
      return true;
    } catch (e) {
      alert("비디오 로드 중 오류 발생");
      return false;
    }
  };

  const handleProcessVideo = async (type: string, modelKey: string) => {
    if (analysisRunning.current) throw new Error('Analysis is already running');
    analysisRunning.current = true;
    try {
      const config = FEATURE_REGISTRY[type];
      const featureData = config ? new config.DataClass() : undefined;
      const source = videoSource.current;
      if (!source) throw new Error('Load the source video before running analysis');
      const analysisData = videoSession.current ? processedData : await loadVideoWithSource([source], new CVValData());
      const session = videoSession.current;
      if (!session) throw new Error('Could not open a core video session');
      const result = await runRemoteInference(async report => {
        const detach = core.analysis.onProgress(report);
        try {
          const result = await core.analysis.runSession(session.id, type, modelKey);
          await analysisData.waitForVideo?.();
          return result;
        } finally {
          detach();
        }
      }, type, analysisData, featureData, type === 'pipeline' ? pipeline => {
        const data = applyPipelineOverlays(analysisData, pipeline);
        setPipelineResult(pipeline);
        return data;
      } : undefined);
      if (config?.tools.length > 0) result.addAnalysisTools(type, config.tools);
      if (featureData?.setConf) featureData.setConf(config.defaultConf || 0.5);
      setProcessedData(result);
      const firstPose = type === 'pose' ? featureData.getLandmarks2dList(0).findIndex(Boolean) : 0;
      setCurrentIdx(Math.max(0, firstPose));
    } finally {
      analysisRunning.current = false;
    }
  };

  const handleAddModule = (type: string) => {
    const moduleBase = ALL_AVAILABLE_MODULES[type];
    if (moduleBase) {
      // ID 부여 없이 객체만 생성하여 전달
      const newModule = { ...moduleBase };
      setActiveModules((prev) => [...prev, newModule]);
      return newModule;
    }
    return undefined;
  };

  const handleConfChange = (type: string, e: ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setConfValue(val);
    if (processedData && processedData.exist(type)) {
      const featureData = processedData.get(type) as any;
      if (featureData.setConf) {
        featureData.setConf(val);
        setProcessedData(Object.assign(Object.create(Object.getPrototypeOf(processedData)), processedData));
      }
    }
  };

  const handleEditorCandidateSelect = (type: string, frameIdx: number, candIdx: number) => {
    if (processedData && processedData.exist(type)) {
      const featureData = processedData.get(type) as any;
      featureData.setSelectedIdx(frameIdx, candIdx);
      setProcessedData(Object.assign(Object.create(Object.getPrototypeOf(processedData)), processedData));
    }
  };

  // 객체 참조를 비교하여 삭제 수행
  const removeModule = (item: AnalysisModule<any>) => setActiveModules(prev => prev.filter(m => m !== item));

  return {
    processedData,
    pipelineResult,
    currentIdx,
    setCurrentIdx,
    activeModules,
    setActiveModules,
    confValue,
    editingType,
    setEditingType,
    status,
    errorMessage,
    progress,
    isProcessing: isProcessing || modelTransfer.progress !== null,
    modelProgress: modelTransfer.progress,
    cancellingModel: modelTransfer.cancelling,
    cancelProcessing: modelTransfer.progress ? modelTransfer.cancel : () => {
      if (analysisRunning.current) core.analysis.cancel();
      else {
        core.video.cancel();
        cancelProcessing();
      }
    },
    ballFrame,
    batFrame,
    loadData,
    handleVideoSelect,
    handleProcessVideo,
    handleAddModule,
    handleConfChange,
    handleEditorCandidateSelect,
    removeModule
  };
};

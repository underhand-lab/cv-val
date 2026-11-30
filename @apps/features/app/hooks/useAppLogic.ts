import { useState, useRef, useCallback, useEffect, ChangeEvent, Dispatch, SetStateAction } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CVValData } from '@cv-val/core/data/cvval-data';
import { AnalysisModule } from '@cv-val/gui/types/analysis-module';
import { useProcessor } from '@cv-val/gui/hooks/useProcessor';
import { convertAnalysisFile } from '../analysis-file-converters';
import { FEATURE_REGISTRY, ALL_AVAILABLE_MODULES } from '../../../FeatureRegistry';
import { openAnalysisDetector } from '@apps/models/desktop';
import { useModelTransfer } from '@apps/models/useModelTransfer';
import type { ModelProgress } from '@shared/models/contract';
import { useTrackBallFrame } from '@apps/features/track-ball/hooks/useTrackBallFrame';
import { useTrackBatFrame } from '@apps/features/track-bat/hooks/useTrackBatFrame';

interface DesktopAnalysis {
  run(file: Blob, type: string, model: string): Promise<{ results: unknown[] }>;
  cancel(): void;
  onProgress(listener: (current: number) => void): () => void;
}

function getDesktopAnalysis() {
  return (window as Window & { api?: { analysis?: DesktopAnalysis } }).api?.analysis;
}

export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.avi', '.mkv', '.webm'];

export interface AppLogic {
  processedData: CVValData;
  currentIdx: number;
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
  const [activeModules, setActiveModules] = useState<AnalysisModule<any>[]>([
    // 초기 모듈에도 ID를 부여하지 않습니다. (레이아웃 시스템이 부여)
    { ...ALL_AVAILABLE_MODULES["Video"] }
  ]);
  const [confValue, setConfValue] = useState(0.5);
  const videoSource = useRef<Blob | undefined>(undefined);
  const analysisRunning = useRef(false);
  const modelTransfer = useModelTransfer();
  const [editingType, setEditingType] = useState<'ball' | 'bat' | null>(null);

  const { status, progress, isProcessing, errorMessage, loadVideo, runInference, runRemoteInference, cancelProcessing } = useProcessor();
  const loadVideoWithSource: typeof loadVideo = useCallback(async (files, data) => {
    const result = await loadVideo(files, data);
    videoSource.current = files[0];
    return result;
  }, [loadVideo]);
  const ballFrame = useTrackBallFrame(processedData);
  const batFrame = useTrackBatFrame(processedData);

  const loadData = useCallback(async (file: File) => {
    if (!file) return;
    try {
      if (VIDEO_EXTENSIONS.some(ext => file.name.toLowerCase().endsWith(ext))) {
        const result = await loadVideoWithSource([file], new CVValData());
        setProcessedData(result);
        setCurrentIdx(0);
        return "openProcessModal";
      }
      videoSource.current = undefined;
      setProcessedData(await convertAnalysisFile(file, loadVideoWithSource));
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
      const result = await loadVideoWithSource(files, processedData);
      setProcessedData(result);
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
      const featureData = new config.DataClass();
      const desktop = getDesktopAnalysis();
      if (desktop) {
        const source = videoSource.current;
        if (!source) throw new Error('Load the source video before running analysis');
        const result = await runRemoteInference(async report => {
          const detach = desktop.onProgress(report);
          try {
            return (await desktop.run(source, type, modelKey)).results;
          } finally {
            detach();
          }
        }, type, processedData, featureData);
        if (config.tools.length > 0) result.addAnalysisTools(type, config.tools);
        if (featureData.setConf) featureData.setConf(config.defaultConf || 0.5);
        setProcessedData(result);
        setCurrentIdx(0);
        return;
      }
      const { detector, release } = await modelTransfer.run(options => openAnalysisDetector(type, modelKey, options));
      try {
        const result = await runInference(detector, type, processedData, featureData);
        if (config.tools.length > 0) result.addAnalysisTools(type, config.tools);
        if (featureData.setConf) featureData.setConf(config.defaultConf || 0.5);
        setProcessedData(result);
        setCurrentIdx(0);
      } finally {
        try {
          await detector.dispose();
        } finally {
          await release();
        }
      }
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
      const desktop = getDesktopAnalysis();
      if (desktop && analysisRunning.current) desktop.cancel();
      else cancelProcessing();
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

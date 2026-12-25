import { desktopWorkspaceFiles } from '@shared/workspace-files';
import { useState, useRef, useCallback, useEffect, useMemo, ChangeEvent, Dispatch, SetStateAction } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { collectTimelineMarkers, type TimelineEvent } from '@backend/cv-val/core/data/timeline-event';
import { AnalysisModule } from '@modules/types/analysis-module';
import { getDesktopVideo } from '@cv-val-ui/gui/browser/desktop-video';
import { useProcessor } from '@cv-val-ui/gui/hooks/useProcessor';
import { useWorkspaceFiles } from './useWorkspaceFiles';
import { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { PipelineResult } from '@backend/pipeline/result';
import { useWorkspacePluginRunner } from './useWorkspacePluginRunner';
import type { PluginRunner } from '@modules/types/plugin-runner';
import { useWorkspaceVideoSession } from './useWorkspaceVideoSession';
import { ALL_AVAILABLE_MODULES } from '@modules/ModuleRegistry';
import { createBrowserCore } from '@apps/browser-analysis/browser-core';
import { applyPipelineOverlays } from '@apps/workspace/results/pipeline-overlays';
import { useTrackBallFrame } from '@modules/video/track-ball/hooks/useTrackBallFrame';
import { useTrackBatFrame } from '@modules/video/track-bat/hooks/useTrackBatFrame';

import { disabledBundledItems } from './useBundledItems';

import { enabledPluginResults, runWorkspaceAnalysis } from './workspace-analysis';

export { VIDEO_EXTENSIONS } from './useWorkspaceFiles';

export interface AppLogic {
  processedData: CVValData;
  currentIdx: number;
  pipelineResult: PipelineResult | null;
  addTimelineEvent: (frameIndex: number, name: string) => boolean;
  updateTimelineEventMemo: (frameIndex: number, memo: string) => boolean;
  removeTimelineEvent: (frameIndex: number) => boolean;
  setCurrentIdx: Dispatch<SetStateAction<number>>;
  activeModules: AnalysisModule<any>[];
  setActiveModules: Dispatch<SetStateAction<AnalysisModule<any>[]>>;
  confValue: number;
  editingType: 'ball' | 'bat' | null;
  setEditingType: Dispatch<SetStateAction<'ball' | 'bat' | null>>;
  status: string;
  errorMessage: string | null;
  pluginErrors: { id: string; error: string }[];
  setPluginErrors: Dispatch<SetStateAction<{ id: string; error: string }[]>>;
  pluginStatuses: Record<string, string>;
  activeVideoSessionId?: string;
  progress: { current: number; total: number };
  provider?: string;
  videoDetails?: { backend?: string; device?: string; output?: string; cacheDisabled?: boolean };
  isProcessing: boolean;
  cancelProcessing: () => void;
  ballFrame: ReturnType<typeof useTrackBallFrame>;
  batFrame: ReturnType<typeof useTrackBatFrame>;
  loadData: (file: File, sourcePath?: string, reportError?: boolean) => Promise<string | undefined>;
  getSourcePath: () => string | undefined;
  saveCompatibleData: () => Promise<boolean>;
  handleVideoSelect: (files: FileList | null) => Promise<boolean | undefined>;
  handleProcessVideo: (target: string, modelKey: string) => Promise<void>;
  handleAddModule: (type: string) => AnalysisModule<any> | undefined;
  handleConfChange: (type: string, e: ChangeEvent<HTMLInputElement>) => void;
  handleEditorCandidateSelect: (type: string, frameIdx: number, candIdx: number) => void;
  removeModule: (item: AnalysisModule<any>) => void;
  applyPluginResults: (results: Record<string, Record<string, unknown>>) => void;
  removePluginResult: (id: string) => void;
  pluginRunner: PluginRunner;
}

export const useAppLogic = (): AppLogic => {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as { externalFile?: File; filePath?: string };

  const [processedData, setProcessedData] = useState<CVValData>(() => new CVValData());
  const [currentIdx, setCurrentIdx] = useState(0);
  const [pipelineResult, setPipelineResult] = useState<PipelineResult | null>(null);
  const [pluginErrors, setPluginErrors] = useState<{ id: string; error: string }[]>([]);
  const [pluginStatuses, setPluginStatuses] = useState<Record<string, string>>({});
  const [activeModules, setActiveModules] = useState<AnalysisModule<any>[]>([
    // 초기 모듈에도 ID를 부여하지 않습니다. (레이아웃 시스템이 부여)
    ...(!disabledBundledItems('modules').includes('Video') ? [{ ...ALL_AVAILABLE_MODULES.Video }] : [])
  ]);
  const [confValue, setConfValue] = useState(0.5);
  const analysisRunning = useRef(false);
  const core = useMemo(() => getDesktopVideo() ?? createBrowserCore(), []);
  const [editingType, setEditingType] = useState<'ball' | 'bat' | null>(null);

  useEffect(() => core.analysis.onPluginStatus?.(({ id, state }) => setPluginStatuses(current => ({ ...current, [id]: state }))), [core]);

  const { status, progress, provider, videoDetails, isProcessing, errorMessage, loadVideo, runRemoteInference, cancelProcessing } = useProcessor();
  const sessions = useWorkspaceVideoSession(core, loadVideo, setProcessedData);
  const { openingFile, videoSession, closeCompatibility, videoSource, loadVideoWithSource } = sessions;
  const ballFrame = useTrackBallFrame(processedData);
  const batFrame = useTrackBatFrame(processedData);

  const { loadData, saveCompatibleData, source: fileSource } = useWorkspaceFiles(
    sessions, processedData, pipelineResult, setProcessedData, setPipelineResult, setPluginErrors, setCurrentIdx,
  );

  useEffect(() => {
    if (state?.externalFile) {
      loadData(state.externalFile, state.filePath);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [state, loadData, navigate, location.pathname]);

  const handleVideoSelect = async (files: FileList | null) => {
    if (!files || files.length < 1) return;
    openingFile.current?.abort();
    try {
      closeCompatibility();
      const result = await loadVideoWithSource(files, new CVValData());
      setProcessedData(result);
      setPipelineResult(null);
      setCurrentIdx(0);
      fileSource.current = desktopWorkspaceFiles()?.pathForFile(files[0]) || undefined;
      return true;
    } catch (e) {
      alert("비디오 로드 중 오류 발생");
      return false;
    }
  };

  const handleProcessVideo = async (target: string, modelKey: string) => {
    if (analysisRunning.current) throw new Error('Analysis is already running');
    analysisRunning.current = true;
    setPluginErrors([]);
    setPluginStatuses({});
    try {
      const source = videoSource.current;
      if (!source) throw new Error('Load the source video before running analysis');
      const analysisData = videoSession.current ? processedData : await loadVideoWithSource([source], new CVValData());
      const session = videoSession.current;
      if (!session) throw new Error('Could not open a core video session');
      const result = await runRemoteInference((report, reportSaving) =>
        runWorkspaceAnalysis({
          core, session, modelKey, data: analysisData,
          currentSessionId: () => videoSession.current?.id,
          report, reportSaving, setPluginErrors,
        }),
        target, analysisData, undefined, pipeline => {
        const data = applyPipelineOverlays(analysisData, pipeline);
        setPipelineResult({ ...pipeline, events: data.timelineEvents, hiddenEventFrames: data.hiddenEventFrames });
        return data;
      });
      setProcessedData(result);
      setCurrentIdx(0);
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
  const mergePluginResults = useCallback((results: Record<string, Record<string, unknown>>) => {
    const analysisTools = { ...processedData.getPluginResults(), ...results };
    processedData.setPluginResults(analysisTools);
    setPipelineResult(current => current && { ...current, analysisTools });
    setProcessedData(current => Object.assign(Object.create(Object.getPrototypeOf(current)), current));
  }, [processedData]);
  // 직접 실행한 플러그인 결과는 엔진 세션에 없으므로 갱신 결과를 기존 결과에 합칩니다.
  const applyPluginResults = useCallback((results: Record<string, Record<string, unknown>>) => {
    mergePluginResults(enabledPluginResults(results) ?? {});
  }, [mergePluginResults]);
  const pluginRunner = useWorkspacePluginRunner({
    data: processedData, pipeline: pipelineResult, isProcessing,
    onResults: results => {
      mergePluginResults(results);
      setPluginErrors(current => current.filter(({ id }) => !Object.hasOwn(results, id)));
    },
  });
  const removePluginResult = useCallback((id: string) => {
    processedData.removePluginResult(id);
    setPipelineResult(current => current && { ...current, analysisTools: processedData.getPluginResults() });
    setProcessedData(current => Object.assign(Object.create(Object.getPrototypeOf(current)), current));
  }, [processedData]);

  const updateTimelineEvents = (events: readonly TimelineEvent[], hiddenEventFrames = processedData.hiddenEventFrames) => {
    processedData.timelineEvents = events;
    processedData.hiddenEventFrames = hiddenEventFrames;
    setProcessedData(Object.assign(Object.create(Object.getPrototypeOf(processedData)), processedData));
    setPipelineResult(current => current && { ...current, events, hiddenEventFrames });
  };

  const visibleMarkers = () => collectTimelineMarkers(
    processedData.getPluginResults(), processedData.timelineEvents, processedData.hiddenEventFrames,
  );

  const addTimelineEvent = (frameIndex: number, name: string) => {
    const frameCount = pipelineResult?.frames.length ?? processedData.getFrameCnt();
    if (isProcessing || !Number.isSafeInteger(frameIndex) || frameIndex < 0 || frameIndex >= frameCount ||
        visibleMarkers().has(frameIndex)) return false;
    updateTimelineEvents([...processedData.timelineEvents, { frameIndex, kind: 'manual', name }]);
    return true;
  };

  const changeTimelineEvent = (frameIndex: number, name?: string) => {
    const current = visibleMarkers().get(frameIndex);
    if (isProcessing || current === undefined) return false;
    if (current === name) return true;
    const events = processedData.timelineEvents.filter(event => event.frameIndex !== frameIndex);
    if (name !== undefined) events.push({ frameIndex, kind: 'manual', name });
    const hidden = new Set(processedData.hiddenEventFrames);
    hidden.add(frameIndex);
    updateTimelineEvents(events, [...hidden]);
    return true;
  };

  const updateTimelineEventMemo = (frameIndex: number, memo: string) => {
    const name = memo.trim();
    return Boolean(name) && changeTimelineEvent(frameIndex, name);
  };

  return {
    processedData,
    addTimelineEvent,
    updateTimelineEventMemo,
    removeTimelineEvent: frameIndex => changeTimelineEvent(frameIndex),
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
    pluginErrors,
    setPluginErrors,
    pluginStatuses,
    activeVideoSessionId: videoSession.current?.id,
    progress,
    provider,
    videoDetails,
    isProcessing,
    cancelProcessing: () => {
      openingFile.current?.abort();
      if (analysisRunning.current) core.analysis.cancel();
      else {
        core.video.cancel();
        cancelProcessing();
      }
    },
    ballFrame,
    batFrame,
    loadData,
    getSourcePath: () => fileSource.current,
    saveCompatibleData,
    handleVideoSelect,
    handleProcessVideo,
    handleAddModule,
    handleConfChange,
    handleEditorCandidateSelect,
    removeModule,
    applyPluginResults,
    removePluginResult,
    pluginRunner
  };
};

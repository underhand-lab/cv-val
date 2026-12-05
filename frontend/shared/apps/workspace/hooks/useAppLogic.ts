import { useState, useRef, useCallback, useEffect, useMemo, ChangeEvent, Dispatch, SetStateAction } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { collectTimelineMarkers, type TimelineEvent } from '@backend/cv-val/core/data/timeline-event';
import { CVValData } from '@backend/cv-val/core/data/cvval-data';
import { AnalysisModule } from '@modules/types/analysis-module';
import { createDesktopFrameReader, getDesktopVideo } from '@cv-val-ui/gui/browser/desktop-video';
import { useProcessor } from '@cv-val-ui/gui/hooks/useProcessor';
import { ANALYSIS_FILE_EXTENSIONS, convertAnalysisFile, restoreAnalysisFile } from '@cv-val-ui/compat/analysis-file-converters';
import { desktopCompatibility, saveCompatibilityFile, type CompatibilitySession } from '@cv-val-ui/compat/desktop-session';
import { registerAnalysisTools } from '@cv-val-ui/compat/tools/register';
import type { VideoSessionInfo } from '@shared/video-core';
import { ALL_AVAILABLE_MODULES } from '@modules/ModuleRegistry';
import { createBrowserCore } from '@apps/models/browser-core';
import { applyPipelineOverlays } from '@apps/workspace/results/pipeline-overlays';
import { PIPELINE_RESULT_LIMIT, type PipelineResult } from '@backend/pipeline/result';
import { encodePrimaryResult, restoreSavedPipeline } from '../results/saved-pipeline';
import { useTrackBallFrame } from '@modules/video/track-ball/hooks/useTrackBallFrame';
import { useTrackBatFrame } from '@modules/video/track-bat/hooks/useTrackBatFrame';

import { disabledBundledItems } from './useBundledItems';

function enabledPluginResults(results?: Record<string, Record<string, unknown>>) {
  if (!results) return undefined;
  const excluded = new Set(disabledBundledItems('plugins'));
  return Object.fromEntries(Object.entries(results).filter(([id]) => !excluded.has(id)));
}

export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.avi', '.mkv', '.webm'];

export interface AppLogic {
  processedData: CVValData;
  currentIdx: number;
  pipelineResult: PipelineResult | null;
  addTimelineEvent: (frameIndex: number, name: string) => void;
  updateTimelineEventMemo: (frameIndex: number, memo: string) => void;
  removeTimelineEvent: (frameIndex: number) => void;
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
  loadData: (file: File, sourcePath?: string) => Promise<string | undefined>;
  saveCompatibleData: () => Promise<boolean>;
  handleVideoSelect: (files: FileList | null) => Promise<boolean | undefined>;
  handleProcessVideo: (target: string, modelKey: string) => Promise<void>;
  handleAddModule: (type: string) => AnalysisModule<any> | undefined;
  handleConfChange: (type: string, e: ChangeEvent<HTMLInputElement>) => void;
  handleEditorCandidateSelect: (type: string, frameIdx: number, candIdx: number) => void;
  removeModule: (item: AnalysisModule<any>) => void;
  applyPluginResults: (results: Record<string, Record<string, unknown>>) => void;
  removePluginResult: (id: string) => void;
}

export const useAppLogic = (): AppLogic => {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as { externalFile?: File; filePath?: string };

  const openingFile = useRef<AbortController | undefined>(undefined);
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
  const videoSession = useRef<{
    id: string;
    diskProtocol: boolean;
    close(): void;
    pendingClose?: ReturnType<typeof setTimeout>;
  } | undefined>(undefined);
  const compatibilitySession = useRef<CompatibilitySession | undefined>(undefined);
  const pendingCompatibilityClose = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeCompatibility = useCallback(() => {
    const session = compatibilitySession.current;
    compatibilitySession.current = undefined;
    if (session) desktopCompatibility()?.close(session.id);
  }, []);
  useEffect(() => {
    clearTimeout(pendingCompatibilityClose.current);
    clearTimeout(videoSession.current?.pendingClose);
    return () => {
      // A Fast Refresh can reattach this effect while retaining the video and analysis.
      openingFile.current?.abort();
      const session = videoSession.current;
      if (session) session.pendingClose = setTimeout(() => session.close(), 0);
      pendingCompatibilityClose.current = setTimeout(closeCompatibility, 0);
    };
  }, [closeCompatibility]);
  const videoSource = useRef<Blob | undefined>(undefined);
  const analysisRunning = useRef(false);
  const core = useMemo(() => getDesktopVideo() ?? createBrowserCore(), []);
  const [editingType, setEditingType] = useState<'ball' | 'bat' | null>(null);

  useEffect(() => core.analysis.onPluginStatus?.(({ id, state }) => setPluginStatuses(current => ({ ...current, [id]: state }))), [core]);

  const { status, progress, provider, videoDetails, isProcessing, errorMessage, loadVideo, runRemoteInference, cancelProcessing } = useProcessor();
  const loadVideoWithSource = useCallback(async (files: FileList | Blob[], data: CVValData, opened?: VideoSessionInfo) => {
    const result = await loadVideo(files, data, async () => {
      const file = files[0];
      videoSession.current?.close();
      videoSession.current = undefined;
      const info = opened ?? await core.video.open(file);
      const { id, width, height, fps, duration, frameCount, backend, decodingDevice, decodingOutput } = info;
      const metadata = { width, height, fps, duration, frameCount, backend, decodingDevice, decodingOutput, cacheDisabled: info.cacheDisabled, decoding: !info.complete };
      const reader = createDesktopFrameReader(core.video, info);

      if (file instanceof File) data.setName(file.name);
      data.setRawImgList(reader.images, 0);
      data.setVideoMetadata([metadata]);
      data.setFrameLeaseReader(reader.read);
      const frameTime = core.video.frameTime;
      if (frameTime) data.readFrameTime = index => frameTime(id, index);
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
      videoSession.current = { id, diskProtocol: !!info.frameToken, close() { detach(); reader.close(); } };
      void core.video.info(id).then(update).catch(console.error);
    });
    videoSource.current = files[0];
    return result;
  }, [core, loadVideo]);
  const ballFrame = useTrackBallFrame(processedData);
  const batFrame = useTrackBatFrame(processedData);

  const loadData = useCallback(async (file: File, sourcePath?: string) => {
    if (!file) return;
    openingFile.current?.abort();
    const controller = new AbortController();
    openingFile.current = controller;
    const { signal } = controller;
    try {
      if (file.name.toLowerCase().endsWith('.pipeline.json')) {
        if (file.size > PIPELINE_RESULT_LIMIT) throw new Error('Pipeline result exceeds size limit');
        const result = await restoreSavedPipeline(await file.text(), undefined, undefined, signal);
        signal.throwIfAborted();
        closeCompatibility();
        videoSession.current?.close();
        videoSession.current = undefined;
        videoSource.current = undefined;
        const standalone = new CVValData();
        standalone.setName(file.name);
        standalone.timelineEvents = result.events ?? [];
        standalone.hiddenEventFrames = result.hiddenEventFrames ?? [];
        standalone.setPluginResults(result.analysisTools ?? {});
        setProcessedData(standalone);
        setPipelineResult(result);
        setPluginErrors(result.pluginErrors ?? []);
        setCurrentIdx(0);
        return;
      }
      if (VIDEO_EXTENSIONS.some(ext => file.name.toLowerCase().endsWith(ext))) {
        closeCompatibility();
        const result = await loadVideoWithSource([file], new CVValData());
        setProcessedData(result);
        setPipelineResult(null);
        setCurrentIdx(0);
        return "openProcessModal";
      }
      const previousSource = videoSource.current;
      videoSource.current = undefined;
      const api = desktopCompatibility();
      const isCompatible = ANALYSIS_FILE_EXTENSIONS.some(ext => file.name.toLowerCase().endsWith(ext));
      let opened: CompatibilitySession | undefined;
      let converted: CVValData;
      let savedPipeline: string | undefined;
      try {
        if (api && isCompatible) {
          opened = await api.open(file, sourcePath);
          const session = opened;
          savedPipeline = session.header?.pipelineSize ? await api.pipeline(session.id) : undefined;
          const restored = await restoreAnalysisFile(file.name, session.header, session.entries,
            async index => new Blob([await api.read(session.id, index)]));
          if (session.video) {
            const metadata = restored.getAllVideoMetadata();
            converted = await loadVideoWithSource([file], restored, session.video);
            converted.setAllVideoMetadata(metadata);
          } else converted = restored;
        } else converted = await convertAnalysisFile(file, loadVideoWithSource, source => { savedPipeline = source; });
        signal.throwIfAborted();
      } catch (error) {
        if (opened) api?.close(opened.id);
        else videoSource.current = previousSource;
        throw error;
      }
      closeCompatibility();
      compatibilitySession.current = opened;

      if (!opened?.video && !videoSource.current) {
        videoSession.current?.close();
        videoSession.current = undefined;
      }
      let restoredPipeline: PipelineResult | null = null;
      if (savedPipeline) {
        try {
          restoredPipeline = await restoreSavedPipeline(savedPipeline, converted.getPluginResults(),
            converted.getVideoMetadata(0)?.fps, signal);
          converted.setPluginResults(restoredPipeline.analysisTools ?? {});
          restoredPipeline = { ...restoredPipeline, events: converted.timelineEvents, hiddenEventFrames: converted.hiddenEventFrames };
        } catch (error) {
          signal.throwIfAborted();
          setPluginErrors([{ id: 'saved-result', error: error instanceof Error ? error.message : String(error) }]);
        }
      }
      signal.throwIfAborted();
      if (!restoredPipeline) {
        for (const [type] of converted.getDataStore().getEntries()) registerAnalysisTools(converted, type);
      }
      if (restoredPipeline || !savedPipeline) setPluginErrors(restoredPipeline?.pluginErrors ?? []);
      setProcessedData(converted);
      setPipelineResult(restoredPipeline);
      setCurrentIdx(0);
    } catch (err) {
      if (signal.aborted) return;
      console.error(err);
      alert("데이터 파일을 불러오는 데 실패했습니다.");
    } finally {
      if (openingFile.current === controller) openingFile.current = undefined;
    }
  }, [closeCompatibility, loadVideoWithSource]);

  const saveCompatibleData = async () => {
    const session = compatibilitySession.current;
    if (!session) return false;
    await saveCompatibilityFile(session, processedData, encodePrimaryResult(pipelineResult));
    return true;
  };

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
      const result = await runRemoteInference(async (report, reportSaving) => {
        const detach = core.analysis.onProgress(report);
        const detachVideo = core.video.onUpdate(latest => {
          if (session.diskProtocol && latest.id === session.id && !latest.complete) reportSaving(latest.frameCount);
        });
        try {
          if (session.diskProtocol && analysisData.getVideoMetadata(0)?.decoding) reportSaving(analysisData.getFrameCnt());
          const result = await core.analysis.runSession(session.id, 'pipeline', modelKey, disabledBundledItems('plugins'));
          if (result.sessionId !== session.id || videoSession.current?.id !== session.id) {
            throw new Error('Analysis result belongs to a different video session');
          }
          setPluginErrors(result.pluginErrors ?? []);
          await analysisData.waitForVideo?.();
          return {
            ...result,
            analysisTools: enabledPluginResults(result.analysisTools),
            pipeline: result.pipeline && { ...result.pipeline, analysisTools: enabledPluginResults(result.pipeline.analysisTools) },
          };
        } finally {
          detach();
          detachVideo();
        }
      }, target, analysisData, undefined, pipeline => {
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
  const applyPluginResults = useCallback((results: Record<string, Record<string, unknown>>) => {
    const analysisTools = enabledPluginResults(results) ?? {};
    processedData.setPluginResults(analysisTools);
    setPipelineResult(current => current && { ...current, analysisTools });
    setProcessedData(current => Object.assign(Object.create(Object.getPrototypeOf(current)), current));
  }, [processedData]);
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
    if (isProcessing || frameIndex !== currentIdx || !Number.isSafeInteger(frameIndex) || frameIndex < 0 || frameIndex >= frameCount ||
        visibleMarkers().has(frameIndex)) return;
    updateTimelineEvents([...processedData.timelineEvents, { frameIndex, kind: 'manual', name }]);
  };

  const changeTimelineEvent = (frameIndex: number, name?: string) => {
    const current = visibleMarkers().get(frameIndex);
    if (isProcessing || current === undefined || current === name) return;
    const events = processedData.timelineEvents.filter(event => event.frameIndex !== frameIndex);
    if (name !== undefined) events.push({ frameIndex, kind: 'manual', name });
    const hidden = new Set(processedData.hiddenEventFrames);
    hidden.add(frameIndex);
    updateTimelineEvents(events, [...hidden]);
  };

  const updateTimelineEventMemo = (frameIndex: number, memo: string) => {
    const name = memo.trim();
    if (name) changeTimelineEvent(frameIndex, name);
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
    saveCompatibleData,
    handleVideoSelect,
    handleProcessVideo,
    handleAddModule,
    handleConfChange,
    handleEditorCandidateSelect,
    removeModule,
    applyPluginResults,
    removePluginResult
  };
};

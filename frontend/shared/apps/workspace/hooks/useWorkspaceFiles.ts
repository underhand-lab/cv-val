import { desktopWorkspaceFiles } from '@shared/workspace-files';
import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import type { useWorkspaceVideoSession } from './useWorkspaceVideoSession';
import { CVValData } from '@backend/cv-val/core/data/cvval-data';
import { ANALYSIS_FILE_EXTENSIONS, convertAnalysisFile, restoreAnalysisFile } from '@cv-val-ui/compat/analysis-file-converters';
import { desktopCompatibility, saveCompatibilityFile, type CompatibilitySession } from '@cv-val-ui/compat/desktop-session';
import { registerAnalysisTools } from '@cv-val-ui/compat/tools/register';
import { PIPELINE_RESULT_LIMIT, type PipelineResult } from '@backend/pipeline/result';
import { encodePrimaryResult, restoreSavedPipeline } from '../results/saved-pipeline';

export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.avi', '.mkv', '.webm'];

export function useWorkspaceFiles(
  { openingFile, videoSession, compatibilitySession, closeCompatibility, videoSource, loadVideoWithSource }:
    ReturnType<typeof useWorkspaceVideoSession>,
  processedData: CVValData,
  pipelineResult: PipelineResult | null,
  setProcessedData: Dispatch<SetStateAction<CVValData>>,
  setPipelineResult: Dispatch<SetStateAction<PipelineResult | null>>,
  setPluginErrors: Dispatch<SetStateAction<{ id: string; error: string }[]>>,
  setCurrentIdx: Dispatch<SetStateAction<number>>,
) {
  const source = useRef<string | undefined>(undefined);
  const loadData = useCallback(async (file: File, sourcePath?: string, reportError = false) => {
    if (!file) return;
    openingFile.current?.abort();
    const controller = new AbortController();
    openingFile.current = controller;
    const { signal } = controller;
    const desktop = desktopWorkspaceFiles();
    const path = sourcePath || desktop?.pathForFile(file) || undefined;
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
        source.current = path;
        return;
      }
      if (VIDEO_EXTENSIONS.some(ext => file.name.toLowerCase().endsWith(ext))) {
        closeCompatibility();
        const result = await loadVideoWithSource([file], new CVValData(),
          desktop && sourcePath ? () => desktop.openVideo(sourcePath) : undefined);
        signal.throwIfAborted();
        setProcessedData(result);
        setPipelineResult(null);
        setCurrentIdx(0);
        source.current = path;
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
      source.current = path;
    } catch (err) {
      if (signal.aborted) return 'cancelled';
      if (reportError) throw err;
      console.error(err);
      alert("데이터 파일을 불러오는 데 실패했습니다.");
    } finally {
      if (openingFile.current === controller) openingFile.current = undefined;
    }
  }, [closeCompatibility, loadVideoWithSource, openingFile, videoSession, videoSource, compatibilitySession, setProcessedData, setPipelineResult, setPluginErrors, setCurrentIdx]);

  const saveCompatibleData = async () => {
    const session = compatibilitySession.current;
    if (!session) return false;
    await saveCompatibilityFile(session, processedData, encodePrimaryResult(pipelineResult));
    return true;
  };

  return { loadData, saveCompatibleData, source };
}

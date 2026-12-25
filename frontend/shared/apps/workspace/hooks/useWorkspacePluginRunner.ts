import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { PipelineResult } from '@backend/pipeline/result';
import type { PluginRunner } from '@modules/types/plugin-runner';
import { runRequestedPlugins } from '@apps/browser-analysis/analysis-plugins';
import { pipelineFps } from '../results/saved-pipeline';

interface Options {
  data: CVValData;
  pipeline: PipelineResult | null;
  isProcessing: boolean;
  onResults(results: Record<string, Record<string, unknown>>): void;
}

/** 현재 1차 분석 결과를 입력으로 지정한 플러그인만 실행합니다. */
export function useWorkspacePluginRunner(options: Options): PluginRunner {
  const { pipeline, isProcessing } = options;
  const [running, setRunning] = useState(false);
  const active = useRef(false);
  const latest = useRef(options);
  useLayoutEffect(() => { latest.current = options; });

  const run = useCallback(async (ids: readonly string[]) => {
    const { data, pipeline: source, isProcessing: processing } = latest.current;
    if (!source || processing || active.current) return;
    active.current = true;
    setRunning(true);
    try {
      const fps = pipelineFps(source, data.getVideoMetadata(0)?.fps);
      const { analysisTools, pluginErrors } = await runRequestedPlugins(source, fps, ids, new AbortController().signal);
      // 실행 중에 다른 파일을 열거나 다시 분석했으면 이전 결과를 적용하지 않습니다.
      if (latest.current.pipeline?.frames !== source.frames) return;
      latest.current.onResults(analysisTools);
      if (pluginErrors.length) throw new Error(pluginErrors.map(({ id, error }) => `${id}: ${error}`).join('\n'));
    } finally {
      active.current = false;
      setRunning(false);
    }
  }, []);

  const available = pipeline !== null;
  const busy = running || isProcessing;
  return useMemo(() => ({ available, busy, run }), [available, busy, run]);
}

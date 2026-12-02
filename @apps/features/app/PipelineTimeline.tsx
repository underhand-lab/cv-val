import { useTranslation } from 'react-i18next';
import type { PipelineResult } from '@shared/models/pipeline/result';
import { saveBlobWithPicker } from '@shared/utils/save-blob';

export function PipelineTimeline({ result, index, onSelect }: {
    result: PipelineResult;
    index: number;
    onSelect(index: number): void;
}) {
    const { t } = useTranslation();
    const current = Math.max(0, Math.min(index, result.frames.length - 1));
    const frame = result.frames[current];
    return (
        <section aria-label={t('pipeline.timeline', 'Analysis timeline')} className="pipeline-timeline">
            <details open>
                <summary>{t('pipeline.timeline', 'Analysis timeline')} · {result.packageId}</summary>
                {frame && <>
                    <label>
                        {t('pipeline.frame', 'Frame')} {frame.frameIndex + 1}/{result.frames.length}
                        {' · '}{(frame.timestampUs / 1_000_000).toFixed(6)} s
                        <input type="range" min={0} max={result.frames.length - 1} value={current}
                            onChange={event => onSelect(Number(event.target.value))} />
                    </label>
                    <ul>
                        {Object.entries(frame.targets).map(([id, observation]) => (
                            <li key={id}>
                                <strong>{result.targets[id].label ?? id}</strong>
                                {' · '}{t(`pipeline.status.${observation.status}`, observation.status)}
                                {observation.items.length > 0 && <pre>{JSON.stringify(observation.items, null, 2)}</pre>}
                            </li>
                        ))}
                    </ul>
                </>}
                <button type="button" onClick={() => {
                    const data = new Blob([JSON.stringify(result)], { type: 'application/json' });
                    void saveBlobWithPicker(data, `${result.packageId}.pipeline.json`,
                        [{ accept: { 'application/json': ['.pipeline.json'] } }], true, '.pipeline.json');
                }}>{t('pipeline.save', 'Save pipeline result')}</button>
            </details>
        </section>
    );
}

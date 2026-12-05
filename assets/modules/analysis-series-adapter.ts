import type { CVValData } from '@backend/cv-val/core/data/cvval-data';

export interface AnalysisSeries {
    id: string;
    label: string;
    unit?: string;
    labels: Record<string, string>;
    values: Record<string, (number | null)[]>;
    at(frameIndex: number): Record<string, number | null> | null;
}

interface PluginFrame {
    frameIndex?: number;
    values?: Record<string, unknown>;
    value?: unknown;
}

function numericValues(frame: PluginFrame): Record<string, number | null> {
    const entries = frame.values ?? { value: frame.value };
    return Object.fromEntries(Object.entries(entries).map(([key, value]) => [
        key,
        typeof value === 'number' && Number.isFinite(value) ? value : null,
    ]));
}

function pluginSeries(id: string, result: Record<string, unknown>): AnalysisSeries | null {
    if (!Array.isArray(result.frames)) return null;
    const frames = result.frames.filter((frame): frame is PluginFrame =>
        typeof frame === 'object' && frame !== null,
    );
    const returnedValues = result.values;
    let values: Record<string, (number | null)[]>;
    const rows = new Map<number, Record<string, number | null>>();
    if (typeof returnedValues === 'object' && returnedValues !== null &&
        Object.values(returnedValues).every(Array.isArray)) {
        values = Object.fromEntries(Object.entries(returnedValues).map(([key, column]) => [
            key,
            frames.map((_, index) => {
                const value = (column as unknown[])[index];
                return typeof value === 'number' && Number.isFinite(value) ? value : null;
            }),
        ]));
        frames.forEach((frame, index) => rows.set(
            typeof frame.frameIndex === 'number' ? frame.frameIndex : index,
            Object.fromEntries(Object.entries(values).map(([key, column]) => [key, column[index] ?? null])),
        ));
    } else {
        frames.forEach((frame, index) => rows.set(
            typeof frame.frameIndex === 'number' ? frame.frameIndex : index,
            numericValues(frame),
        ));
        const frameCount = Math.max(0, ...rows.keys()) + 1;
        const columns = new Set(frames.flatMap(frame => Object.keys(numericValues(frame))));
        values = Object.fromEntries([...columns].map(key => [
            key,
            Array.from({ length: frameCount }, (_, index) => rows.get(index)?.[key] ?? null),
        ]));
    }
    const labels = typeof result.labels === 'object' && result.labels !== null
        ? Object.fromEntries(Object.entries(result.labels).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
        : {};
    return {
        id,
        label: typeof result.label === 'string' ? result.label : id,
        unit: typeof result.unit === 'string' ? result.unit : undefined,
        labels,
        values,
        at: frameIndex => rows.get(frameIndex) ?? null,
    };
}

export function getAnalysisSeries(data: CVValData | null | undefined): AnalysisSeries[] {
    if (!data) return [];
    const series = new Map<string, AnalysisSeries>();
    for (const tool of Object.values(data.getAnalysisTools())) {
        const values = tool.getResults() as Record<string, (number | null)[]> | null;
        if (!values) continue;
        series.set(tool.name, {
            id: tool.name,
            label: (tool as { title?: string }).title ?? tool.name,
            labels: {},
            values,
            at: frameIndex => tool.getResult(frameIndex),
        });
    }
    for (const [id, result] of Object.entries(data.getPluginResults())) {
        const item = pluginSeries(id, result);
        if (item) series.set(id, item);
    }
    return [...series.values()];
}

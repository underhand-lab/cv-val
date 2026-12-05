export interface TimelineEvent {
    frameIndex: number;
    kind: string;
    name: string;
}

export function readTimelineEvents(value: unknown): TimelineEvent[] {
    if (!Array.isArray(value)) return [];
    return value.filter((event): event is TimelineEvent =>
        event != null && Number.isSafeInteger(event.frameIndex) && event.frameIndex >= 0 &&
        typeof event.kind === 'string' && !!event.kind.trim() &&
        typeof event.name === 'string' && !!event.name.trim());
}

export function readHiddenEventFrames(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((frame): frame is number => Number.isSafeInteger(frame) && frame >= 0))];
}

export function collectTimelineMarkers(
    pluginResults: Record<string, Record<string, unknown>>,
    localEvents: readonly TimelineEvent[],
    hiddenEventFrames: readonly number[],
) {
    const hidden = new Set(hiddenEventFrames);
    const markers = new Map<number, string>();
    const append = ({ frameIndex, name }: TimelineEvent) => {
        const previous = markers.get(frameIndex);
        markers.set(frameIndex, previous ? `${previous}\n${name}` : name);
    };
    for (const result of Object.values(pluginResults)) {
        for (const event of readTimelineEvents(result.events)) {
            if (!hidden.has(event.frameIndex)) append(event);
        }
    }
    localEvents.forEach(append);
    return markers;
}

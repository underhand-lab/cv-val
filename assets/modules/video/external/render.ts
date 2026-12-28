import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import type { PoseData } from '@cv-val-ui/compat/pose/core/pose-data';
import type { TrackBallData } from '@cv-val-ui/compat/track-ball/data/track-ball-data';
import type { TrackBatData } from '@cv-val-ui/compat/track-bat/data/track-bat-data';
import { drawArrow } from '../draw-arrow';
import type { OverlayDefinition, OverlayShape, PositionRef, ValueRef } from './definition';

export interface ShapeSettings { visible?: boolean; color?: string; scale?: number }
export interface ExternalOverlaySettings { visible?: boolean; shapes?: Record<string, ShapeSettings> }

type Point = [number, number];
type Box = readonly [number, number, number, number];
interface Frame { ctx: CanvasRenderingContext2D; data: CVValData; index: number }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function selectedBox({ data, index }: Frame, target: string): Box | null {
    if (!data.exist(target)) return null;
    const box = target === 'ball'
        ? (data.get(target) as TrackBallData).getSelectedBallAt(index)?.bbox
        : (data.get(target) as unknown as TrackBatData).getSelectedBatAt(index)?.bbox;
    return box?.length === 4 && box.every(finite) ? box : null;
}

function position(frame: Frame, ref: PositionRef): Point | null {
    const { ctx, data, index } = frame;
    if ('joint' in ref) {
        if (!data.exist(ref.target)) return null;
        const joint = (data.get(ref.target) as unknown as PoseData).getLandmarks2dList(0)?.[index]?.[ref.joint];
        return joint && finite(joint[0]) && finite(joint[1])
            ? [joint[0] * ctx.canvas.width, joint[1] * ctx.canvas.height] : null;
    }
    const box = selectedBox(frame, ref.target);
    if (!box) return null;
    const [x, y, width, height] = box;
    if (ref.box === 'center') return [x + width / 2, y + height / 2];
    return [ref.box.endsWith('right') ? x + width : x, ref.box.startsWith('bottom') ? y + height : y];
}

const framePositions = new WeakMap<object, Map<number, number>>();

/** 플러그인 결과의 배열 위치를 `frameIndex`로 찾습니다. */
function value({ data, index }: Frame, ref: ValueRef): number | null {
    const result = data.getPluginResult(ref.plugin);
    if (!result || !Array.isArray(result.frames)) return null;
    let positions = framePositions.get(result);
    if (!positions) {
        positions = new Map(result.frames.map((frame, at) => [finite(frame?.frameIndex) ? frame.frameIndex : at, at]));
        framePositions.set(result, positions);
    }
    const at = positions.get(index);
    const column = (result.values as Record<string, unknown> | undefined)?.[ref.key];
    const found = at !== undefined && Array.isArray(column) ? column[at] : null;
    return finite(found) ? found : null;
}

function drawShape(frame: Frame, shape: OverlayShape, settings: ShapeSettings) {
    const { ctx } = frame;
    ctx.fillStyle = ctx.strokeStyle = settings.color ?? shape.color ?? '#ffffff';
    switch (shape.type) {
        case 'point': {
            const at = position(frame, shape.at);
            if (at) fillCircle(ctx, at, shape.radius ?? 4);
            break;
        }
        case 'line': {
            const points = shape.points.map(ref => position(frame, ref));
            if (!points.every(point => point !== null)) break;
            ctx.lineWidth = shape.width ?? 2;
            ctx.beginPath();
            points.forEach(([x, y]) => ctx.lineTo(x, y));
            ctx.stroke();
            break;
        }
        case 'vector': {
            const origin = position(frame, shape.origin), toward = position(frame, shape.toward);
            const length = (value(frame, shape.magnitude) ?? 0) * (settings.scale ?? shape.scale ?? 1);
            if (!origin || !toward || length <= 0) break;
            const dx = toward[0] - origin[0], dy = toward[1] - origin[1], distance = Math.hypot(dx, dy);
            if (!distance) break;
            if (shape.originRadius) fillCircle(ctx, origin, shape.originRadius);
            drawArrow(ctx, origin[0], origin[1], origin[0] + dx / distance * length, origin[1] + dy / distance * length,
                settings.color ?? shape.color ?? '#ffffff', shape.width ?? 2);
            break;
        }
        case 'rect': {
            const box = selectedBox(frame, shape.target);
            if (!box) break;
            ctx.lineWidth = shape.width ?? 2;
            ctx.strokeRect(...box);
            break;
        }
        case 'text': {
            const at = position(frame, shape.at), number = value(frame, shape.value);
            if (!at || number === null) break;
            ctx.font = `bold ${shape.size ?? 24}px Arial`;
            ctx.fillText(number.toFixed(shape.digits ?? 1) + (shape.suffix ?? ''), at[0], at[1]);
            break;
        }
    }
}

function fillCircle(ctx: CanvasRenderingContext2D, [x, y]: Point, radius: number) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fill();
}

export function drawOverlayDefinition(ctx: CanvasRenderingContext2D, index: number, data: CVValData,
    { shapes }: OverlayDefinition, settings: ExternalOverlaySettings) {
    const frame = { ctx, data, index };
    for (const shape of shapes) {
        const own = settings.shapes?.[shape.id] ?? {};
        if (own.visible === false) continue;
        ctx.save();
        drawShape(frame, shape, own);
        ctx.restore();
    }
}

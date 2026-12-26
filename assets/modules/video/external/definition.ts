import Ajv, { type ValidateFunction } from 'ajv';
import schema from './overlay-definition.schema.json';

export const OVERLAY_DEFINITION_LIMIT = 64 * 1024;
/** 영상 좌표를 읽을 수 있는 대상과 참조 방식 */
const TARGET_KINDS: Readonly<Record<string, 'joint' | 'box'>> = { pose: 'joint', ball: 'box', bat: 'box' };

export type BoxAnchor = 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type PositionRef = { target: string; joint: string } | { target: string; box: BoxAnchor };
export interface ValueRef { plugin: string; key: string }

interface ShapeBase { id: string; label?: string; color?: string }
export type OverlayShape = ShapeBase & (
    | { type: 'point'; at: PositionRef; radius?: number }
    | { type: 'line'; points: PositionRef[]; width?: number }
    | { type: 'vector'; origin: PositionRef; toward: PositionRef; magnitude: ValueRef; scale?: number; originRadius?: number; width?: number }
    | { type: 'rect'; target: string; width?: number }
    | { type: 'text'; at: PositionRef; value: ValueRef; digits?: number; suffix?: string; size?: number }
);

export interface OverlayDefinition {
    schemaVersion: 1;
    id: string;
    version: string;
    label: string;
    requires: { targets?: Record<string, string[]>; plugins?: Record<string, string[]> };
    shapes: OverlayShape[];
}

let validate: ValidateFunction | undefined;

function references(shape: OverlayShape): { positions: PositionRef[]; values: ValueRef[] } {
    switch (shape.type) {
        case 'point': return { positions: [shape.at], values: [] };
        case 'line': return { positions: shape.points, values: [] };
        case 'vector': return { positions: [shape.origin, shape.toward], values: [shape.magnitude] };
        case 'rect': return { positions: [{ target: shape.target, box: 'center' }], values: [] };
        case 'text': return { positions: [shape.at], values: [shape.value] };
    }
}

function schemaError({ errors }: ValidateFunction) {
    // oneOf 오류는 모든 도형 형식의 오류를 함께 담으므로 위치가 가장 구체적인 오류를 보여 줍니다.
    const error = errors?.reduce((best, item) => item.dataPath.length > best.dataPath.length ? item : best);
    return `${error?.dataPath || 'definition'} ${error?.message ?? 'is invalid'}`;
}

/** 정의를 검증합니다. 스키마로 표현할 수 없는 참조 관계도 함께 확인합니다. */
export function validateOverlayDefinition(value: unknown): OverlayDefinition {
    validate ??= new Ajv().compile(schema);
    if (!validate(value)) throw new Error(schemaError(validate));
    const definition = value as OverlayDefinition;
    const { targets = {}, plugins = {} } = definition.requires;
    for (const target of Object.keys(targets)) {
        if (!Object.hasOwn(TARGET_KINDS, target)) throw new Error(`Unsupported target: ${target}`);
    }
    const ids = new Set<string>();
    for (const shape of definition.shapes) {
        if (ids.has(shape.id)) throw new Error(`Duplicate shape ID: ${shape.id}`);
        ids.add(shape.id);
        const { positions, values } = references(shape);
        for (const position of positions) {
            if (!Object.hasOwn(targets, position.target)) throw new Error(`Target is not listed in requires: ${position.target}`);
            if (!(TARGET_KINDS[position.target] in position)) {
                throw new Error(`Target ${position.target} needs a ${TARGET_KINDS[position.target]} reference`);
            }
        }
        for (const { plugin } of values) {
            if (!Object.hasOwn(plugins, plugin)) throw new Error(`Plugin is not listed in requires: ${plugin}`);
        }
    }
    return definition;
}

export function parseOverlayDefinition(text: string): OverlayDefinition {
    if (new TextEncoder().encode(text).byteLength > OVERLAY_DEFINITION_LIMIT) throw new Error('Overlay definition exceeds 64 KiB');
    return validateOverlayDefinition(JSON.parse(text));
}

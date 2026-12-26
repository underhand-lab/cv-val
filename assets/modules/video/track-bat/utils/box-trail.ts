import type { TrackBatData } from '@cv-val-ui/compat/track-bat/data/track-bat-data';

export interface BoxTrailOptions { batColor: string; trailColor: string; trailLen: number }

/** 마스크가 없는 결과에서 상자 중심의 이동 궤적과 현재 상자를 그립니다. */
export function drawBoxTrail(ctx: CanvasRenderingContext2D, frameIdx: number, data: TrackBatData, options: BoxTrailOptions) {
    const boxAt = (index: number) => {
        const box = data.getSelectedBatAt(index)?.bbox;
        return box?.length === 4 ? box : null;
    };
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';

    ctx.strokeStyle = options.trailColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    let connected = false;
    // 마스크 궤적처럼 trailLen은 이어 그릴 구간 수이므로 점은 하나 더 필요합니다.
    for (let index = Math.max(0, frameIdx - (options.trailLen || 0)); index <= frameIdx; index++) {
        const box = boxAt(index);
        if (box) {
            const x = box[0] + box[2] / 2, y = box[1] + box[3] / 2;
            if (connected) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
        }
        connected = box !== null;
    }
    ctx.stroke();

    const current = boxAt(frameIdx);
    if (current) {
        ctx.strokeStyle = options.batColor;
        ctx.lineWidth = 3;
        ctx.strokeRect(...current);
    }
    ctx.restore();
}

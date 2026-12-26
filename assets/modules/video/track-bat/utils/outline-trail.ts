import type { TrackBatData } from '@cv-val-ui/compat/track-bat/data/track-bat-data';
import type { BoxTrailOptions } from './box-trail';

type Point = [number, number];

/** 외곽선과 같은 시계 방향의 볼록 껍질을 구합니다. */
function convexHull(points: Point[]): Point[] {
    const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (ordered: Point[]) => {
        const chain: Point[] = [];
        for (const point of ordered) {
            while (chain.length > 1) {
                const [ax, ay] = chain[chain.length - 2], [bx, by] = chain[chain.length - 1];
                if ((bx - ax) * (point[1] - ay) - (by - ay) * (point[0] - ax) > 0) break;
                chain.pop();
            }
            chain.push(point);
        }
        return chain.slice(0, -1);
    };
    return [...half(sorted), ...half(sorted.reverse())];
}

function addPolygon(path: Path2D, points: Point[]) {
    points.forEach(([x, y], index) => index ? path.lineTo(x, y) : path.moveTo(x, y));
    path.closePath();
}

/** 배트 외곽선과 연속한 프레임 사이를 지나간 영역을 그립니다. 외곽선이 없는 결과이면 false를 반환합니다. */
export function drawOutlineTrail(ctx: CanvasRenderingContext2D, frameIdx: number, data: TrackBatData, options: BoxTrailOptions) {
    const start = Math.max(0, frameIdx - (options.trailLen || 0));
    const outlines = Array.from({ length: frameIdx - start + 1 }, (_, offset) => {
        const outline = data.getSelectedBatAt(start + offset)?.outline;
        return outline && outline.length > 2 ? outline : null;
    });
    if (!outlines.some(Boolean)) return false;

    // 모든 다각형의 방향이 같아 겹친 영역도 한 번만 칠해집니다.
    const trail = new Path2D();
    outlines.forEach((outline, index) => {
        if (!outline) return;
        addPolygon(trail, outline);
        const previous = outlines[index - 1];
        if (previous) addPolygon(trail, convexHull([...previous, ...outline]));
    });

    const current = outlines[outlines.length - 1];
    ctx.save();
    if (current) {
        const bat = new Path2D();
        addPolygon(bat, current);
        ctx.fillStyle = options.batColor;
        ctx.fill(bat);
        // 현재 배트 위에는 궤적 색을 덧칠하지 않습니다.
        bat.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.clip(bat, 'evenodd');
    }
    ctx.fillStyle = options.trailColor;
    if (options.trailLen > 0) ctx.fill(trail);
    ctx.restore();
    return true;
}

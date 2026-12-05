import { useState, useCallback, useRef } from 'react';
import { getRgba } from '@shared/utils/getRgba'
import { CVValData } from '@backend/cv-val/core/data/cvval-data';

import { TrackBatData } from '@cv-val-ui/compat/track-bat/data/track-bat-data';
import { BatDetectedObject } from '@cv-val-ui/compat/track-bat/types';
import featureName from '@cv-val-ui/compat/track-bat/constant';
import { applyMaskToBuffer, processMasking } from '@modules/video/track-bat/utils/mask-utils';

export interface ColorsState {
	batColor: string;
	trailColor: string;
}

/**
 * TrackBatFrameMaker의 복잡한 픽셀 조작 및 마스킹 로직을 
 * React 환경에서 사용할 수 있도록 변환한 Custom Hook입니다.
 */
export const useTrackBatFrame = (trackData: CVValData | null) => {
	const [trailLen, setTrailLen] = useState<number>(3);
	const [colors, setColors] = useState<ColorsState>({
		batColor: '#ff8000',
		trailColor: '#00ff00'
	});

	const offscreenRef = useRef<HTMLCanvasElement | null>(null);
	const cachedImageData = useRef<ImageData | null>(null);

	const getTrailLayer = useCallback((idx: number, length?: number): HTMLCanvasElement | null => {
		if (!trackData || !trackData.exist(featureName) || idx < 0) return null;

		const batData = trackData.get(featureName) as TrackBatData;

		// 1. 마스크 데이터 존재 여부 확인 및 크기 계산
		let sampleBat: BatDetectedObject | null = null;
		for (let i = idx; i >= 0; i--) {
			sampleBat = batData.getSelectedBatAt(i);
			if (sampleBat?.maskConfidenceMap?.[0]?.length) break;
		}
		if (!sampleBat?.maskConfidenceMap?.[0]?.length) return null;

		const maskW = sampleBat.maskConfidenceMap[0].length;
		const maskH = sampleBat.maskConfidenceMap.length;

		if (!offscreenRef.current) offscreenRef.current = document.createElement('canvas');
		const canvas = offscreenRef.current;

		if (canvas.width !== maskW || canvas.height !== maskH) {
			canvas.width = maskW;
			canvas.height = maskH;
			const ctx2d = canvas.getContext('2d');
			if (ctx2d) {
				cachedImageData.current = ctx2d.createImageData(maskW, maskH);
			}
		}

		const ctx = canvas.getContext('2d');
		if (!ctx || !cachedImageData.current) return null;

		const pixelBuffer = cachedImageData.current.data;
		pixelBuffer.fill(0); // 매 프레임 투명하게 초기화

		const actualConf = (trackData as any).getConf ? (trackData as any).getConf() : 0.1;

		const batRGBA = getRgba(colors.batColor);
		const trailRGBA = getRgba(colors.trailColor);

		// 2. 궤적 및 배트 마스킹 (픽셀 데이터 생성)
		const effectiveLen = length !== undefined ? length : trailLen;
		const startIdx = Math.max(1, idx - effectiveLen + 1);
		for (let i = startIdx; i <= idx; i++) {
			const prev = batData.getSelectedBatAt(i - 1);
			const curr = batData.getSelectedBatAt(i);
			processMasking(pixelBuffer, prev, curr, actualConf, trailRGBA, maskW, maskH);
		}

		const nowBat = batData.getSelectedBatAt(idx);
		if (nowBat?.maskConfidenceMap) {
			applyMaskToBuffer(pixelBuffer, nowBat.maskConfidenceMap, actualConf, batRGBA, maskW, maskH);
		}

		ctx.putImageData(cachedImageData.current, 0, 0);

		// 3. ✅ 배경 없이 '마스크 레이어'만 있는 캔버스 반환
		// (메모리 효율을 위해 새로운 캔버스를 복사해서 반환합니다)
		const layerCanvas = document.createElement('canvas');
		layerCanvas.width = maskW;
		layerCanvas.height = maskH;
		const layerCtx = layerCanvas.getContext('2d');
		if (layerCtx) {
			layerCtx.drawImage(canvas, 0, 0);
		}

		return layerCanvas;
	}, [trackData, colors, trailLen]);

	/**
	 * ✅ 편집 모드용 레이어 반환 (모든 후보군 시각화)
	 */
	const getEditLayer = useCallback((idx: number, candidates: any[], selectedIdx: number): HTMLCanvasElement | null => {
		if (!trackData) return null;
		const rawImg = trackData.getRawImgList(0)?.[idx] as ImageBitmap | undefined;
		const trailLayer = getTrailLayer(idx, 1);
		const baseW = rawImg?.width || trailLayer?.width || 1;
		const baseH = rawImg?.height || trailLayer?.height || 1;

		const canvas = document.createElement('canvas');
		canvas.width = baseW;
		canvas.height = baseH;
		const ctx = canvas.getContext('2d');
		if (!ctx) return null;

		if (trailLayer) {
			ctx.drawImage(trailLayer, 0, 0, baseW, baseH);
		}

		// 모든 후보군 박스 시각화
		candidates.forEach((cand, i) => {
			const isSelected = selectedIdx === i;
			const box = cand.bbox || (() => {
				if (!cand.maskConfidenceMap) return null;
				const rows = cand.maskConfidenceMap.length;
				const cols = cand.maskConfidenceMap[0].length;
				let minX = cols, maxX = 0, minY = rows, maxY = 0;
				let found = false;
				for (let y = 0; y < rows; y++) {
					for (let x = 0; x < cols; x++) {
						if (cand.maskConfidenceMap[y][x] > 0.1) {
							minX = Math.min(minX, x);
							maxX = Math.max(maxX, x);
							minY = Math.min(minY, y);
							maxY = Math.max(maxY, y);
							found = true;
						}
					}
				}
				if (!found) return null;
				const sx = baseW / cols;
				const sy = baseH / rows;
				return [minX * sx, minY * sy, (maxX - minX + 1) * sx, (maxY - minY + 1) * sy] as [number, number, number, number];
			})() as [number, number, number, number] | null;
			if (!box) return;

			const [bx, by, bw, bh] = box;
			ctx.strokeStyle = isSelected ? '#007bff' : 'rgba(255, 255, 0, 0.7)';
			ctx.lineWidth = isSelected ? 4 : 2;
			ctx.strokeRect(bx, by, bw, bh);

			ctx.fillStyle = isSelected ? '#007bff' : 'rgba(0, 0, 0, 0.5)';
			ctx.fillRect(bx, by - 25, 35, 25);
			ctx.fillStyle = 'white';
			ctx.font = 'bold 16px Arial';
			ctx.fillText(`${i + 1}`, bx + 5, by - 7);
		});

		return canvas;
	}, [getTrailLayer, trackData]);

	return { colors, setColors, trailLen, setTrailLen, getTrailLayer, getEditLayer };
};

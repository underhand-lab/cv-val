import React, { useState, useEffect, useRef, ChangeEvent } from 'react';
import Modal from '@shared/components/Modal';
import { Div, Select, Button } from '@shared/bridges/UIBridge';
import SearchableSelect from '@shared/components/SearchableSelect';
import vars from '@shared/components/ui-brick/variables';

import { useTranslation } from 'react-i18next';
import type { ModelProgress } from '../../../../../../backend/javascript/models/shared/contract';
import { ModelTransferStatus } from '@shared/models/ModelTransferStatus';

interface VideoProcessorModalProps {
	isOpen: boolean;
	onClose: () => void;
	title?: string;
	analysisMap: Record<string, Record<string, any>>;
	emptyModelsMessage?: string;
	onManageModels?: () => void;
	onProcess: (target: string, modelKey: string) => void;
	onCancel?: () => void;
	isProcessing: boolean;
	progress: { current: number; total: number };
	provider?: string;
	videoDetails?: { backend?: string; device?: string; output?: string; cacheDisabled?: boolean };
	statusKey?: string;
	modelProgress?: ModelProgress | null;
	cancellingModel?: boolean;
	errorMessage?: string | null;
}

type VideoProcessorPanelProps = Omit<VideoProcessorModalProps, 'isOpen' | 'onClose' | 'title'> & { canProcess: boolean; modelSelection?: { target: string; model: string } };

type ProcessorProps = VideoProcessorModalProps | VideoProcessorPanelProps;

function VideoProcessor(props: ProcessorProps) {
	const {
		analysisMap = {},
		emptyModelsMessage,
		onManageModels,
		onProcess,
		onCancel,
		isProcessing,
		progress,
		provider,
		videoDetails,
		statusKey,
		modelProgress,
		cancellingModel = false,
		errorMessage,
	} = props;
	const canProcess = 'canProcess' in props ? props.canProcess : true;
	const { t } = useTranslation();
	const targets = Object.keys(analysisMap);
	const showEmptyModelNotice = targets.length === 0 && Boolean(emptyModelsMessage);
	const completed = statusKey === "label-completed" || statusKey === "label-completed-no-pose";
	const [selectedTarget, setSelectedTarget] = useState<string>('');
	const [selectedModel, setSelectedModel] = useState<string>('');

	useEffect(() => {
		setSelectedTarget(target => Object.hasOwn(analysisMap, target) ? target : Object.keys(analysisMap)[0] ?? '');
	}, [analysisMap]);

	useEffect(() => {
		const models = analysisMap[selectedTarget] ?? {};
		setSelectedModel(model => Object.hasOwn(models, model) ? model : Object.keys(models)[0] ?? '');
	}, [selectedTarget, analysisMap]);

	const selection = 'canProcess' in props ? props.modelSelection : undefined;
	const appliedSelection = useRef<typeof selection>(undefined);
	useEffect(() => {
		if (!selection || selection === appliedSelection.current || !Object.hasOwn(analysisMap[selection.target] ?? {}, selection.model)) return;
		appliedSelection.current = selection;
		setSelectedTarget(selection.target);
		setSelectedModel(selection.model);
	}, [selection, analysisMap]);

	const handleStart = () => {
		if (selectedTarget && selectedModel) {
			onProcess(selectedTarget, selectedModel);
		}
	};

	const currentModels = Object.entries(analysisMap[selectedTarget] ?? {}).map(([id, model]) => ({
		label: typeof model === 'string' ? model : model.label ?? id,
		value: id,
	}));

	const content = (
			<Div style={{ display: 'flex', gap: '15px', flexDirection: 'column' }}>
				{showEmptyModelNotice && <div role="status">
					<p>{emptyModelsMessage}</p>
					{onManageModels && <Button onClick={onManageModels}>{t('models.packageManagement')}</Button>}
				</div>}
				<Div style={{ display: 'flex', flexDirection: 'row', gap: '10px', justifyContent: 'space-between', flexWrap: 'wrap' }}>
					<Div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
						<label htmlFor="target-select" style={{ minWidth: '80px' }}>{t('settings.analysisTarget', '분석 대상')}</label>
						<Select
							id="target-select"
							value={selectedTarget}
							onChange={(e: ChangeEvent<HTMLSelectElement>) => setSelectedTarget(e.target.value)}
							disabled={isProcessing}
							options={targets.map(target => ({ label: t(`analysisLabels.${target}`, target), value: target }))}
							style={{ flex: 1 }}
						/>
					</Div>

					<Div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
						<label htmlFor="model-select" style={{ minWidth: '80px' }}>{t('settings.analysisModel', '분석 모델')}</label>
						<Div style={{ 
							flex: 1, 
							opacity: (isProcessing || currentModels.length === 0) ? 0.5 : 1,
							pointerEvents: (isProcessing || currentModels.length === 0) ? 'none' : 'auto'
						}}>
							<SearchableSelect
								id="model-select"
								ariaLabel={t('settings.analysisModel', '분석 모델')}
								value={selectedModel}
								sections={[{ 
									options: currentModels
								}]}
								onChange={setSelectedModel}
								placeholder={t('settings.searchModel', '모델 검색...')}
							/>
						</Div>
					</Div>
				</Div>

				<Div>
					<Button
						style={{ width: '100%', margin: '0px', padding: '12px 24px', fontSize: '16px' }}
						onClick={handleStart}
						disabled={!currentModels.some(model => model.value === selectedModel) || isProcessing || !canProcess}
					>
						{isProcessing ? t(['shared.processing', 'common.processing']) : t(['shared.startAnalysis', 'common.startAnalysis'])}
					</Button>
					{isProcessing && onCancel && modelProgress?.phase !== 'committing' && (
						<Button
							style={{ width: '100%', margin: '8px 0 0', padding: '10px 24px', fontSize: '14px' }}
							onClick={onCancel}
							disabled={cancellingModel}
						>
							{t(['shared.cancel', 'common.cancel'])}
						</Button>
					)}

					<Div id="status-section" style={{ marginTop: '15px' }}>
						{modelProgress && <ModelTransferStatus progress={modelProgress} cancelling={cancellingModel} />}
						{!modelProgress && (
							<p style={{ fontSize: '14px', color: '#666' }}>
								{statusKey ? t(`status.${statusKey}`, statusKey) : ''}
								{isProcessing && videoDetails && ` · ${t('status.videoDevice', {
									backend: videoDetails.backend ?? t('status.unknownDecoder', 'decoder unknown'),
									device: t(`status.decodeDevice.${videoDetails.device ?? 'unknown'}`, { defaultValue: videoDetails.device ?? 'unknown' }),
									output: t(`status.decodeOutput.${videoDetails.output ?? 'unknown'}`, { defaultValue: videoDetails.output ?? 'unknown' }),
									defaultValue: `Video: ${videoDetails.backend ?? 'unknown'} · ${videoDetails.device ?? 'device unknown'} · ${videoDetails.output ?? 'output unknown'}`
								})}`}
								{isProcessing && (statusKey?.includes('model-loading') || statusKey?.includes('on-process')) && ` · ${t('status.modelDevice', { device: provider ? provider.toUpperCase() : 'GPU', defaultValue: `Model: ${provider ? provider.toUpperCase() : 'GPU'}` })}`}
								{isProcessing && (statusKey?.includes('model-loading') || statusKey?.includes('on-process')) && videoDetails && ` · ${t('status.videoDevice', {
									backend: videoDetails.backend ?? t('status.unknownDecoder', 'decoder unknown'),
									device: t(`status.decodeDevice.${videoDetails.device ?? 'unknown'}`, { defaultValue: videoDetails.device ?? 'unknown' }),
									output: t(`status.decodeOutput.${videoDetails.output ?? 'unknown'}`, { defaultValue: videoDetails.output ?? 'unknown' }),
									defaultValue: `Video: ${videoDetails.backend ?? 'unknown'} · ${videoDetails.device ?? 'device unknown'} · ${videoDetails.output ?? 'output unknown'}`
								})}`}
								{videoDetails?.cacheDisabled && ` · ${t('status.frameCacheDisabled', 'Local frame cache unavailable')}`}
                                {isProcessing && statusKey === 'label-video-saving-frames' && ` · ${t('status.savedFrames', { count: progress.current, defaultValue: '{{count}} frames saved' })}`}
                                {isProcessing && progress.total > 0 && ` : ${progress.current} / ${progress.total}`}
							</p>
						)}
						{errorMessage && (
							<p style={{ fontSize: '13px', color: '#c0392b', marginTop: '6px' }}>
								{t('status.errorDetail', 'Error detail')}: {errorMessage}
							</p>
						)}

						{!modelProgress && <Div id="progress-bar-container" style={{
							width: 'calc(100% - 20px)', height: '10px', background: vars.surface, borderRadius: '5px', overflow: 'hidden'
						}}>
							<Div
								id="progress-bar"
								style={{
									width: `${(progress.current / Math.max(progress.total, 1)) * 100}%`,
									height: '100%',
									background: vars.primary,
									transition: completed ? 'none' : 'width 0.3s ease'
								}}
							></Div>
						</Div>}
					</Div>
				</Div>
			</Div>
	);
	if (!('isOpen' in props)) return content;
	return (
		<Modal isOpen={props.isOpen} onClose={() => !isProcessing && props.onClose()} title={t('navigation.newAnalysis', props.title ?? '비디오 처리')}>
			{content}
		</Modal>
	);
}

export function VideoProcessorPanel(props: VideoProcessorPanelProps) {
	return <VideoProcessor {...props} />;
}

export default function VideoProcessorModal(props: VideoProcessorModalProps) {
	return <VideoProcessor {...props} />;
}

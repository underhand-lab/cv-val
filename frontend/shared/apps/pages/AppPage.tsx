import { errorMessage } from '@shared/utils/error-message';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './AppPage.css';

import enTranslation from './locales/en/translation.json';
import koTranslation from './locales/ko/translation.json';

import { Box, Button, Div, FixedFooter, InputFile, InputSlider, Wrapper } from '@shared/bridges/UIBridge.ts';
import i18n from '@shared/utils/i18n';
import { saveBlobWithPicker } from "@shared/utils/save-blob";
import { setCVValLocaleRegistrar } from '@backend/cv-val/core/data/cvval-analysis-tool-manager';

i18n.addResourceBundle('en', 'translation', enTranslation, true, true);
i18n.addResourceBundle('ko', 'translation', koTranslation, true, true);
setCVValLocaleRegistrar((lng, resources) => {
	i18n.addResourceBundle(lng, 'translation', resources as any, true, true);
});

import { useModuleLoader } from '@cv-val/gui/hooks/useModuleLoader';
import PanelModuleContainer from '@cv-val/gui/component/panel-module-container/PanelModuleContainer';

import Navigation from '@apps/common/bridges/NavigationBridge';
import VideoProcessorModal from '@cv-val/gui/component/VideoProcessorModal';
import { ANALYSIS_FILE_EXTENSIONS } from '@apps/features/app/analysis-file-converters';
import { toCVValBlob } from '@cv-val/gui/browser/cvval-file-handler';
import { ToolAddModal, AppSettingsModal, WasmPluginsModal } from '@apps/features/app/components';

import { useAppLogic, VIDEO_EXTENSIONS } from '@apps/features/app/hooks/useAppLogic';
import { usePlaybackControlsTap } from '@apps/features/app/hooks/usePlaybackControlsTap';

import { ALL_AVAILABLE_MODULES } from '../FeatureRegistry';
import { listAnalysisModels } from '@apps/models/catalog';
import { CANCELLED } from '@shared/models/transfer';
import { getModelStorage } from '@apps/models/desktop';
import ModelStorageModal from '@apps/models/ModelStorageModal';
import type { DesktopPlugins, InstalledModel, PluginResultsUpdate } from '@shared/models/contract';
import { vars, getSystemTheme, setThemeMode, setGlobalFont } from '@shared/bridges/UIBridge.ts';

const ALL_EXTENSIONS = [...ANALYSIS_FILE_EXTENSIONS, ...VIDEO_EXTENSIONS, '.pipeline.json'].join(',');

const AppPage: React.FC = () => {
	const { t } = useTranslation();
	const logic = useAppLogic();
	const [isProcessModalOpen, setProcessModalOpen] = useState(false);
	const [modelError, setModelError] = useState<string | null>(null);
	const [isModelStorageOpen, setModelStorageOpen] = useState(false);
	const [isWasmPluginsOpen, setWasmPluginsOpen] = useState(false);
	const [installedModels, setInstalledModels] = useState<InstalledModel[]>([]);
	const modelStorage = getModelStorage();
	const wasmPlugins = (window as Window & { api?: { plugins?: DesktopPlugins } }).api?.plugins;
	const analysisModels = useMemo(() => listAnalysisModels(installedModels), [installedModels]);
	const refreshModels = useCallback(async () => {
		setInstalledModels(await modelStorage.list());
	}, [modelStorage]);

	useEffect(() => {
		const refresh = () => { void refreshModels().catch(console.error); };
		refresh();
		window.addEventListener('focus', refresh);
		return () => window.removeEventListener('focus', refresh);
	}, [refreshModels]);
	const [isToolModalOpen, setToolModalOpen] = useState(false);
	const [isSettingsModalOpen, setSettingsModalOpen] = useState(false);
	const [toolModalResolve, setToolModalResolve] = useState<((value: string | undefined) => void) | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);
	const { controlsVisible, playbackTapHandlers } = usePlaybackControlsTap(
		!isProcessModalOpen && !isModelStorageOpen && !isToolModalOpen && !isSettingsModalOpen,
	);

	// 전역 UI 상태를 AppPage에서 관리
	const [themeMode, setThemeModeState] = useState<'light' | 'dark'>(getSystemTheme);
	const [currentFont, setCurrentFont] = useState(vars.font);

	const dataInputRef = useRef<HTMLInputElement | null>(null);
	const videoInputRef = useRef<HTMLInputElement | null>(null);
	const pluginInputRef = useRef<HTMLInputElement | null>(null);
	const handleLoadModule = useModuleLoader([], (plugin) => {
		logic.setActiveModules(prev => [...prev, plugin]);
		// 로컬 스토리지에 플러그인 정보 저장
		const saved = localStorage.getItem('cvval_local_plugins');
		const plugins = saved ? JSON.parse(saved) : [];
		if (!plugins.find((p: any) => p.id === plugin.type)) {
			const updated = [...plugins, { id: plugin.type, title: plugin.title }];
			localStorage.setItem('cvval_local_plugins', JSON.stringify(updated));
			window.dispatchEvent(new Event('cvval_plugins_updated'));
		}
	});

	const currentIdxRef = useRef(logic.currentIdx);
	useEffect(() => { currentIdxRef.current = logic.currentIdx; }, [logic.currentIdx]);

	const playbackFrames = logic.processedData.getRawImgList(0);
	const playbackMetadata = logic.processedData.getVideoMetadata(0);
	const { setCurrentIdx } = logic;
	useEffect(() => {
		if (!isPlaying || !playbackFrames?.length) return;
		const interval = setInterval(() => {
			const nextIdx = currentIdxRef.current + 1;
			if (nextIdx < playbackFrames.length) {
				currentIdxRef.current = nextIdx;
				setCurrentIdx(nextIdx);
			} else if (!playbackMetadata?.decoding) {
				setIsPlaying(false);
			}
		}, 1000 / (playbackMetadata?.fps || 30));
		return () => clearInterval(interval);
	}, [isPlaying, playbackFrames, playbackMetadata, setCurrentIdx]);

	const handleTogglePlay = () => {
		const frameCnt = logic.processedData ? logic.processedData.getFrameCnt() : 0;
		if (frameCnt <= 0) return;

		const maxFrame = frameCnt - 1;
		if (!isPlaying && logic.currentIdx >= maxFrame && !playbackMetadata?.decoding) {
			logic.setCurrentIdx(0);
		}
		setIsPlaying(!isPlaying);
	};

	const handlePrevFrame = () => {
		const frameCnt = logic.processedData ? logic.processedData.getFrameCnt() : 0;
		if (frameCnt <= 0) return;
		setIsPlaying(false);
		logic.setCurrentIdx(Math.max(0, logic.currentIdx - 1));
	};

	const handleNextFrame = () => {
		const frameCnt = logic.processedData ? logic.processedData.getFrameCnt() : 0;
		if (frameCnt <= 0) return;
		setIsPlaying(false);
		const maxFrame = frameCnt - 1;
		logic.setCurrentIdx(Math.min(maxFrame, logic.currentIdx + 1));
	};

	// 도구 선택 모달을 열고 선택 결과를 Promise로 반환하는 함수
	const openToolSelectionModal = (): Promise<string | undefined> => {
		return new Promise((resolve) => {
			setToolModalResolve(() => resolve);
			setToolModalOpen(true);
		});
	};

	// 모달에서 도구가 선택되었을 때 호출되는 핸들러
	const handleToolModalSelection = (selectedKey: string | undefined) => {
		if (toolModalResolve) {
			toolModalResolve(selectedKey);
			setToolModalResolve(null);
		}
		setToolModalOpen(false);
	};

	return (
		<Wrapper style={{ fontFamily: currentFont, position: 'relative' }} {...playbackTapHandlers}>
			<InputFile ref={dataInputRef} style={{ display: 'none' }} accept={ALL_EXTENSIONS} onChange={async (e) => {
				const file = e.target.files?.[0]; if (file) { const res = await logic.loadData(file); if (res === "openProcessModal") setProcessModalOpen(true); }
			}} />
			<InputFile ref={videoInputRef} style={{ display: 'none' }} accept="video/*" onChange={async (e) => {
				if (await logic.handleVideoSelect(e.target.files)) setProcessModalOpen(true); e.target.value = "";
			}} />
			<InputFile ref={pluginInputRef} style={{ display: 'none' }} accept=".js" onChange={handleLoadModule} />
			<Navigation
				fileButtons={[
					{ name: t('settings.title'), action: () => setSettingsModalOpen(true) },
					{ name: t('models.title', 'Model management'), action: () => { void refreshModels().catch(console.error); setModelStorageOpen(true); } },
					{ name: t('plugins.title', 'Wasm plugins'), action: () => setWasmPluginsOpen(true) },
					{ name: t('navigation.newAnalysis', '새 분석'), action: () => { if (logic.processedData.getFrameCnt() > 0) setProcessModalOpen(true); else videoInputRef.current?.click(); } },
					{ name: t('navigation.load', '불러오기'), action: () => dataInputRef.current?.click() },
					...(logic.pipelineResult ? [{
						name: t('pipeline.save', 'Save pipeline result'),
						action: async () => {
							const result = logic.pipelineResult;
							if (!result) return;
							const blob = new Blob([JSON.stringify(result)], { type: 'application/json' });
							await saveBlobWithPicker(blob, `${result.packageId}.pipeline.json`,
								[{ accept: { 'application/json': ['.pipeline.json'] } }], true, '.pipeline.json');
						},
					}] : []),
					{
						name: t('navigation.save', '저장'), action: async () => {
							if (!logic.processedData || logic.processedData.getFrameCnt() === 0) return;
							try {
								const blob = await toCVValBlob(logic.processedData);
								await saveBlobWithPicker(blob, logic.processedData.getName(),
									[{ description: '통합 분석 데이터', accept: { 'application/cvval': ['.cvval'] } }],
									true, 'cvval');
							} catch (e) { alert("저장 중 오류가 발생했습니다."); }
						}
					}
				]}
				toolButtons={Object.keys(ALL_AVAILABLE_MODULES).map(key => ({ name: `${t(`analysisTools.${key.toLowerCase()}`, key)} ${t('common.add', '추가')}`, action: () => logic.handleAddModule(key) }))}
			/>
			<PanelModuleContainer
				modules={logic.activeModules}
				moduleRegistry={ALL_AVAILABLE_MODULES}
				data={logic.processedData}
				currentFrame={logic.currentIdx}
				onNextFrame={handleNextFrame}
				onCandidateSelect={(frameIdx, candidateIdx, type) => {
					if (!type) return;
					logic.handleEditorCandidateSelect(type, frameIdx, candidateIdx);
				}}
				onReorderModules={logic.setActiveModules}
				onAddModule={async () => {
					const selectedModuleKey = await openToolSelectionModal(); // selectedModuleKey는 모듈 타입 (예: 'pose')
					if (selectedModuleKey) {
						// logic.handleAddModule should return the newly created module
						return logic.handleAddModule(selectedModuleKey);
					}
					return undefined; // If no module selected, return undefined
				}}
			/>
			<FixedFooter className="playback-controls" data-playback-controls aria-hidden={!controlsVisible} inert={!controlsVisible} style={{
				position: 'absolute',
				bottom: 'env(safe-area-inset-bottom, 0px)',
				zIndex: 1100,
				pointerEvents: 'none',
			}}><Box className="container" style={{ backgroundColor: vars.playbackBackground, pointerEvents: controlsVisible ? 'auto' : 'none' }}><Div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
				<Div style={{ display: 'flex', gap: '8px', alignItems: 'center'}}>
					<Button
						onClick={handlePrevFrame}
						style={{ fontSize: '10px', width: '28px', height: '28px', padding: 0, alignItems: 'center' , fontFamily: 'Default' }}
					>
						{'❮'}
					</Button>
					<Button
						onClick={handleTogglePlay}
						style={{ fontSize: '12px', width: '30px', height: '30px', padding: 0, alignItems: 'center' , fontFamily: 'Default' }}
					>
						{isPlaying ? '⏸' : '▶'}
					</Button>
					<Button
						onClick={handleNextFrame}
						style={{ fontSize: '10px', width: '28px', height: '28px', padding: 0, alignItems: 'center' , fontFamily: 'Default' }}
					>
						{'❯'}
					</Button>
				</Div>
				<InputSlider
					min="0"
					max={logic.processedData ? logic.processedData.getFrameCnt() - 1 : 0}
					step="1"
					value={logic.currentIdx}
					onChange={(val) => { setIsPlaying(false); logic.setCurrentIdx(val); }}
					style={{ flex: 1 }}
				/>
			</Div></Box></FixedFooter>
			<VideoProcessorModal
				isOpen={isProcessModalOpen}
				onClose={() => { setModelError(null); setProcessModalOpen(false); }}
				analysisMap={analysisModels}
				emptyModelsMessage={t('models.noPipelineModels')}
				onManageModels={() => {
					setProcessModalOpen(false);
					setModelStorageOpen(true);
				}}
				onCancel={logic.cancelProcessing}
				onProcess={async (target, model) => {
					setModelError(null);
					const option = analysisModels[target]?.[model];
					const existingLabels = new Set<string>(logic.processedData.getResultLabels());
					for (const [label] of logic.processedData.getDataStore().getEntries()) existingLabels.add(label);
					for (const label of Object.keys(logic.pipelineResult?.targets ?? {})) existingLabels.add(label);
					const overlaps = (option?.resultLabels ?? []).filter(label => existingLabels.has(label));
					if (overlaps.length) {
						const previous = overlaps.map(label => {
							const source = logic.processedData.getAnalysisSource(label);
							const pipeline = logic.pipelineResult?.targets[label] ? logic.pipelineResult : undefined;
							const modelInfo = source ? `${source.packageId}@${source.packageVersion}`
								: pipeline ? `${pipeline.packageId}@${pipeline.packageVersion}` : t('analysis.unknownSource', '알 수 없는 모델');
							return `${label}: ${modelInfo}`;
						}).join('\n');
						const confirmed = window.confirm(t('analysis.confirmOverwrite', {
							labels: overlaps.join(', '), previous, next: `${model} (${option?.label ?? model})`,
							defaultValue: '이미 같은 결과 라벨이 있습니다: {{labels}}\n기존 분석: {{previous}}\n새 분석: {{next}}\n다시 분석하시겠습니까?',
						}));
						if (!confirmed) return;
					}
					try {
						await logic.handleProcessVideo(target, model);
						void refreshModels().catch(console.error);
					} catch (error) {
						const message = errorMessage(error, `Analysis failed for model ${model}`);
						if (message.endsWith(CANCELLED)) setModelError(t('models.cancelled'));
						else if (message !== 'Processing cancelled') setModelError(message);
					}
				}}
				isProcessing={logic.isProcessing}
				progress={logic.progress}
				provider={logic.provider}
				videoDetails={logic.videoDetails}
				statusKey={`label-${logic.status}`}
				errorMessage={modelError ?? logic.errorMessage}
			/>
			{logic.pluginErrors.length > 0 && <Div role="alert" style={{ position: 'absolute', top: 12, right: 12, zIndex: 2000, background: 'var(--surface, white)', padding: 12, maxWidth: 420 }}>
				{logic.pluginErrors.map(item => <div key={item.id}>{item.id}: {item.error}</div>)}
			</Div>}
			{Object.entries(logic.pluginStatuses).map(([id, state]) => <Div key={id} role="status" style={{ position: 'absolute', top: 12, left: 12, zIndex: 1900 }}>{id}: {state}</Div>)}

			<ToolAddModal
				isOpen={isToolModalOpen}
				onClose={() => handleToolModalSelection(undefined)}
				onToolSelect={handleToolModalSelection}
				pluginInputRef={pluginInputRef}
			/>

			<ModelStorageModal
				isOpen={isModelStorageOpen}
				close={() => setModelStorageOpen(false)}
				storage={modelStorage}
				installed={installedModels}
				refresh={refreshModels}
			/>

			<WasmPluginsModal
				isOpen={isWasmPluginsOpen}
				close={() => setWasmPluginsOpen(false)}
				api={wasmPlugins}
				sessionId={logic.activeVideoSessionId}
				onResults={(update: PluginResultsUpdate) => {
					if (update.sessionId !== logic.activeVideoSessionId) return;
					logic.applyPluginResults(update.analysisTools);
					logic.setPluginErrors(update.pluginErrors ?? []);
				}}
				onRemove={id => logic.removePluginResult(id)}
			/>

			<AppSettingsModal
				isOpen={isSettingsModalOpen}
				onClose={() => setSettingsModalOpen(false)}
				themeMode={themeMode}
				toggleTheme={() => {
					const next = themeMode === 'light' ? 'dark' : 'light';
					setThemeMode(next);
					setThemeModeState(next);
				}}
				font={currentFont}
				setFont={(f: string) => {
					setGlobalFont(f);
					setCurrentFont(f);
				}}
			/>
		</Wrapper>
	);
};

export default AppPage;

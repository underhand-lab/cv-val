import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './AppPage.css';

import enTranslation from './locales/en/translation.json';
import koTranslation from './locales/ko/translation.json';

import { Div, InputFile, Wrapper } from '@shared/bridges/UIBridge.ts';
import i18n from '@shared/utils/i18n';
import { saveBlobWithPicker } from "@shared/utils/save-blob";
import { setCVValLocaleRegistrar } from '@backend/cv-val/core/data/cvval-analysis-tool-manager';

i18n.addResourceBundle('en', 'translation', enTranslation, true, true);
i18n.addResourceBundle('ko', 'translation', koTranslation, true, true);
setCVValLocaleRegistrar((lng, resources) => {
	i18n.addResourceBundle(lng, 'translation', resources as any, true, true);
});

import PanelModuleContainer from '@cv-val-ui/gui/component/panel-module-container/PanelModuleContainer';

import Navigation from '@apps/common/bridges/NavigationBridge';
import { ANALYSIS_FILE_EXTENSIONS } from '@cv-val-ui/compat/analysis-file-converters';
import { toCVValBlob } from '@cv-val-ui/compat/cvval-file-handler';
import { encodePrimaryResult } from '@apps/workspace/results/saved-pipeline';
import PoloPlayback from '@apps/workspace/components/PoloPlayback';
import PoloModuleSettings from '@apps/workspace/components/PoloModuleSettings';
import PoloAppPanels, { settingsSections, type SettingsSection } from '@apps/workspace/components/PoloAppPanels';
import type { SearchableSelectHandle } from '@shared/components/SearchableSelect';
import PoloHeader, { type PoloAction } from '@apps/workspace/components/PoloHeader';
import PoloFavorites, { moduleFavoriteId, usePoloFavorites } from '@apps/workspace/components/PoloFavorites';
import { poloPanelRegistry, poloPanelTypes, usePoloPanelContent, type PoloPanelType } from '@apps/workspace/components/PoloPanelContent';
import type { GenericPanelLayoutHandle } from '@packages/panel-layout/components/GenericPanelLayout';
import type { AnalysisModule } from '@modules/types/analysis-module';

import { useAppLogic, VIDEO_EXTENSIONS } from '@apps/workspace/hooks/useAppLogic';
import { usePoloModuleCatalog } from '@apps/workspace/hooks/usePoloModuleCatalog';
import { modelFavoriteId, usePoloModels, type ModelSelection } from '@apps/workspace/hooks/usePoloModels';
import { usePoloPlayback } from '@apps/workspace/hooks/usePoloPlayback';

import { ALL_AVAILABLE_MODULES } from '@modules/ModuleRegistry';
import { vars, getSystemTheme } from '@shared/bridges/UIBridge.ts';

const ALL_EXTENSIONS = [...ANALYSIS_FILE_EXTENSIONS, ...VIDEO_EXTENSIONS, '.pipeline.json'].join(',');

const AppPage: React.FC = () => {
	const { t } = useTranslation();
	const logic = useAppLogic();
	const models = usePoloModels();
	const [modelSelection, setModelSelection] = useState<ModelSelection>();
	const [settingsSection, setSettingsSection] = useState<SettingsSection>('appearance');
	const searchRef = useRef<SearchableSelectHandle>(null);
	const moduleRequest = useRef<((item: AnalysisModule | undefined) => void) | undefined>(undefined);
	const panelHandle = useRef<GenericPanelLayoutHandle<AnalysisModule>>(null);
	const panels = usePoloPanelContent();

	const openPanel = (type: PoloPanelType) => {
		const existing = logic.activeModules.find(module => module.type === type);
		if (existing) {
			const id = panelHandle.current?.getInternalId(existing);
			if (id) panelHandle.current?.activateItem?.(id);
			return;
		}
		const panel = poloPanelRegistry[type];
		logic.setActiveModules(current => current.some(module => module.type === type) ? current : [...current, { ...panel }]);
	};

	const finishModuleRequest = useCallback((item?: AnalysisModule) => {
		const resolve = moduleRequest.current;
		moduleRequest.current = undefined;
		resolve?.(item);
	}, []);

	const requestModule = () => {
		finishModuleRequest();
		const search = searchRef.current;
		if (!search) return Promise.resolve(undefined);
		return new Promise<AnalysisModule | undefined>(resolve => {
			moduleRequest.current = resolve;
			search.open('>');
		});
	};

	const playback = usePoloPlayback(logic);
	const { favorites, toggle, remove: removeFavorite } = usePoloFavorites();
	const { catalog, installedModules, bundledModules, restoreModule, addModule, loadModule, removeModule } = usePoloModuleCatalog(logic.handleAddModule, logic.setActiveModules);
	const moduleRegistry = { ...Object.fromEntries(bundledModules.filter(module => module.available)
		.map(({ id }) => [id, ALL_AVAILABLE_MODULES[id]])), ...poloPanelRegistry };
	const searchModules = catalog.filter(module => module.available);

	// 전역 UI 상태를 AppPage에서 관리
	const [themeMode, setThemeModeState] = useState<'light' | 'dark'>(getSystemTheme);
	const [currentFont, setCurrentFont] = useState(vars.font);

	const dataInputRef = useRef<HTMLInputElement | null>(null);
	const videoInputRef = useRef<HTMLInputElement | null>(null);
	const pluginInputRef = useRef<HTMLInputElement | null>(null);
	const openAnalysis = (selection?: ModelSelection) => {
		setModelSelection(selection);
		if (logic.processedData.getFrameCnt() > 0) openPanel(poloPanelTypes.analysis);
		else videoInputRef.current?.click();
	};

	const fileButtons: PoloAction[] = [
		{ name: t('settings.title'), icon: 'settings', action: () => openPanel(poloPanelTypes.settings) },
		{ name: t('navigation.newAnalysis', '새 분석'), icon: 'analysis', action: () => openAnalysis() },
		{ name: t('navigation.load', '불러오기'), icon: 'load', action: () => dataInputRef.current?.click() },
		...(logic.pipelineResult ? [{
			name: t('pipeline.save', 'Save pipeline result'),
			icon: 'savePipeline' as const,
			action: async () => {
				const result = logic.pipelineResult;
				if (!result) return;
				const blob = new Blob([JSON.stringify(result)], { type: 'application/json' });
				await saveBlobWithPicker(blob, `${result.packageId}.pipeline.json`,
					[{ accept: { 'application/json': ['.pipeline.json'] } }], true, '.pipeline.json');
			},
		}] : []),
		{
			name: t('navigation.save', '저장'), icon: 'save', action: async () => {
				try {
					if (await logic.saveCompatibleData() || logic.processedData.getFrameCnt() === 0) return;
					const blob = await toCVValBlob(logic.processedData, encodePrimaryResult(logic.pipelineResult));
					await saveBlobWithPicker(blob, logic.processedData.getName(),
						[{ description: '통합 분석 데이터', accept: { 'application/cvval': ['.cvval'] } }],
						true, 'cvval');
				} catch (e) { alert("저장 중 오류가 발생했습니다."); }
			}
		}
	];

	const openSettings = (section: SettingsSection) => {
		setSettingsSection(section);
		openPanel(poloPanelTypes.settings);
	};
	const searchCommands = [
		...settingsSections.map(({ id, label }) => ({
			id: `settings-${id}`, name: t(label), action: () => openSettings(id),
		})),
		...(['themeMode', 'font', 'language', 'favorites'] as const).map(id => ({
			id: `settings-${id}`, name: `${t('settings.title')} · ${t(`settings.${id}`)}`,
			action: () => openSettings('appearance'),
		})),
		...fileButtons.filter(({ icon }) => icon !== 'settings').map(({ icon, name, action }) => ({
			id: `action-${icon}`, name, action,
		})),
		...models.modelFavorites.map(model => ({
			id: modelFavoriteId(model.id), name: model.name,
			action: () => openAnalysis({ target: model.target, model: model.id }),
		})),
	].map(command => ({
		...command,
		action: () => {
			finishModuleRequest();
			command.action();
		},
	}));

	const pinnedActions: PoloAction[] = [
		...fileButtons.filter(({ icon }) => icon === 'settings' || favorites.includes(icon)),
		...catalog.filter(({ id }) => favorites.includes(moduleFavoriteId(id))).map(({ id, name, icon, available }) => ({
			id, name, icon, disabled: !available,
			hint: available ? undefined : `${name} · ${t('settings.reloadModule')}`,
			action: () => { addModule(id); },
		})),
		...models.modelFavorites.filter(model => favorites.includes(modelFavoriteId(model.id))).map(model => ({
			id: modelFavoriteId(model.id), name: model.name, icon: 'models' as const, packageIcon: model,
			action: () => openAnalysis({ target: model.target, model: model.id }),
		})),
	];

	return (
		<Wrapper className="polo-app" style={{ fontFamily: currentFont, position: 'relative' }}
			onDragStartCapture={event => {
				if (!(event.target instanceof Element) || !event.target.closest('[draggable="true"], [data-allow-content-drag]')) {
					event.preventDefault();
				}
			}}>
			<InputFile ref={dataInputRef} style={{ display: 'none' }} accept={ALL_EXTENSIONS} onChange={async (e) => {
				const file = e.target.files?.[0]; if (file) { const res = await logic.loadData(file); if (res === "openProcessModal") openPanel(poloPanelTypes.analysis); }
			}} />
			<InputFile ref={videoInputRef} style={{ display: 'none' }} accept="video/*" onChange={async (e) => {
				if (await logic.handleVideoSelect(e.target.files)) openPanel(poloPanelTypes.analysis); e.target.value = "";
			}} />
			<InputFile ref={pluginInputRef} style={{ display: 'none' }} accept=".js" onChange={loadModule} />
			<Navigation fileButtons={fileButtons} hideFileButtons
				headerControl={<PoloHeader modules={searchModules} commands={searchCommands} searchRef={searchRef} actions={pinnedActions}
					onAdd={id => {
						const item = addModule(id);
						if (moduleRequest.current) finishModuleRequest(item);
						else if (item) panelHandle.current?.placeItemInLastPanel?.(item);
					}} onDismissSearch={finishModuleRequest} />}
				toolButtons={searchModules.map(({ id, name }) => ({ name: `${name} ${t('common.add', '추가')}`, action: () => addModule(id) }))}
			/>
			<PanelModuleContainer
				modules={logic.activeModules}
				moduleRegistry={moduleRegistry}
				panelHandle={panelHandle}
				workspaceModules={{
					has: module => Object.hasOwn(poloPanelRegistry, module.type),
					render: module => panels.slot(module.type),
				}}
				data={logic.processedData}
				currentFrame={logic.currentIdx}
				onNextFrame={playback.next}
				onCandidateSelect={(frameIdx, candidateIdx, type) => {
					if (!type) return;
					logic.handleEditorCandidateSelect(type, frameIdx, candidateIdx);
				}}
				onReorderModules={logic.setActiveModules}
				onAddModule={requestModule}
			/>
			<PoloPlayback data={logic.processedData} index={logic.currentIdx} playing={playback.playing} speed={playback.speed}
				onPrevious={playback.previous} onTogglePlay={playback.toggle} onNext={playback.next}
				frameCount={playback.frameCount} onSeek={playback.seek}
				onAddEvent={logic.addTimelineEvent} onSaveMemo={logic.updateTimelineEventMemo}
				onRemoveEvent={logic.removeTimelineEvent} editingEventsDisabled={logic.isProcessing}
			/>
			{logic.pluginErrors.length > 0 && <Div role="alert" style={{ position: 'absolute', top: 12, right: 12, zIndex: 2000, background: 'var(--surface, white)', padding: 12, maxWidth: 420 }}>
				{logic.pluginErrors.map(item => <div key={item.id}>{item.id}: {item.error}</div>)}
			</Div>}
			{Object.entries(logic.pluginStatuses).map(([id, state]) => <Div key={id} role="status" style={{ position: 'absolute', top: 12, left: 12, zIndex: 1900 }}>{id}: {state}</Div>)}

			<PoloAppPanels logic={logic} models={models} modelSelection={modelSelection} portal={panels.portal} openPanel={openPanel}
				themeMode={themeMode} onThemeChange={setThemeModeState} font={currentFont} onFontChange={setCurrentFont}
				favoriteSettings={<PoloFavorites selected={favorites} modules={catalog} models={models.modelFavorites} onToggle={toggle} />}
				section={settingsSection} onSectionChange={setSettingsSection}
				moduleSettings={<PoloModuleSettings modules={[...bundledModules.filter(module => module.available), ...installedModules]}
					catalog={bundledModules} onRestore={restoreModule} onRemove={id => {
					removeModule(id);
					removeFavorite(moduleFavoriteId(id));
				}} onImport={() => pluginInputRef.current?.click()} />}
			/>
		</Wrapper>
	);
};

export default AppPage;

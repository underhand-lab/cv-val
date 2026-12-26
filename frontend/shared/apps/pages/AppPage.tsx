import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './AppPage.css';

import enTranslation from './locales/en/translation.json';
import koTranslation from './locales/ko/translation.json';

import { Div, InputFile, Wrapper } from '@shared/bridges/UIBridge.ts';
import i18n from '@shared/utils/i18n';
import { setCVValLocaleRegistrar } from '@backend/cv-val/core/data/cvval-analysis-tool-manager';

i18n.addResourceBundle('en', 'translation', enTranslation, true, true);
i18n.addResourceBundle('ko', 'translation', koTranslation, true, true);
setCVValLocaleRegistrar((lng, resources) => {
	i18n.addResourceBundle(lng, 'translation', resources as any, true, true);
});

import PanelModuleContainer from '@cv-val-ui/gui/component/panel-module-container/PanelModuleContainer';

import Navigation from '@apps/common/bridges/NavigationBridge';
import { ANALYSIS_FILE_EXTENSIONS } from '@cv-val-ui/compat/analysis-file-converters';
import PoloPlayback from '@apps/workspace/components/PoloPlayback';
import PoloModuleSettings from '@apps/workspace/components/PoloModuleSettings';
import PoloAppPanels, { settingsSections, type SettingsSection } from '@apps/workspace/components/PoloAppPanels';
import type { SearchableSelectHandle } from '@shared/components/SearchableSelect';
import { useWorkspaceCommands } from '@apps/workspace/commands/useWorkspaceCommands';
import PoloHeader, { type PoloAction } from '@apps/workspace/components/PoloHeader';
import PoloFavorites, { moduleFavoriteId, usePoloFavorites } from '@apps/workspace/components/PoloFavorites';
import { poloPanelRegistry, poloPanelTypes, usePoloPanelContent, type PoloPanelType } from '@apps/workspace/components/PoloPanelContent';
import type { GenericPanelLayoutHandle } from '@underhand-lab/panel-layout';
import type { AnalysisModule } from '@modules/types/analysis-module';
import { PluginRunnerContext } from '@modules/types/plugin-runner';
import { DisabledOverlaysContext } from '@modules/types/disabled-overlays';

import { useAppLogic, VIDEO_EXTENSIONS } from '@apps/workspace/hooks/useAppLogic';
import { usePoloModuleCatalog } from '@apps/workspace/hooks/usePoloModuleCatalog';
import { usePoloOverlayCatalog } from '@apps/workspace/hooks/usePoloOverlayCatalog';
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
	const { overlays, disabled: disabledOverlays, setEnabled: setOverlayEnabled } = usePoloOverlayCatalog();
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

	const { execute, error: commandError, clearError: clearCommandError } = useWorkspaceCommands({
		logic, setFont: setCurrentFont, setTheme: setThemeModeState, openAnalysis,
		openSettings: section => {
			if (section) setSettingsSection(section);
			openPanel(poloPanelTypes.settings);
		},
		openLoadedVideo: () => openPanel(poloPanelTypes.analysis),
		modelAvailable: (target, model) => Object.hasOwn(models.analysisModels[target] ?? {}, model),
		dataInput: dataInputRef, moduleInput: pluginInputRef, moduleRequest, finishModuleRequest, panelHandle,
		modules: catalog, availableModules: searchModules,
		restorableModules: bundledModules.filter(module => !module.available), addModule, restoreModule,
		removeModule: id => { removeModule(id); removeFavorite(moduleFavoriteId(id)); },
	});
	const addToPanel = (id: string) => { void execute(['Module.Add', id, 'last']); };
	const fileButtons: PoloAction[] = [
		{ name: t('settings.title'), icon: 'settings', action: () => execute(['Setting.Open']) },
		{ name: t('navigation.newAnalysis'), icon: 'analysis', action: () => execute(['Analysis.Open']) },
		{ name: t('navigation.load'), icon: 'load', action: () => execute(['Load']) },
		{ name: t('navigation.save'), icon: 'save', action: () => execute(['Save']) },
	];
	if (logic.pipelineResult) fileButtons.splice(3, 0, {
		name: t('pipeline.save'), icon: 'savePipeline', action: () => execute(['Save.Pipeline']),
	});
	const searchCommands = [
		{ id: 'command-help', name: t('commands.helpPreview'), action: () => openPanel(poloPanelTypes.commandHelp) },
		...settingsSections.map(({ id, label }) => ({
			id, name: t(label), action: () => execute(['Setting.Open', id]),
		})),
		...models.modelFavorites.map(model => ({
			id: modelFavoriteId(model.id), name: model.name,
			action: () => execute(['Analysis.Open', model.target, model.id]),
		})),
	];

	const pinnedActions: PoloAction[] = [
		...fileButtons.filter(({ icon }) => favorites.includes(icon)),
		...catalog.filter(({ id }) => favorites.includes(moduleFavoriteId(id))).map(({ id, name, icon, available }) => ({
			id, name, icon, disabled: !available,
			hint: available ? undefined : `${name} · ${t('settings.reloadModule')}`,
			action: () => execute(['Module.Add', id]),
		})),
		...models.modelFavorites.filter(model => favorites.includes(modelFavoriteId(model.id))).map(model => ({
			id: modelFavoriteId(model.id), name: model.name, icon: 'models' as const, packageIcon: model,
			action: () => execute(['Analysis.Open', model.target, model.id]),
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
				const file = e.currentTarget.files?.[0];
				e.currentTarget.value = '';
				if (file) await execute(['Load', undefined, file]);
			}} />
			<InputFile ref={videoInputRef} style={{ display: 'none' }} accept="video/*" onChange={async (e) => {
				if (await logic.handleVideoSelect(e.target.files)) openPanel(poloPanelTypes.analysis); e.target.value = "";
			}} />
			<InputFile ref={pluginInputRef} style={{ display: 'none' }} accept=".js" onChange={loadModule} />
			<Navigation fileButtons={fileButtons} hideFileButtons
				headerControl={<PoloHeader modules={searchModules} commands={searchCommands} searchRef={searchRef} actions={pinnedActions}
					onAdd={addToPanel} onExecute={execute} onDismissSearch={finishModuleRequest} />}
				toolButtons={searchModules.map(({ id, name }) => ({ name: `${name} ${t('common.add', '추가')}`, action: () => execute(['Module.Add', id]) }))}
			/>
			<PluginRunnerContext.Provider value={logic.pluginRunner}>
			<DisabledOverlaysContext.Provider value={disabledOverlays}>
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
			</DisabledOverlaysContext.Provider>
			</PluginRunnerContext.Provider>
			<PoloPlayback data={logic.processedData} index={logic.currentIdx} playing={playback.playing} speed={playback.speed}
				onPrevious={playback.previous} onTogglePlay={playback.toggle} onNext={playback.next}
				frameCount={playback.frameCount} onSeek={playback.seek}
				onAddEvent={(frame, memo) => execute(['Wedge.Add', frame + 1, memo])}
				onSaveMemo={(frame, memo) => execute(['Wedge.Memo', frame + 1, memo])}
				onRemoveEvent={frame => execute(['Wedge.Remove', frame + 1])} editingEventsDisabled={logic.isProcessing}
			/>
			{commandError && <div className="polo-command-error">
				<span role="alert">{commandError}</span>
				<button type="button" onClick={clearCommandError}>{t('common.close', 'Close')}</button>
			</div>}
			{logic.pluginErrors.length > 0 && <Div role="alert" style={{ position: 'absolute', top: 12, right: 12, zIndex: 2000, background: 'var(--surface, white)', padding: 12, maxWidth: 420 }}>
				{logic.pluginErrors.map(item => <div key={item.id}>{item.id}: {item.error}</div>)}
			</Div>}
			{Object.entries(logic.pluginStatuses).map(([id, state]) => <Div key={id} role="status" style={{ position: 'absolute', top: 12, left: 12, zIndex: 1900 }}>{id}: {state}</Div>)}

			<PoloAppPanels logic={logic} models={models} modelSelection={modelSelection} portal={panels.portal}
				themeMode={themeMode} font={currentFont}
				onThemeChange={mode => execute(['Setting.Theme', mode])}
				onFontChange={font => execute(['Setting.Font', font])}
				onLanguageChange={language => execute(['Setting.Language', language])}
				favoriteSettings={<PoloFavorites selected={favorites} modules={catalog} models={models.modelFavorites} onToggle={toggle} />}
				commandSearchRef={searchRef}
				section={settingsSection} onSectionChange={section => execute(['Setting.Open', section])}
				moduleSettings={<PoloModuleSettings modules={[...bundledModules.filter(module => module.available), ...installedModules]}
					catalog={bundledModules} onRestore={id => execute(['Module.Restore', id])}
					onRemove={id => execute(['Module.Remove', id])} onImport={() => execute(['Module.Import'])} />}
				overlaySettings={<PoloModuleSettings title={t('overlays.management')} emptyMessage={t('overlays.empty')}
					modules={overlays.filter(overlay => overlay.available)} catalog={overlays}
					onRestore={id => setOverlayEnabled(id, true)} onRemove={id => setOverlayEnabled(id, false)} />}
			/>
		</Wrapper>
	);
};

export default AppPage;

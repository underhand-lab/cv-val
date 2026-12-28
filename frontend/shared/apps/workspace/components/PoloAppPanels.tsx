import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@shared/utils/error-message';
import { CANCELLED } from '../../../../../backend/javascript/models/shared/transfer';
import type { DesktopPlugins, PluginResultsUpdate } from '../../../../../backend/javascript/models/shared/contract';
import { VideoProcessorPanel } from '@cv-val-ui/gui/component/VideoProcessorModal';
import ModelStoragePanel from '@apps/models/ModelStoragePanel';
import type { ModelSelection, usePoloModels } from '../hooks/usePoloModels';
import type { AppLogic } from '../hooks/useAppLogic';
import AppSettingsPanel from './AppSettingsPanel';
import WasmPluginsPanel from './WasmPluginsPanel';
import PoloCommandHelp from './PoloCommandHelp';
import { poloPanelTypes } from './PoloPanelContent';
import PoloIcon from './PoloIcon';
import type { SearchableSelectHandle } from '@shared/components/SearchableSelect';

export const settingsSections = [
    { id: 'appearance', label: 'settings.title' },
    { id: 'package', label: 'models.packageManagement' },
    { id: 'plugins', label: 'plugins.title' },
    { id: 'module', label: 'settings.installedModules' },
    { id: 'overlays', label: 'overlays.title' },
] as const;

export type SettingsSection = (typeof settingsSections)[number]['id'];

interface Props {
    logic: AppLogic;
    portal(type: string, content: ReactNode): ReactNode;
    themeMode: 'light' | 'dark';
    onThemeChange(mode: 'light' | 'dark'): void;
    font: string;
    favoriteSettings: ReactNode;
    models: ReturnType<typeof usePoloModels>;
    modelSelection?: ModelSelection;
    moduleSettings: ReactNode;
    overlaySettings: ReactNode;
    commandSearchRef: RefObject<SearchableSelectHandle | null>;
    section: SettingsSection;
    onSectionChange(section: SettingsSection): void;
    onFontChange(font: string): void;
    onLanguageChange(language: string): void;
}

export default function PoloAppPanels({ logic, portal, themeMode, onThemeChange, font, onFontChange, onLanguageChange, favoriteSettings, models, modelSelection, moduleSettings, overlaySettings, commandSearchRef, section, onSectionChange }: Props) {
    const { t } = useTranslation();
    const [modelError, setModelError] = useState<string | null>(null);
    const { installed, storage, refresh, analysisModels } = models;
    const wasmPlugins = (window as Window & { api?: { plugins?: DesktopPlugins } }).api?.plugins;
    const settingsOpen = logic.activeModules.some(module => module.type === poloPanelTypes.settings);
    const commandHelpOpen = logic.activeModules.some(module => module.type === poloPanelTypes.commandHelp);
    const modelsOpen = settingsOpen && section === 'package';
    const pluginsOpen = settingsOpen && section === 'plugins';
    const [settingsVisited, setSettingsVisited] = useState(settingsOpen);
    const sessionRef = useRef(logic.activeVideoSessionId);

    useEffect(() => { sessionRef.current = logic.activeVideoSessionId; }, [logic.activeVideoSessionId]);
    useEffect(() => { if (settingsOpen) setSettingsVisited(true); }, [settingsOpen]);
    useEffect(() => {
        if (modelsOpen) void refresh().catch(console.error);
    }, [modelsOpen, refresh]);

    const runAnalysis = async (target: string, model: string) => {
        setModelError(null);
        const option = analysisModels[target]?.[model];
        const existing = new Set<string>(logic.processedData.getResultLabels());
        for (const [label] of logic.processedData.getDataStore().getEntries()) existing.add(label);
        for (const label of Object.keys(logic.pipelineResult?.targets ?? {})) existing.add(label);
        const overlaps = (option?.resultLabels ?? []).filter(label => existing.has(label));
        if (overlaps.length) {
            const previous = overlaps.map(label => {
                const source = logic.processedData.getAnalysisSource(label);
                const pipeline = logic.pipelineResult?.targets[label] ? logic.pipelineResult : undefined;
                const info = source ?? pipeline;
                return `${label}: ${info ? `${info.packageId}@${info.packageVersion}` : t('analysis.unknownSource', '알 수 없는 모델')}`;
            }).join('\n');
            if (!window.confirm(t('analysis.confirmOverwrite', {
                labels: overlaps.join(', '), previous, next: `${model} (${option?.label ?? model})`,
                defaultValue: '이미 같은 결과 라벨이 있습니다: {{labels}}\n기존 분석: {{previous}}\n새 분석: {{next}}\n다시 분석하시겠습니까?',
            }))) return;
        }
        try {
            await logic.handleProcessVideo(target, model);
            void refresh().catch(console.error);
        } catch (error) {
            if (sessionRef.current !== logic.activeVideoSessionId) return;
            const message = errorMessage(error, `Analysis failed for model ${model}`);
            if (message.endsWith(CANCELLED)) setModelError(t('models.cancelled'));
            else if (message !== 'Processing cancelled') setModelError(message);
        }
    };

    return <>
        {portal(poloPanelTypes.analysis, <VideoProcessorPanel
            canProcess={!!logic.activeVideoSessionId}
            analysisMap={analysisModels}
            modelSelection={modelSelection}
            emptyModelsMessage={t('models.noPipelineModels')}
            onManageModels={() => onSectionChange('package')}
            onCancel={logic.cancelProcessing}
            onProcess={runAnalysis}
            isProcessing={logic.isProcessing}
            progress={logic.progress}
            provider={logic.provider}
            videoDetails={logic.videoDetails}
            statusKey={`label-${logic.status}`}
            errorMessage={modelError ?? logic.errorMessage}
        />)}
        {settingsVisited && portal(poloPanelTypes.settings, <>
            <nav className="polo-settings-sections" aria-label={t('settings.sections')}>
                {settingsSections.map(({ id, label }) => (
                    <button key={id} type="button" aria-label={t(label)} title={t(label)}
                        aria-pressed={section === id} aria-controls={`polo-settings-${id}`}
                        onClick={() => onSectionChange(id)}>
                        <PoloIcon name={id === 'package' ? 'models' : id} />
                    </button>
                ))}
            </nav>
            <section id="polo-settings-appearance" aria-label={t('settings.title')} hidden={section !== 'appearance'}>
                <AppSettingsPanel
                    themeMode={themeMode}
                    toggleTheme={() => onThemeChange(themeMode === 'light' ? 'dark' : 'light')}
                    font={font}
                    setFont={onFontChange}
                    setLanguage={onLanguageChange}
                />
                {favoriteSettings}
            </section>
            <section id="polo-settings-package" aria-label={t('models.packageManagement')} hidden={section !== 'package'}>
                <ModelStoragePanel isOpen={modelsOpen} storage={storage} installed={installed} refresh={refresh} bundles={models.bundles} />
            </section>
            <section id="polo-settings-plugins" aria-label={t('plugins.title')} hidden={section !== 'plugins'}>
                <WasmPluginsPanel
                    isOpen={pluginsOpen}
                    api={wasmPlugins}
                    sessionId={logic.activeVideoSessionId}
                    onResults={(update: PluginResultsUpdate) => {
                        if (update.sessionId !== sessionRef.current) return;
                        logic.applyPluginResults(update.analysisTools);
                        logic.setPluginErrors(update.pluginErrors ?? []);
                    }}
                    onRemove={logic.removePluginResult}
                />
            </section>
            <section id="polo-settings-module" aria-label={t('settings.installedModules')} hidden={section !== 'module'}>
                {section === 'module' && moduleSettings}
            </section>
            <section id="polo-settings-overlays" aria-label={t('overlays.title')} hidden={section !== 'overlays'}>
                {section === 'overlays' && overlaySettings}
            </section>
        </>)}
        {commandHelpOpen && portal(poloPanelTypes.commandHelp, <PoloCommandHelp
            commandSearchRef={commandSearchRef}
            isSettingsOpen={false}
            data={null}
            currentFrame={logic.currentIdx}
            settings={null}
        />)}
    </>;
}

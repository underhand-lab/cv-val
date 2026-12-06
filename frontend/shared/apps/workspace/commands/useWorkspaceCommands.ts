import { useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { AnalysisModule } from '@modules/types/analysis-module';
import type { GenericPanelLayoutHandle } from '@packages/panel-layout/index';
import { setGlobalFont, setThemeMode } from '@shared/bridges/UIBridge';
import { saveBlobWithResult } from '@shared/utils/save-blob';
import { desktopWorkspaceFiles } from '@shared/workspace-files';
import { toCVValBlob } from '@cv-val-ui/compat/cvval-file-handler';
import { settingsSections, type SettingsSection } from '../components/PoloAppPanels';
import type { AppLogic } from '../hooks/useAppLogic';
import type { ModelSelection } from '../hooks/usePoloModels';
import type { PoloModuleOption } from '../hooks/usePoloModuleCatalog';
import { encodePrimaryResult } from '../results/saved-pipeline';
import { CommandError, parseCommand, resolveModule, type CommandRequest } from './command';

interface Options {
    logic: AppLogic;
    setFont(font: string): void;
    setTheme(mode: 'light' | 'dark'): void;
    openSettings(section?: SettingsSection): void;
    openAnalysis(selection?: ModelSelection): void;
    openLoadedVideo(): void;
    modelAvailable(target: string, model: string): boolean;
    dataInput: RefObject<HTMLInputElement | null>;
    moduleInput: RefObject<HTMLInputElement | null>;
    moduleRequest: RefObject<((item: AnalysisModule | undefined) => void) | undefined>;
    finishModuleRequest(item?: AnalysisModule): void;
    panelHandle: RefObject<GenericPanelLayoutHandle<AnalysisModule> | null>;
    modules: readonly PoloModuleOption[];
    availableModules: readonly PoloModuleOption[];
    restorableModules: readonly PoloModuleOption[];
    addModule(id: string): AnalysisModule | undefined;
    restoreModule(id: string): void;
    removeModule(id: string): void;
}

type Outcome = 'success' | 'cancelled' | 'pending';

export function useWorkspaceCommands(options: Options) {
    const { t, i18n } = useTranslation();
    const [error, setError] = useState('');
    const { logic } = options;
    const loadRequest = useRef(0);

    const handle = async (request: CommandRequest): Promise<Outcome> => {
        switch (request[0]) {
            case 'Setting.Open': {
                const value = request[1]?.toLowerCase();
                const sectionId = value === 'models' ? 'package' : value;
                const section = settingsSections.find(entry => entry.id === sectionId)?.id;
                if (value && !section) throw new CommandError('setting', value);
                options.openSettings(section);
                break;
            }
            case 'Setting.Font': {
                const font = request[1].trim();
                if (!font || !CSS.supports('font-family', font)) throw new CommandError('font', font);
                setGlobalFont(font);
                options.setFont(font);
                break;
            }
            case 'Setting.Theme': {
                const mode = request[1].toLowerCase();
                if (mode !== 'light' && mode !== 'dark') throw new CommandError('theme');
                setThemeMode(mode);
                options.setTheme(mode);
                break;
            }
            case 'Setting.Language': {
                const language = request[1].toLowerCase();
                if (language !== 'ko' && language !== 'en') throw new CommandError('language');
                await i18n.changeLanguage(language);
                break;
            }
            case 'Analysis.Open': {
                const [, target, model] = request;
                if (target && model) {
                    if (!options.modelAvailable(target, model)) throw new CommandError('model', model);
                    options.openAnalysis({ target, model });
                } else options.openAnalysis();
                break;
            }
            case 'Save':
                if (await logic.saveCompatibleData()) break;
                if (!logic.processedData.getFrameCnt()) throw new CommandError('noData');
                return await saveBlobWithResult(await toCVValBlob(logic.processedData, encodePrimaryResult(logic.pipelineResult)),
                    logic.processedData.getName(), [{ accept: { 'application/cvval': ['.cvval'] } }], true, '.cvval')
                    ? 'success' : 'cancelled';
            case 'Save.Pipeline': {
                const result = logic.pipelineResult;
                if (!result) throw new CommandError('noData');
                const blob = new Blob([JSON.stringify(result)], { type: 'application/json' });
                return await saveBlobWithResult(blob, `${result.packageId}.pipeline.json`,
                    [{ accept: { 'application/json': ['.pipeline.json'] } }], true, '.pipeline.json')
                    ? 'success' : 'cancelled';
            }
            case 'Load': {
                const [, path, selected] = request;
                if (!path && !selected) {
                    options.dataInput.current?.click();
                    return 'pending';
                }
                const requestId = ++loadRequest.current;
                const desktop = desktopWorkspaceFiles();
                if (path && !desktop) throw new CommandError('pathUnsupported');
                const resolved = path && desktop ? await desktop.resolveFile(path, logic.getSourcePath()).catch(error => {
                    if (requestId === loadRequest.current) throw error;
                }) : undefined;
                if (requestId !== loadRequest.current) return 'cancelled';
                const file = selected ?? (resolved && new File(resolved.content ? [resolved.content] : [], resolved.name));
                if (!file) return 'cancelled';
                const result = await logic.loadData(file, resolved?.path, true);
                if (requestId !== loadRequest.current || result === 'cancelled') return 'cancelled';
                if (result === 'openProcessModal') options.openLoadedVideo();
                break;
            }
            case 'Wedge.Add': {
                const frame = request[1] ?? logic.currentIdx + 1;
                const memo = request[2]?.trim() || t('playback.manualEvent', { frame });
                if (!logic.addTimelineEvent(frame - 1, memo)) throw new CommandError('wedgeAdd', String(frame));
                break;
            }
            case 'Wedge.Memo':
                if (!logic.updateTimelineEventMemo(request[1] - 1, request[2])) throw new CommandError('wedgeEdit', String(request[1]));
                break;
            case 'Wedge.Remove':
                if (!logic.removeTimelineEvent(request[1] - 1)) throw new CommandError('wedgeEdit', String(request[1]));
                break;
            case 'Module.Add': {
                const id = resolveModule(request[1], options.availableModules);
                const item = options.addModule(id);
                if (!item) throw new CommandError('moduleMissing', id);
                if (options.moduleRequest.current) options.finishModuleRequest(item);
                else if (request[2] === 'last') options.panelHandle.current?.placeItemInLastPanel?.(item);
                break;
            }
            case 'Module.Import':
                options.moduleInput.current?.click();
                return 'pending';
            case 'Module.Restore':
                options.restoreModule(resolveModule(request[1], options.restorableModules));
                break;
            case 'Module.Remove':
                options.removeModule(resolveModule(request[1], options.modules));
                break;
        }
        return 'success';
    };

    const execute = async (input: CommandRequest | string) => {
        setError('');
        try {
            const request = typeof input === 'string' ? parseCommand(input) : input;
            if (request[0] !== 'Module.Add') options.finishModuleRequest();
            return await handle(request);
        } catch (failure) {
            options.finishModuleRequest();
            const detail = failure instanceof Error ? failure.message : String(failure);
            setError(failure instanceof CommandError
                ? t(`commands.errors.${failure.code}`, { detail: failure.detail ?? '' })
                : t('commands.errors.failed', { detail }));
            return 'failed';
        }
    };

    return { execute, error, clearError: () => setError('') };
}

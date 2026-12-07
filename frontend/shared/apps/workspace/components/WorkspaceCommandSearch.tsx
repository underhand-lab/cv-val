import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import SearchableSelect, { type SearchableSelectHandle } from '@shared/components/SearchableSelect';
import { looksLikeCommand } from '../commands/command';

export interface CommandShortcut {
    id: string;
    name: string;
    action(): void;
}

interface Props {
    modules: readonly { id: string; name: string }[];
    shortcuts?: readonly CommandShortcut[];
    onAdd(id: string): void;
    onExecute(command: string): void;
    onDismiss?(): void;
    searchRef?: RefObject<SearchableSelectHandle | null>;
}

export default function WorkspaceCommandSearch({ modules, shortcuts = [], onAdd, onExecute, onDismiss, searchRef }: Props) {
    const { t } = useTranslation();
    const localRef = useRef<SearchableSelectHandle>(null);
    const ref = searchRef ?? localRef;
    const moduleEntries = modules.map(({ id, name }) => ({ id, label: name, value: `module:${id}`, run: () => onAdd(id) }));
    const actions = shortcuts.map(({ id, name, action }) => ({ id, label: name, value: `action:${id}`, run: action }));
    const entries = moduleEntries;
    const quickEntries = [...moduleEntries, ...actions];
    const allEntries = [...entries, ...quickEntries];
    const runPrefix = 'run:';

    return <SearchableSelect className="polo-module-search" role="search" searchRef={ref} onDismiss={onDismiss}
        placeholder={t('commands.placeholder')}
        ariaLabel={query => t(query.trimStart().startsWith('>') ? 'navigation.searchModule' : 'commands.placeholder')}
        getSections={query => {
            const input = query.trimStart();
            const quick = input.startsWith('>');
            if (!input) return [{ options: actions.filter(({ id }) => id === 'command-help') }];
            const term = (quick ? input.slice(1).trim().replace(/^"/, '').replace(/"$/, '') : input.trim()).toLowerCase();
            const matches = (quick ? quickEntries : entries).filter(({ id, label }) =>
                label.toLowerCase().includes(term) || id.toLowerCase().includes(term));
            const exactModule = quick ? matches.find(option => option.id.toLowerCase() === term) : undefined;
            const options = exactModule ? [exactModule, ...matches.filter(option => option !== exactModule)] : matches;
            const direct = quick ? !!term && (options.length === 0 || input.includes('"'))
                : looksLikeCommand(input);
            return [{ options: direct ? [
                { label: t('commands.run', { command: input.trim() }), value: runPrefix + input },
                ...options,
            ] : options }];
        }}
        onChange={value => {
            if (value.startsWith(runPrefix)) onExecute(value.slice(runPrefix.length));
            else allEntries.find(entry => entry.value === value)?.run();
        }} />;
}

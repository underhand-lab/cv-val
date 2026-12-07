import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import SearchableSelect, { type SearchableSelectHandle } from '@shared/components/SearchableSelect';
import { definitions } from '../commands/command';
import type { AnalysisViewProps } from '@modules/types/analysis-module';

const helpMetadata: Record<string, { detail: string; example: string }> = {
    'Setting.Open': { detail: 'settingOpen', example: 'Setting.Open appearance' },
    'Setting.Font': { detail: 'settingFont', example: 'Setting.Font = "Noto Sans"' },
    'Setting.Theme': { detail: 'settingTheme', example: 'Setting.Theme dark' },
    'Setting.Language': { detail: 'settingLanguage', example: 'Setting.Language ko' },
    'Analysis.Open': { detail: 'analysisOpen', example: 'Analysis.Open pose mediapipe-pose-lite' },
    Save: { detail: 'save', example: 'Save' },
    'Save.Pipeline': { detail: 'savePipeline', example: 'Save.Pipeline' },
    Load: { detail: 'load', example: 'Load' },
    'Wedge.Add': { detail: 'wedgeAdd', example: 'Wedge.Add 120 "투구 시작"' },
    'Wedge.Memo': { detail: 'wedgeMemo', example: 'Wedge.Memo 120 "투구 시작"' },
    'Wedge.Remove': { detail: 'wedgeRemove', example: 'Wedge.Remove 120' },
    'Module.Add': { detail: 'moduleAdd', example: 'Module.Add 타임라인' },
    'Module.Import': { detail: 'moduleImport', example: 'Module.Import' },
    'Module.Restore': { detail: 'moduleRestore', example: 'Module.Restore timeline' },
    'Module.Remove': { detail: 'moduleRemove', example: 'Module.Remove timeline' },
};

interface Props extends AnalysisViewProps<null> {
    commandSearchRef?: RefObject<SearchableSelectHandle | null>;
}

export default function PoloCommandHelp({ commandSearchRef }: Props) {
    const { t } = useTranslation();
    const helpSearchRef = useRef<SearchableSelectHandle>(null);
    const [query, setQuery] = useState('');
    const [selectedId, setSelectedId] = useState<string>();
    const [draft, setDraft] = useState('');
    const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | ''>('');
    const entries = useMemo(() => Object.entries(definitions).map(([id, [args, label]]) => {
        const metadata = helpMetadata[id];
        const detail = t(`commands.helpDetails.${metadata.detail}`);
        return { id, usage: [id, args].filter(Boolean).join(' '), label: t(label, id), detail, example: metadata.example };
    }), [t]);
    const byId = new Map(entries.map(entry => [entry.id, entry]));
    const commandOptions = entries.map(({ id }) => ({ value: id, label: id }));
    const selected = selectedId ? byId.get(selectedId) : undefined;
    const term = query.trim().toLocaleLowerCase();

    useEffect(() => {
        setDraft(selected?.example ?? '');
        setCopyStatus('');
    }, [selected?.example]);

    const copyDraft = async () => {
        try {
            if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
            await navigator.clipboard.writeText(draft);
            setCopyStatus('copied');
        } catch {
            setCopyStatus('failed');
        }
    };

    const handleQueryChange = (value: string) => {
        setQuery(value);
        if (!value.trim()) setSelectedId(undefined);
    };

    return <section className="polo-command-help">
        <SearchableSelect
            role="search"
            searchRef={helpSearchRef}
            ariaLabel={t('commands.helpSearch')}
            placeholder={t('commands.helpSearchPlaceholder')}
            sections={[{ options: commandOptions }]}
            onQueryChange={handleQueryChange}
            onDismiss={() => handleQueryChange('')}
            getSections={input => {
                const term = input.trim().toLocaleLowerCase();
                return [{ options: commandOptions.filter(({ value }) => {
                    const entry = byId.get(value);
                    return !!entry && [entry.id, entry.usage, entry.label, entry.detail, entry.example]
                        .some(text => text.toLocaleLowerCase().includes(term));
                }) }];
            }}
            value={selectedId ?? ''}
            onChange={value => {
                setSelectedId(value);
                setQuery('');
            }}
        />
        {!term && selected ? <section className="polo-command-help-detail">
            <p>{selected.id}</p>
            <p>{selected.label}</p>
            <p>{selected.detail}</p>
            <p>{t('commands.helpSyntax')}: {selected.usage}</p>
            <label>{t('commands.helpExample')}
                <input value={draft} onChange={event => {
                    setDraft(event.currentTarget.value);
                    setCopyStatus('');
                }} />
            </label>
            <p>
                <button type="button" onClick={() => void copyDraft()}>{t('commands.helpCopy')}</button>{' '}
                <button type="button" onClick={() => commandSearchRef?.current?.open(draft)}>{t('commands.helpEditInSearch')}</button>{' '}
                {copyStatus && <span role="status">{t(`commands.helpCopyStatus.${copyStatus}`)}</span>}
            </p>
        </section> : !term && <section className="polo-command-help-guide">
            <p>{t('commands.helpGuideTitle')}</p>
            <p>{t('commands.helpHowTo')}</p>
            <p>Setting.Open appearance</p>
            <p>Analysis.Open pose mediapipe-pose-lite</p>
            <p>Save</p>
        </section>}
    </section>;
}

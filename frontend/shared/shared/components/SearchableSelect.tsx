import { useEffect, useId, useImperativeHandle, useLayoutEffect, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useSearchableSelect, type Option, type SearchableSelectHandle, type SelectSection } from './useSearchableSelect';
import { useSearchResultsPosition } from './useSearchResultsPosition';
import './SearchableSelect.css';

export type { SearchableSelectHandle } from './useSearchableSelect';

interface Props {
    id?: string;
    value?: string;
    sections?: readonly SelectSection[];
    onChange(value: string): void;
    placeholder?: string;
    ariaLabel?: string | ((query: string) => string);
    role?: 'search';
    renderOption?(option: Option, isSelected: boolean, isHighlighted: boolean): ReactNode;
    className?: string;
    style?: CSSProperties;
    inputStyle?: CSSProperties;
    searchResultsLabel?: string;
    searchOptions?: readonly Option[];
    getSections?(query: string): readonly SelectSection[];
    searchRef?: RefObject<SearchableSelectHandle | null>;
    onDismiss?(): void;
    onQueryChange?(query: string): void;
    allowCustomValue?: boolean;
}

export default function SearchableSelect({
    id: inputId, value = '', sections = [], onChange, placeholder = 'Search…', ariaLabel, role,
    renderOption, className, style, inputStyle, searchResultsLabel, searchOptions,
    getSections, searchRef, onDismiss, onQueryChange, allowCustomValue = false,
}: Props) {
    const { t } = useTranslation();
    const id = useId();
    const search = useSearchableSelect(onDismiss);
    const { formRef, inputRef, resultsRef, query, activeIndex, open, close, dismiss, contains, setSession, openSearch } = search;
    const position = useSearchResultsPosition(inputRef, open);
    const nativePopover = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
    const options = sections.flatMap(section => section.options);
    const activeLabel = options.find(option => option.value === value)?.label ?? value;
    const term = query?.trim() ?? '';
    const matches = (searchOptions ?? options).filter(option => option.label.toLocaleLowerCase().includes(term.toLocaleLowerCase()));
    let groups = getSections?.(query ?? '') ?? (term ? [{ label: searchResultsLabel, options: matches }] : sections);
    if (allowCustomValue && term && !groups.some(group => group.options.length)) {
        groups = [{ options: [{ label: t('shared.useSearchValue', { value: term, defaultValue: 'Use “{{value}}”' }), value: term }] }];
    }
    const results = groups.flatMap(group => group.options);
    const selectedIndex = Math.min(activeIndex, results.length - 1);
    const label = typeof ariaLabel === 'function' ? ariaLabel(query ?? '') : ariaLabel ?? placeholder;

    useImperativeHandle(searchRef, () => ({
        open(initialQuery) {
            setSession({ query: initialQuery ?? null, activeIndex: 0 });
            inputRef.current?.focus({ preventScroll: true });
        },
    }), [inputRef, setSession]);

    useLayoutEffect(() => {
        const popup = resultsRef.current;
        if (open && nativePopover && popup && !popup.matches(':popover-open')) popup.showPopover();
    }, [nativePopover, open, position, resultsRef]);

    useEffect(() => {
        if (open && selectedIndex >= 0) {
            inputRef.current?.ownerDocument.getElementById(`${id}-${selectedIndex}`)?.scrollIntoView({ block: 'nearest' });
        }
    }, [id, inputRef, open, position, selectedIndex]);

    const select = (option: Option) => {
        close();
        onQueryChange?.('');
        onChange(option.value);
    };

    let index = 0;
    return (
        <form ref={formRef} className={['searchable-select', className].filter(Boolean).join(' ')}
            style={style} role={role} aria-label={role ? label : undefined} data-input-trigger
            onSubmit={event => event.preventDefault()}
            onBlur={event => { if (open && !contains(event.relatedTarget)) dismiss(); }}
            onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    if (!open) openSearch();
                    else if (results.length) {
                        const delta = event.key === 'ArrowDown' ? 1 : -1;
                        setSession({ query, activeIndex: (selectedIndex + delta + results.length) % results.length });
                    }
                } else if (event.key === 'Enter' && open && selectedIndex >= 0) {
                    event.preventDefault();
                    select(results[selectedIndex]);
                } else if (event.key === 'Escape' && open) {
                    event.preventDefault();
                    event.stopPropagation();
                    dismiss();
                }
            }}>
            <input ref={inputRef} id={inputId} type="search" style={inputStyle} role="combobox" autoComplete="off"
                placeholder={placeholder} aria-label={label} aria-autocomplete="list"
                aria-expanded={open} aria-controls={open ? id : undefined}
                aria-activedescendant={open && selectedIndex >= 0 ? `${id}-${selectedIndex}` : undefined}
                value={query ?? activeLabel} onFocus={openSearch} onClick={openSearch}
                onChange={event => {
                    const input = event.currentTarget;
                    if (input.ownerDocument.activeElement === input) {
                        setSession({ query: input.value, activeIndex: 0 });
                        onQueryChange?.(input.value);
                    }
                }} />
            {open && position && createPortal(
                <div ref={resultsRef} id={id} className="searchable-select-results"
                    popover={nativePopover ? 'manual' : undefined} data-workspace-popup role="listbox" aria-label={label}
                    style={{ left: position.left, top: position.top, bottom: position.bottom, width: position.width,
                        maxHeight: position.maxHeight, fontFamily: position.fontFamily }}>
                    {groups.map((group, groupIndex) => group.options.length > 0 && (
                        <div key={groupIndex} role={group.label ? 'group' : undefined} aria-label={group.label}>
                            {group.label && <div className="searchable-select-group-label" aria-hidden="true">{group.label}</div>}
                            {group.options.map(option => {
                                const optionIndex = index++;
                                const highlighted = optionIndex === selectedIndex;
                                return <div key={optionIndex} id={`${id}-${optionIndex}`} role="option"
                                    aria-selected={highlighted} onMouseDown={event => event.preventDefault()}
                                    onClick={() => select(option)}>
                                    {renderOption ? renderOption(option, option.value === value, highlighted) : option.label}
                                </div>;
                            })}
                        </div>
                    ))}
                    {!results.length && <div role="status">{t('common.noResults', 'No results')}</div>}
                </div>, position.root)}
        </form>
    );
}

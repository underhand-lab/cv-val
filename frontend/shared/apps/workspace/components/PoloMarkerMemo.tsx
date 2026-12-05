import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
    trigger: HTMLButtonElement | null;
    savedMemo: string;
    position: number;
    disabled: boolean;
    editing: boolean;
    hidden: boolean;
    onClose(): void;
    onDismiss(): void;
    onSave(memo: string): void;
    onRemove(): void;
}

export default function PoloMarkerMemo({ trigger, savedMemo, position, disabled, editing, hidden, onClose, onDismiss, onSave, onRemove }: Props) {
    const { t } = useTranslation();
    const [memo, setMemo] = useState(savedMemo);
    const panel = useRef<HTMLFormElement>(null);
    useEffect(() => {
        if (!editing) setMemo(savedMemo);
    }, [editing, savedMemo]);
    useEffect(() => {
        if (editing && !panel.current?.contains(document.activeElement)) panel.current?.focus();
    }, [editing]);
    useEffect(() => {
        if (!editing || hidden) return;
        const dismissOutside = (event: PointerEvent) => {
            if (!(event.target instanceof Node) || panel.current?.contains(event.target) || trigger?.contains(event.target)) return;
            onDismiss();
        };
        document.addEventListener('pointerdown', dismissOutside);
        return () => document.removeEventListener('pointerdown', dismissOutside);
    }, [editing, hidden, onDismiss, trigger]);
    const editedMemo = memo.trim();
    const hasChanges = memo !== savedMemo;

    return (
        <form ref={panel} tabIndex={-1} hidden={hidden} className={`polo-marker-note ${editing ? 'polo-marker-memo' : 'polo-marker-preview'}`}
            aria-label={editing ? t('playback.memo') : undefined} aria-hidden={!editing || undefined}
            style={{ '--marker-position': `${position}%` } as CSSProperties}
            onKeyDown={event => {
                if (!editing || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                onClose();
            }}
            onSubmit={event => {
                event.preventDefault();
                if (!editing || disabled || !hasChanges || !editedMemo) return;
                onSave(editedMemo);
                setMemo(editedMemo);
            }}>
            <textarea className="polo-marker-note-text" aria-label={t('playback.memo')} value={editing ? memo : savedMemo}
                onChange={event => setMemo(event.currentTarget.value)} rows={1}
                readOnly={!editing} tabIndex={editing ? undefined : -1} disabled={editing && disabled} />
            {editing && <button className="polo-marker-memo-action" type={hasChanges ? 'submit' : 'button'}
                disabled={disabled || (hasChanges && !editedMemo)}
                onClick={event => { if (!hasChanges && event.detail <= 1) onRemove(); }}>
                {t(hasChanges ? 'playback.saveMemo' : 'playback.deleteMarker')}
            </button>}
        </form>
    );
}

import React, { forwardRef, InputHTMLAttributes } from 'react';
import vars, { uiTokens } from '../../../variables';

interface InputCheckboxProps extends InputHTMLAttributes<HTMLInputElement> {
    label?: string;
}

const InputCheckbox = forwardRef<HTMLInputElement, InputCheckboxProps>(({ label, style, className = '', ...props }, ref) => {
    const inputElement = (
        <input
            ref={ref}
            type="checkbox"
            className={`ui-brick-toggle-checkbox ${className}`}
            style={!label ? style : undefined}
            {...props}
        />
    );

    if (!label) return inputElement;

    return (
        <label style={{
            display: 'flex',
            alignItems: 'center',
            gap: uiTokens.space.sm,
            fontSize: uiTokens.fontSize.control,
            fontFamily: vars.font,
            cursor: 'pointer',
            ...style
        }}>
            {inputElement}
            <span>{label}</span>
        </label>
    );
});

InputCheckbox.displayName = 'InputCheckbox';
export default InputCheckbox;
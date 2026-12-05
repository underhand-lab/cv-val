import React, { forwardRef, type ButtonHTMLAttributes } from 'react';
import vars, { uiTokens } from '../../variables';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    noHover?: boolean;
    variant?: 'primary' | 'navigation' | 'icon';
}

const { fontSize, space } = uiTokens;

const Button = forwardRef<HTMLButtonElement, ButtonProps>(({
    className, style, noHover, variant = 'primary', ...props
}, ref) => (
    <button
        ref={ref}
        className={className ? `ui-brick-button ${className}` : 'ui-brick-button'}
        data-no-hover={noHover || undefined}
        style={{
            fontFamily: vars.font,
            fontSize: variant === 'icon' ? fontSize.compact : fontSize.body,
            padding: variant === 'primary' ? `${space.sm}px ${space.lg}px`
                : variant === 'navigation' ? `${space.xxs}px ${space.md}px` : space.xs,
            ...style,
        }}
        {...props}
    />
));

Button.displayName = 'Button';
export default Button;

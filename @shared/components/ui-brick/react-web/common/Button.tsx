import React, { forwardRef, useState, ButtonHTMLAttributes } from 'react';
import vars, { uiTokens } from '../../variables';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    noHover?: boolean;
    variant?: 'primary' | 'navigation' | 'icon';
}

const { button, fontSize, radius, space } = uiTokens;

const Button = forwardRef<HTMLButtonElement, ButtonProps>(({
    className, style, noHover, variant = 'primary', disabled,
    onMouseEnter, onMouseLeave, ...props
}, ref) => {
    const [isHovered, setIsHovered] = useState(false);
    const hover = isHovered && !noHover && !disabled;
    const primary = variant === 'primary';
    const foreground = primary ? button.text : variant === 'navigation' ? vars.navText : vars.text;
    const background = primary ? (hover ? button.hover : vars.primary) : 'transparent';

    return (
        <button
            ref={ref}
            className={className ? `ui-brick-button ${className}` : 'ui-brick-button'}
            disabled={disabled}
            style={{
                fontFamily: vars.font,
                fontSize: variant === 'icon' ? fontSize.compact : fontSize.body,
                border: 0,
                borderRadius: primary ? radius.md : radius.sm,
                padding: primary ? `${space.sm}px ${space.lg}px` :
                    variant === 'navigation' ? `${space.xxs}px ${space.md}px` : space.xs,
                margin: 0,
                boxShadow: primary ? (hover ? button.hoverShadow : button.shadow) : 'none',
                transform: primary && hover ? button.hoverTransform : undefined,
                transition: primary ? button.transition : button.navTransition,
                ...style,
                backgroundColor: style?.backgroundColor ?? background,
                color: style?.color ?? (hover && variant === 'navigation' ? vars.primary : foreground),
                opacity: disabled ? button.disabledOpacity : style?.opacity,
                cursor: disabled ? 'not-allowed' : style?.cursor ?? 'pointer',
            }}
            onMouseEnter={event => {
                setIsHovered(true);
                onMouseEnter?.(event);
            }}
            onMouseLeave={event => {
                setIsHovered(false);
                onMouseLeave?.(event);
            }}
            {...props}
        />
    );
});

Button.displayName = 'Button';
export default Button;

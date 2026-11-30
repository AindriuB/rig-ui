import type { ButtonHTMLAttributes } from 'react';
import './ui.css';

export function Button({
  variant = 'default',
  type = 'button',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' }) {
  return (
    <button
      type={type}
      className={['ui-btn', className].filter(Boolean).join(' ')}
      data-variant={variant}
      {...rest}
    />
  );
}

/** Icon-only button: `label` is required and becomes the accessible name. */
export function IconButton({
  label,
  type = 'button',
  className,
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & { label: string }) {
  return (
    <button
      type={type}
      className={['ui-icon-btn', className].filter(Boolean).join(' ')}
      aria-label={label}
      title={label}
      {...rest}
    >
      {children}
    </button>
  );
}

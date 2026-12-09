import type { ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router';

// Buttons and links that look like them. `primary` fills with the company's colour; `accent`, its
// second colour, is the booking path's one action on each step (book, continue, hold, pay), so the
// path keeps one colour from the tour to the payment. `outline` and `ghost` stay quiet, and `photo`
// sits on a picture.

const VARIANTS = {
  primary: 'bg-brand text-brand-fg shadow-sm hover:brightness-110',
  accent: 'bg-accent text-accent-fg shadow-sm hover:brightness-105',
  outline: 'border border-line-strong bg-raised text-ink hover:bg-sunken',
  ghost: 'text-ink hover:bg-sunken',
  photo: 'bg-surface/95 text-ink shadow-md hover:bg-surface',
} as const;

const SIZES = {
  sm: 'h-9 px-4 text-sm',
  md: 'h-11 px-5 text-sm',
  lg: 'h-12 px-6 text-base',
  icon: 'size-10',
} as const;

/** The same sizes, growing in height when the words take two lines. */
const WRAPPED = {
  sm: 'min-h-9 px-4 py-1.5 text-sm',
  md: 'min-h-11 px-5 py-2 text-sm',
  lg: 'min-h-12 px-6 py-2 text-base',
  icon: 'size-10',
} as const;

export interface ButtonLook {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /** The words may take two lines: a full-width button in a narrow panel, on a phone. */
  wrap?: boolean;
  className?: string;
}

export const buttonClass = ({
  variant = 'primary',
  size = 'md',
  wrap = false,
  className = '',
}: ButtonLook) =>
  `inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${wrap ? `text-center leading-snug ${WRAPPED[size]}` : `whitespace-nowrap ${SIZES[size]}`} ${className}`;

export const Button = ({
  variant,
  size,
  wrap,
  className,
  type,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> &
  ButtonLook & { type?: 'button' | 'submit' }) => (
  <button
    type={type === 'submit' ? 'submit' : 'button'}
    className={buttonClass({ variant, size, wrap, className })}
    {...props}
  />
);

export const ButtonLink = ({
  variant,
  size,
  wrap,
  className,
  ...props
}: LinkProps & ButtonLook) => (
  <Link className={buttonClass({ variant, size, wrap, className })} {...props} />
);

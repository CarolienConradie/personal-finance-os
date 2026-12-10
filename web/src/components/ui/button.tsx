import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/finance/utils'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md'

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-forest text-surface hover:bg-forest-soft shadow-lift disabled:bg-forest/50',
  secondary:
    'border border-line bg-surface text-ink hover:border-emerald/40 hover:bg-surface-muted',
  ghost: 'text-ink-muted hover:bg-forest/5 hover:text-ink',
  danger: 'bg-terracotta text-white hover:bg-terracotta/90',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 rounded-full px-4 text-[0.8rem]',
  md: 'h-11 rounded-full px-5 text-sm',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

export function Button({ className, variant = 'primary', size = 'md', ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  )
}

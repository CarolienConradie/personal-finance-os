import { ChevronDown } from 'lucide-react'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/finance/utils'

export const inputClass =
  'h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-sm text-ink outline-none transition placeholder:text-ink-muted/45 focus:border-emerald/60'

// pr-10 leaves room for the chevron Select draws over the field; the native arrow is
// suppressed so it renders the same way in every browser.
export const selectClass =
  'h-11 w-full appearance-none rounded-xl border border-line bg-surface pl-3.5 pr-10 text-sm text-ink outline-none transition focus:border-emerald/60'

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-[0.7rem] font-medium uppercase tracking-[0.14em] text-ink-muted/75">
        {label}
      </span>
      {children}
      {hint ? <span className="mt-1.5 block text-xs leading-relaxed text-ink-muted">{hint}</span> : null}
    </label>
  )
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(inputClass, className)} {...props} />
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block">
      <select className={cn(selectClass, className)} {...props} />
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted/60" />
    </span>
  )
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'min-h-24 w-full rounded-xl border border-line bg-surface px-3.5 py-3 text-sm text-ink outline-none transition placeholder:text-ink-muted/45 focus:border-emerald/60',
        className,
      )}
      {...props}
    />
  )
}

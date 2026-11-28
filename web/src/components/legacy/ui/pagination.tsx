import { Button } from '@/components/legacy/ui/button'
import { cn } from '@/lib/legacy/utils'

type PageItem = number | 'ellipsis'

function pageItems(page: number, totalPages: number): PageItem[] {
  const pages = new Set([1, totalPages, page - 1, page, page + 1])
  const sorted = [...pages].filter((number) => number >= 1 && number <= totalPages).sort((a, b) => a - b)
  const items: PageItem[] = []

  for (let index = 0; index < sorted.length; index += 1) {
    if (index > 0 && sorted[index] - sorted[index - 1] > 1) {
      items.push('ellipsis')
    }
    items.push(sorted[index])
  }

  return items
}

interface PaginationProps {
  page: number
  totalPages: number
  total: number
  label: string
  onChange: (page: number) => void
}

export function Pagination({ page, totalPages, total, label, onChange }: PaginationProps) {
  if (totalPages <= 1) return null

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3 text-xs text-ink-muted">
      <p>
        Page {page} of {totalPages} · {total} {label}
      </p>
      <div className="flex items-center gap-1">
        <Button type="button" size="sm" variant="ghost" disabled={page === 1} onClick={() => onChange(page - 1)}>
          Prev
        </Button>
        {pageItems(page, totalPages).map((item, index) =>
          item === 'ellipsis' ? (
            <span key={`ellipsis-${index}`} className="px-1 text-ink-muted/60">
              …
            </span>
          ) : (
            <Button
              key={item}
              type="button"
              size="sm"
              variant={item === page ? 'primary' : 'ghost'}
              className={cn('size-8 px-0', item === page && 'pointer-events-none')}
              aria-label={`Page ${item}`}
              aria-current={item === page ? 'page' : undefined}
              onClick={() => onChange(item)}
            >
              {item}
            </Button>
          ),
        )}
        <Button type="button" size="sm" variant="ghost" disabled={page === totalPages} onClick={() => onChange(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  )
}

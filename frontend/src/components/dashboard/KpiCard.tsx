import type { ReactNode } from 'react'
import { Card } from '../ui/card'

export default function KpiCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string
  value: ReactNode
  hint?: string
  icon?: ReactNode
}) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-muted">{label}</div>
          <div className="mt-1.5 font-serif text-3xl font-semibold leading-none text-ink">{value}</div>
          {hint && <div className="mt-2 text-xs text-muted">{hint}</div>}
        </div>
        {icon && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            {icon}
          </span>
        )}
      </div>
    </Card>
  )
}

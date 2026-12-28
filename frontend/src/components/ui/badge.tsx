import * as React from 'react'
import { cn } from '../../lib'

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue'

const tones: Record<Tone, string> = {
  neutral: 'bg-paper text-muted border-line',
  green: 'bg-primary-soft text-primary border-primary/20',
  amber: 'bg-amber-soft text-amber border-amber/30',
  red: 'bg-danger-soft text-danger border-danger/20',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
}

export function Badge({
  tone = 'neutral',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium leading-none whitespace-nowrap',
        tones[tone],
        className,
      )}
      {...props}
    />
  )
}

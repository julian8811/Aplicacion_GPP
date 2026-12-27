import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Parse date-only strings (YYYY-MM-DD) as local dates to avoid the
 * one-day shift that `new Date('YYYY-MM-DD')` produces in UTC-5.
 */
export function parseLocalDate(value: string | Date): Date {
  if (value instanceof Date) return value
  if (DATE_ONLY_RE.test(value)) {
    const [year, month, day] = value.split('-').map(Number)
    return new Date(year, month - 1, day)
  }
  return new Date(value)
}

export function isValidDate(value: unknown): value is string | Date {
  if (value instanceof Date) return !Number.isNaN(value.getTime())
  if (typeof value === 'string' && value.trim() !== '') {
    return !Number.isNaN(parseLocalDate(value).getTime())
  }
  return false
}

export function formatDate(date: string | Date): string {
  return new Intl.DateTimeFormat('es-ES', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(parseLocalDate(date))
}

export function formatShortDate(date: string | Date): string {
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
    .format(parseLocalDate(date))
    .replace('.', '')
}

/** Format an ISO/date value for a local `datetime-local` input without timezone drift. */
export function toLocalDateTimeInput(value: string | Date | null | undefined): string {
  if (!value) return ''
  const date = parseLocalDate(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Today's date in the local timezone as YYYY-MM-DD. */
export function toLocalDateString(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function getScoreColor(pct: number): string {
  if (pct >= 75) return 'text-success'
  if (pct >= 60) return 'text-warning'
  return 'text-error'
}

export function getScoreBgColor(pct: number): string {
  if (pct >= 75) return 'bg-colmayor-teal-50 text-colmayor-teal-800'
  if (pct >= 60) return 'bg-warning/10 text-warning'
  return 'bg-error/10 text-error'
}

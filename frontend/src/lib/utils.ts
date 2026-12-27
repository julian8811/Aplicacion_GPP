import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDate(date: string | Date): string {
  return new Intl.DateTimeFormat('es-ES', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(date))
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

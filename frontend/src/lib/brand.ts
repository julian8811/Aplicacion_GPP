// Institutional brand palette — Manual de Comunicaciones y Mercadeo V7
export const BRAND = {
  navy: '#172139',
  teal: '#108181',
  lime: '#B4C42C',
  deep: '#195855',
  cyan: '#00AEAC',
  yellow: '#FBBB28',
  orange: '#E9901E',
  border: '#D9E1E1',
  navy200: '#C5CEDF',
  navy300: '#9FAEC9',
  navy400: '#7086AB',
  mutedText: '#4B5A6E',
  warning: '#A85E0C',
  error: '#B42318',
} as const

// Consistent chart series order across dashboards and reports
export const CHART_SERIES = [
  BRAND.navy,
  BRAND.teal,
  BRAND.cyan,
  BRAND.lime,
  BRAND.yellow,
  BRAND.orange,
] as const

export const CHART_SERIES_PA = [BRAND.navy, BRAND.teal, BRAND.cyan, BRAND.lime] as const
export const CHART_SERIES_PO = [BRAND.deep, BRAND.teal, BRAND.orange] as const

// Accessible status colors for gauges and score text (WCAG AA on light surfaces)
export function getScoreHex(pct: number): string {
  if (pct >= 75) return BRAND.deep
  if (pct >= 60) return BRAND.warning
  return BRAND.error
}

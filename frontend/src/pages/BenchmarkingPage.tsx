import { useState, useMemo, useEffect } from 'react'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Switch } from '@/components/ui/Switch'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { formatDate, getScoreColor, cn, parseLocalDate } from '@/lib/utils'
import { BRAND } from '@/lib/brand'
import { Skeleton } from '@/components/shared/Skeleton'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  Legend,
} from 'recharts'
import { TrendingUp, TrendingDown, Minus, ArrowLeftRight, Info } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useBenchmarks, useBenchmarkSectors } from '@/hooks/useBenchmarks'

const DEFAULT_SECTOR = 'restaurant'

// Types
interface Evaluation {
  id: string
  user_id: string
  fecha: string
  general_pct: number
  pa_pct: number
  po_pct: number
  establishment_name?: string
}

interface ActionPlan {
  id: string
  evaluation_id: string
  element: string
  action: string
  responsible: string
  due_date: string
  status: 'pendiente' | 'en_progreso' | 'completada'
}

interface Milestone {
  date: string
  label: string
  type: 'improvement' | 'plan_implemented'
  fromValue?: number
  toValue?: number
}

// Calculate if there was significant improvement between evaluations
function calculateMilestones(
  evaluations: Evaluation[],
  actionPlans: ActionPlan[]
): Milestone[] {
  if (!evaluations || evaluations.length < 2) return []

  const milestones: Milestone[] = []
  const completedPlans = actionPlans.filter(ap => ap.status === 'completada')

  // Sort evaluations by date
  const sortedEvals = [...evaluations].sort(
    (a, b) => parseLocalDate(a.fecha).getTime() - parseLocalDate(b.fecha).getTime()
  )

  // Find points where there was significant improvement (>15%) or plan was implemented
  for (let i = 1; i < sortedEvals.length; i++) {
    const prevEval = sortedEvals[i - 1]
    const currEval = sortedEvals[i]
    const improvement = currEval.general_pct - prevEval.general_pct

    // Check if there's a completed action plan around this time
    const relevantPlans = completedPlans.filter(plan => {
      if (!plan.due_date) return false
      const planDate = parseLocalDate(plan.due_date)
      const evalDate = parseLocalDate(currEval.fecha)
      // Plan was completed within 30 days before this evaluation
      return planDate <= evalDate && 
             planDate >= new Date(evalDate.getTime() - 30 * 24 * 60 * 60 * 1000)
    })

    if (relevantPlans.length > 0 && improvement > 10) {
      milestones.push({
        date: currEval.fecha,
        label: `Plan implementado (+${improvement.toFixed(0)}%)`,
        type: 'plan_implemented',
        fromValue: prevEval.general_pct,
        toValue: currEval.general_pct,
      })
    } else if (improvement > 15) {
      milestones.push({
        date: currEval.fecha,
        label: `Mejora +${improvement.toFixed(0)}%`,
        type: 'improvement',
        fromValue: prevEval.general_pct,
        toValue: currEval.general_pct,
      })
    }
  }

  return milestones
}

// Custom tooltip for chart
function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload || !payload.length) return null

  const data = payload[0].payload

  return (
    <div className="bg-background border border-border rounded-lg p-3 shadow-lg">
      <p className="font-semibold text-foreground mb-2">{formatDate(label)}</p>
      <div className="space-y-1">
        <p className="text-sm">
          <span className="text-muted-foreground">General:</span>{' '}
          <span className={getScoreColor(data.general_pct)}>{data.general_pct?.toFixed(1)}%</span>
        </p>
        <p className="text-sm">
          <span className="text-muted-foreground">PA:</span>{' '}
          <span className={getScoreColor(data.pa_pct)}>{data.pa_pct?.toFixed(1)}%</span>
        </p>
        <p className="text-sm">
          <span className="text-muted-foreground">PO:</span>{' '}
          <span className={getScoreColor(data.po_pct)}>{data.po_pct?.toFixed(1)}%</span>
        </p>
        {data.industry_avg !== undefined && (
          <p className="text-sm pt-1 border-t">
            <span className="text-muted-foreground">Prom. Industria:</span>{' '}
            <span className="text-muted-foreground">{data.industry_avg?.toFixed(1)}%</span>
          </p>
        )}
      </div>
      {data.milestone && (
        <p className="text-xs font-medium text-primary mt-2 pt-2 border-t">
          ★ {data.milestone}
        </p>
      )}
    </div>
  )
}

// Trend indicator component
function TrendIndicator({ from, to }: { from: number; to: number }) {
  const diff = to - from
  const Icon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus
  const colorClass = diff > 0 ? 'text-success' : diff < 0 ? 'text-error' : 'text-muted-foreground'

  return (
    <div className={`flex items-center gap-1 ${colorClass}`}>
      <Icon className="w-4 h-4" />
      <span className="text-sm font-medium">
        {diff > 0 ? '+' : ''}{diff.toFixed(1)}%
      </span>
    </div>
  )
}

// Industry Benchmark Line component

export function BenchmarkingPage() {
  const navigate = useNavigate()
  const [showIndustryAvg, setShowIndustryAvg] = useState(false)
  const [selectedSector, setSelectedSector] = useState(DEFAULT_SECTOR)

  const { data: sectors } = useBenchmarkSectors()
  const sectorOptions = useMemo(() => {
    const available = (sectors || []).map((item) => item.sector).filter(Boolean)
    return available.length > 0 ? available : [DEFAULT_SECTOR]
  }, [sectors])

  useEffect(() => {
    if (sectorOptions.length > 0 && !sectorOptions.includes(selectedSector)) {
      setSelectedSector(sectorOptions[0])
    }
  }, [sectorOptions, selectedSector])

  // Fetch all evaluations
  const { data: evaluations, isLoading: evalsLoading } = useQuery({
    queryKey: ['evaluations'],
    queryFn: async () => {
      const response = await api.get('/evaluations')
      return (response.data as Evaluation[]) || []
    },
  })

  // Fetch all action plans
  const { data: actionPlans, isLoading: plansLoading } = useQuery({
    queryKey: ['action-plans'],
    queryFn: async () => {
      const response = await api.get('/action-plans')
      return (response.data as ActionPlan[]) || []
    },
  })

  // Fetch benchmarks for the selected sector
  const { data: benchmarks } = useBenchmarks(selectedSector)

  const isLoading = evalsLoading || plansLoading

  // Calculate industry averages
  const industryAverages = useMemo(() => {
    if (!benchmarks || benchmarks.length === 0) return null

    const paBenchmarks = benchmarks.filter(b => b.category === 'PA')
    const poBenchmarks = benchmarks.filter(b => b.category === 'PO')

    return {
      general: benchmarks.reduce((sum, b) => sum + b.avg_score, 0) / benchmarks.length,
      pa: paBenchmarks.length > 0 ? paBenchmarks.reduce((sum, b) => sum + b.avg_score, 0) / paBenchmarks.length : null,
      po: poBenchmarks.length > 0 ? poBenchmarks.reduce((sum, b) => sum + b.avg_score, 0) / poBenchmarks.length : null,
      totalSample: benchmarks.reduce((sum, b) => sum + b.sample_size, 0),
      source: benchmarks[0]?.source || 'GPP Research',
    }
  }, [benchmarks])

  // Prepare chart data
  const chartData = useMemo(() => {
    if (!evaluations) return []

    // Sort by date ascending for proper chart display
    const sorted = [...evaluations].sort(
      (a, b) => parseLocalDate(a.fecha).getTime() - parseLocalDate(b.fecha).getTime()
    )

    // Calculate milestones
    const milestones = calculateMilestones(sorted, actionPlans || [])

    // Build chart data with milestone annotations
    return sorted.map(eval_ => {
      const milestone = milestones.find(m => m.date === eval_.fecha)
      return {
        fecha: eval_.fecha,
        displayDate: formatDate(eval_.fecha),
        general_pct: eval_.general_pct,
        pa_pct: eval_.pa_pct,
        po_pct: eval_.po_pct,
        milestone: milestone?.label,
        industry_avg: showIndustryAvg && industryAverages ? industryAverages.general : undefined,
      }
    })
  }, [evaluations, actionPlans, showIndustryAvg, industryAverages])

  // Calculate overall trend
  const overallTrend = useMemo(() => {
    if (!chartData || chartData.length < 2) return null
    
    const first = chartData[0].general_pct
    const last = chartData[chartData.length - 1].general_pct
    return { from: first, to: last }
  }, [chartData])

  // Get milestones for reference lines
  const milestones = useMemo(() => {
    if (!evaluations || !actionPlans) return []
    return calculateMilestones(evaluations, actionPlans)
  }, [evaluations, actionPlans])

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-[400px] w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">Análisis de Benchmarking</h1>
          <p className="text-muted-foreground">
            Tendencia de tus evaluaciones a lo largo del tiempo
          </p>
        </div>
        <div className="flex items-center gap-4">
          <Button variant="outline" onClick={() => navigate('/compare')}>
            <ArrowLeftRight className="w-4 h-4 mr-2" />
            Comparar 2 evaluaciones
          </Button>
          {overallTrend && (
            <div className="flex items-center gap-4">
              <div className="text-sm text-muted-foreground">
                Evolución general:
              </div>
              <TrendIndicator from={overallTrend.from} to={overallTrend.to} />
            </div>
          )}
        </div>
      </div>

      {/* Sector selector and industry benchmark toggle (always visible) */}
      <Card className="bg-muted/30">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-3">
              {industryAverages && (
                <Switch
                  checked={showIndustryAvg}
                  onCheckedChange={setShowIndustryAvg}
                  id="industry-avg-toggle"
                />
              )}
              <div>
                <label
                  htmlFor={industryAverages ? 'industry-avg-toggle' : undefined}
                  className={cn('font-medium text-foreground', industryAverages && 'cursor-pointer')}
                >
                  Mostrar promedio de la industria
                </label>
                <p className="text-sm text-muted-foreground">
                  {industryAverages
                    ? 'Compara tu rendimiento con el sector'
                    : `No hay datos de referencia para el sector ${selectedSector}`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <label htmlFor="sector-select" className="text-sm text-muted-foreground">
                  Sector:
                </label>
                <select
                  id="sector-select"
                  value={selectedSector}
                  onChange={(e) => setSelectedSector(e.target.value)}
                  className="rounded-lg border border-border bg-white px-2 py-1 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60"
                >
                  {sectorOptions.map((sector) => (
                    <option key={sector} value={sector}>
                      {sector.charAt(0).toUpperCase() + sector.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
              {industryAverages && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Info className="w-4 h-4" />
                  <span>
                    Datos indicativos: {industryAverages.totalSample} empresas • Fuente: {industryAverages.source}
                  </span>
                </div>
              )}
            </div>
          </div>
          {!industryAverages && (
            <div className="mt-4 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              No hay datos de benchmark disponibles para el sector{' '}
              <span className="font-medium text-foreground">{selectedSector}</span>. Selecciona otro sector disponible para comparar.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Chart Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Evolución de Resultados</CardTitle>
            {milestones.length > 0 && (
              <Badge variant="success">
                {milestones.length} hito{milestones.length > 1 ? 's' : ''} marcado{milestones.length > 1 ? 's' : ''}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {chartData.length >= 2 ? (
            <div className="h-[400px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartData}
                  margin={{ top: 20, right: 30, left: 20, bottom: 60 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={BRAND.border} />
                  <XAxis
                    dataKey="fecha"
                    tickFormatter={(value) => formatDate(value)}
                    tick={{ fontSize: 13 }}
                    angle={-45}
                    textAnchor="end"
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    domain={[0, 100]}
                    tickFormatter={(value) => `${value}%`}
                    tick={{ fontSize: 13 }}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend
                    verticalAlign="top"
                    height={36}
                    formatter={(value) => {
                      const labels: Record<string, string> = {
                        general_pct: 'Cumplimiento General',
                        pa_pct: 'PA (Gestión)',
                        po_pct: 'PO (Operaciones)',
                        industry_avg: 'Promedio Industria',
                      }
                      return labels[value] || value
                    }}
                  />
                  
                  {/* Industry average reference lines */}
                  {showIndustryAvg && industryAverages && (
                    <>
                      <ReferenceLine
                        y={industryAverages.general}
                        stroke={BRAND.mutedText}
                        strokeDasharray="5 5"
                        strokeWidth={2}
                        label={{
                          value: 'Prom. Industria',
                          position: 'insideTopRight',
                          fill: BRAND.mutedText,
                          fontSize: 11,
                        }}
                      />
                      {industryAverages.pa && (
                        <ReferenceLine
                          y={industryAverages.pa}
                          stroke={BRAND.navy300}
                          strokeDasharray="3 3"
                          strokeWidth={1}
                          label={{
                            value: 'Prom. PA',
                            position: 'insideRight',
                            fill: BRAND.navy400,
                            fontSize: 10,
                          }}
                        />
                      )}
                      {industryAverages.po && (
                        <ReferenceLine
                          y={industryAverages.po}
                          stroke={BRAND.navy200}
                          strokeDasharray="3 3"
                          strokeWidth={1}
                          label={{
                            value: 'Prom. PO',
                            position: 'insideRight',
                            fill: BRAND.navy400,
                            fontSize: 10,
                          }}
                        />
                      )}
                    </>
                  )}
                  
                  {/* Milestone reference lines */}
                  {milestones.map((milestone, idx) => (
                    <ReferenceLine
                      key={`milestone-${idx}`}
                      x={milestone.date}
                      stroke={BRAND.teal}
                      strokeDasharray="5 5"
                      label={{
                        value: milestone.label,
                        position: 'top',
                        fill: BRAND.teal,
                        fontSize: 12,
                      }}
                    />
                  ))}
                  
                  {/* Lines for each metric */}
                  <Line
                    type="monotone"
                    dataKey="general_pct"
                    stroke={BRAND.deep}
                    strokeWidth={3}
                    dot={{ r: 6, fill: BRAND.deep }}
                    activeDot={{ r: 8 }}
                    name="general_pct"
                  />
                  <Line
                    type="monotone"
                    dataKey="pa_pct"
                    stroke={BRAND.navy}
                    strokeWidth={2}
                    dot={{ r: 5, fill: BRAND.navy }}
                    activeDot={{ r: 7 }}
                    name="pa_pct"
                  />
                  <Line
                    type="monotone"
                    dataKey="po_pct"
                    stroke={BRAND.orange}
                    strokeWidth={2}
                    dot={{ r: 5, fill: BRAND.orange }}
                    activeDot={{ r: 7 }}
                    name="po_pct"
                  />
                  
                  {/* Industry average line */}
                  {showIndustryAvg && (
                    <Line
                      type="monotone"
                      dataKey="industry_avg"
                      stroke={BRAND.mutedText}
                      strokeWidth={2}
                      strokeDasharray="5 5"
                      dot={false}
                      name="industry_avg"
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-[300px]">
              <p className="text-muted-foreground">
                Se necesitan al menos 2 evaluaciones para mostrar el gráfico de tendencias.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Industry Benchmark Info */}
      {showIndustryAvg && industryAverages && (
        <Card className="bg-muted/20">
          <CardHeader>
            <CardTitle className="text-base">Benchmarks de la Industria</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2">
                <div className="w-4 h-0.5 bg-colmayor-navy-300 border-dashed border-t-2" />
                <span className="text-muted-foreground">
                  El promedio de la industria se basa en {industryAverages.totalSample} empresas del sector {selectedSector}
                </span>
              </div>
              <p className="text-muted-foreground">
                <strong className="text-foreground">Nota:</strong> Los datos de benchmark son indicativos y se basan en investigación interna de GPP. Los resultados individuales pueden variar según las características específicas de cada establecimiento.
              </p>
              <p className="text-muted-foreground">
                Fuente: {industryAverages.source}
              </p>
              {benchmarks && benchmarks.length > 0 && (
                <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                  {benchmarks.map((benchmark) => (
                    <div
                      key={benchmark.id}
                      className="flex items-center justify-between gap-3 rounded border border-border/60 px-3 py-2 text-xs"
                    >
                      <span className="truncate text-muted-foreground">
                        {benchmark.category} · {benchmark.aspect}
                      </span>
                      <span className="font-semibold text-foreground">
                        {benchmark.avg_score.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Milestones Legend */}
      {milestones.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Hitos Registrados</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {milestones.map((milestone, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-3 p-3 bg-secondary/50 rounded-lg"
                >
                  <div className="w-3 h-3 rounded-full bg-primary" />
                  <div className="flex-1">
                    <p className="font-medium text-foreground">{formatDate(milestone.date)}</p>
                    <p className="text-sm text-muted-foreground">{milestone.label}</p>
                  </div>
                  {milestone.fromValue !== undefined && milestone.toValue !== undefined && (
                    <TrendIndicator from={milestone.fromValue} to={milestone.toValue} />
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Summary Stats */}
      {chartData.length >= 2 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-sm font-medium text-muted-foreground mb-1">Primera Evaluación</p>
                <p className={cn('text-2xl font-bold', getScoreColor(chartData[0].general_pct))}>
                  {chartData[0].general_pct.toFixed(0)}%
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {formatDate(chartData[0].fecha)}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-sm font-medium text-muted-foreground mb-1">Última Evaluación</p>
                <p className={cn('text-2xl font-bold', getScoreColor(chartData[chartData.length - 1].general_pct))}>
                  {chartData[chartData.length - 1].general_pct.toFixed(0)}%
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {formatDate(chartData[chartData.length - 1].fecha)}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-sm font-medium text-muted-foreground mb-1">Mejor Resultado</p>
                <p className={cn('text-2xl font-bold', getScoreColor(chartData.length > 0 ? Math.max(...chartData.map(d => d.general_pct)) : 0))}>
                  {chartData.length > 0 ? Math.max(...chartData.map(d => d.general_pct)).toFixed(0) : 0}%
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {chartData.length > 0 ? formatDate(chartData.find(d => d.general_pct === Math.max(...chartData.map(d => d.general_pct)))?.fecha || '') : ''}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
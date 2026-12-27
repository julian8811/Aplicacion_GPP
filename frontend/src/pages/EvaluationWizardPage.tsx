import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  useMatrices,
  useCalculateResults,
  useUpdateEvaluation,
  useCreateEvaluation,
  useEvaluation,
} from '@/hooks/useApi'
import { useTemplate } from '@/hooks/useTemplates'
import { useDraftStore } from '@/store/draftStore'
import { PAEvaluationPage } from './PAEvaluationPage'
import { POEvaluationPage } from './POEvaluationPage'
import { Button } from '@/components/ui/Button'
import { Card, CardContent } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/toast'
import { FileUp } from 'lucide-react'

type Step = 'pa' | 'po' | 'review'
type WizardType = 'pa_only' | 'po_only' | 'both'
type RatingValues = Record<string, Record<string, number>>

const STEPS: { id: Step; label: string; description: string }[] = [
  { id: 'pa', label: 'Proceso Administrativo', description: 'PA' },
  { id: 'po', label: 'Proceso Operativo', description: 'PO' },
  { id: 'review', label: 'Guardar Resultados', description: 'Revisar y enviar' },
]

const ASPECT_LABELS_PA: Record<string, string> = {
  'PLANEACIÓN': 'Planeación',
  'ORGANIZACIÓN': 'Organización',
  'DIRECCIÓN': 'Dirección',
  'CONTROL': 'Control',
}

const ASPECT_LABELS_PO: Record<string, string> = {
  'LOGÍSTICA DE COMPRAS': 'Logística de Compras',
  'GESTIÓN DE PRODUCCIÓN': 'Gestión de Producción',
  'LOGÍSTICA EXTERNA': 'Logística Externa',
}

interface MatrixData {
  PA: any
  PO: any
}

function buildMatrixValues(matrix: any, seed: RatingValues = {}): RatingValues {
  const values: RatingValues = {}
  if (!matrix) return values

  Object.keys(matrix).forEach((aspect) => {
    values[aspect] = {}
    const categories = matrix[aspect] || {}
    Object.keys(categories).forEach((category) => {
      const questions = categories[category] || []
      questions.forEach((q: any) => {
        const seeded = seed?.[aspect]?.[q.id]
        values[aspect][q.id] = typeof seeded === 'number' ? seeded : 0
      })
    })
  })

  return values
}

function hasAnyValue(values: RatingValues | undefined | null): boolean {
  return !!values && Object.keys(values).length > 0
}

export function EvaluationWizardPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const evaluationId = searchParams.get('id') || ''
  const templateId = searchParams.get('template_id') || ''
  const typeParam = searchParams.get('type')
  const evaluationType: WizardType =
    typeParam === 'pa_only' || typeParam === 'po_only' ? typeParam : 'both'

  const includePA = evaluationType !== 'po_only'
  const includePO = evaluationType !== 'pa_only'

  const { data: matrices, isLoading: matricesLoading } = useMatrices()
  const { data: template, isLoading: templateLoading } = useTemplate(templateId)
  const { data: existingEvaluation, isLoading: evaluationLoading } = useEvaluation(evaluationId)
  const calculateResults = useCalculateResults()
  const updateEvaluation = useUpdateEvaluation()
  const createEvaluation = useCreateEvaluation()
  const { setPADraft, setPODraft, clearDrafts } = useDraftStore()

  const availableSteps = useMemo(
    () =>
      STEPS.filter(
        (step) =>
          step.id === 'review' ||
          (step.id === 'pa' && includePA) ||
          (step.id === 'po' && includePO)
      ),
    [includePA, includePO]
  )

  const [currentStep, setCurrentStep] = useState<Step>(() =>
    evaluationType === 'po_only' ? 'po' : 'pa'
  )
  const [paValues, setPaValues] = useState<RatingValues>({})
  const [poValues, setPoValues] = useState<RatingValues>({})
  const [lastSaved, setLastSaved] = useState<Date | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templateId)
  const initializedRef = useRef<string | null>(null)
  const templateNotifiedRef = useRef(false)

  // Keep current step valid for pa_only / po_only flows
  useEffect(() => {
    if (!availableSteps.some((step) => step.id === currentStep) && availableSteps.length > 0) {
      setCurrentStep(availableSteps[0].id)
    }
  }, [availableSteps, currentStep])

  // Notify when the selected template finishes loading
  useEffect(() => {
    if (!template) return
    setSelectedTemplateId(template.id)
    if (!templateNotifiedRef.current) {
      templateNotifiedRef.current = true
      toast.success(`Plantilla "${template.name}" cargada`)
    }
  }, [template])

  // Initialize live values once matrices + template/evaluation are available
  useEffect(() => {
    if (!matrices) return
    if (templateId && templateLoading) return
    if (evaluationId && evaluationLoading) return
    if (evaluationId && existingEvaluation === undefined && evaluationLoading) return

    const initKey = [
      evaluationId,
      templateId,
      evaluationType,
      template?.id || '',
      existingEvaluation?.id || '',
    ].join('|')
    if (initializedRef.current === initKey) return
    initializedRef.current = initKey

    const matrixData = matrices as MatrixData
    const draftState = useDraftStore.getState()
    const existingPa = (existingEvaluation as any)?.evaluaciones_pa as RatingValues | undefined
    const existingPo = (existingEvaluation as any)?.evaluaciones_po as RatingValues | undefined
    const templatePa = (template as any)?.pa_config?.questions as RatingValues | undefined
    const templatePo = (template as any)?.po_config?.questions as RatingValues | undefined

    if (includePA) {
      let seed: RatingValues = {}
      if (hasAnyValue(existingPa)) seed = existingPa!
      else if (hasAnyValue(templatePa)) seed = templatePa!
      else if (hasAnyValue(draftState.paDraft)) seed = draftState.paDraft

      const initialPA = buildMatrixValues(matrixData.PA, seed)
      setPaValues(initialPA)
      if (hasAnyValue(seed)) setPADraft(initialPA)
    } else {
      setPaValues({})
    }

    if (includePO) {
      let seed: RatingValues = {}
      if (hasAnyValue(existingPo)) seed = existingPo!
      else if (hasAnyValue(templatePo)) seed = templatePo!
      else if (hasAnyValue(draftState.poDraft)) seed = draftState.poDraft

      const initialPO = buildMatrixValues(matrixData.PO, seed)
      setPoValues(initialPO)
      if (hasAnyValue(seed)) setPODraft(initialPO)
    } else {
      setPoValues({})
    }
  }, [
    matrices,
    template,
    templateId,
    templateLoading,
    existingEvaluation,
    evaluationId,
    evaluationLoading,
    evaluationType,
    includePA,
    includePO,
    setPADraft,
    setPODraft,
  ])

  const currentStepIndex = availableSteps.findIndex((s) => s.id === currentStep)

  const handlePAChange = useCallback((next: RatingValues) => {
    setPaValues(next)
    setPADraft(next)
    setLastSaved(new Date())
  }, [setPADraft])

  const handlePOChange = useCallback((next: RatingValues) => {
    setPoValues(next)
    setPODraft(next)
    setLastSaved(new Date())
  }, [setPODraft])

  const handleNext = useCallback(() => {
    if (currentStep === 'pa' && includePA) {
      setPADraft(paValues)
    } else if (currentStep === 'po' && includePO) {
      setPODraft(poValues)
    }

    const nextStep = availableSteps[currentStepIndex + 1]
    if (nextStep) {
      setCurrentStep(nextStep.id)
    }
  }, [currentStep, currentStepIndex, availableSteps, paValues, poValues, includePA, includePO, setPADraft, setPODraft])

  const handleBack = useCallback(() => {
    const prevStep = availableSteps[currentStepIndex - 1]
    if (prevStep) {
      setCurrentStep(prevStep.id)
    }
  }, [availableSteps, currentStepIndex])

  const handleSubmit = async () => {
    if (isSubmitting) return

    setIsSubmitting(true)
    try {
      const evalsPa = includePA ? paValues : {}
      const evalsPo = includePO ? poValues : {}

      // Calculate results using only the selected half(es)
      const results = await calculateResults.mutateAsync({
        evals_pa: evalsPa,
        evals_po: evalsPo,
      })

      const payload: Record<string, any> = {
        general_pct: results.general_pct,
        pa_pct: includePA ? results.pa_pct : 0,
        po_pct: includePO ? results.po_pct : 0,
      }
      if (includePA) payload.evaluaciones_pa = paValues
      if (includePO) payload.evaluaciones_po = poValues

      let savedId = evaluationId
      if (savedId) {
        await updateEvaluation.mutateAsync({ id: savedId, ...payload })
      } else {
        // Template / blank flows have no id yet: create the evaluation on submit.
        const created = await createEvaluation.mutateAsync(payload)
        savedId = created?.id
        if (!savedId) {
          throw new Error('La evaluación creada no devolvió un ID')
        }
      }

      clearDrafts()
      navigate(`/results/${savedId}`)
    } catch (error) {
      console.error('Error saving results:', error)
      toast.error('Error al guardar los resultados')
      setIsSubmitting(false)
    }
  }

  // Save draft to file using browser File API
  const handleSaveDraft = useCallback(() => {
    const draftData = {
      paValues: includePA ? paValues : {},
      poValues: includePO ? poValues : {},
      fecha: new Date().toISOString(),
    }

    const blob = new Blob([JSON.stringify(draftData, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `gpp_draft_${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)

    setLastSaved(new Date())
  }, [paValues, poValues, includePA, includePO])

  // Load draft from file using browser File API
  const handleLoadDraft = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string
        const draftData = JSON.parse(content)

        if (includePA && draftData.paValues) {
          setPaValues(draftData.paValues)
          setPADraft(draftData.paValues)
        }
        if (includePO && draftData.poValues) {
          setPoValues(draftData.poValues)
          setPODraft(draftData.poValues)
        }

        setLastSaved(new Date())
      } catch (error) {
        console.error('Error loading draft:', error)
        alert('Error al cargar el borrador. Archivo inválido.')
      }
    }
    reader.readAsText(file)

    // Reset input so same file can be loaded again
    event.target.value = ''
  }, [setPADraft, setPODraft, includePA, includePO])

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  }

  const getStepStatus = (index: number) => {
    if (index < currentStepIndex) return 'completed'
    if (index === currentStepIndex) return 'current'
    return 'pending'
  }

  const countQuestionsAnswered = (values: RatingValues) => {
    let answered = 0
    let total = 0
    Object.values(values).forEach(aspect => {
      Object.values(aspect).forEach(val => {
        if (val > 0) answered++
        total++
      })
    })
    return { answered, total }
  }

  if (matricesLoading || (templateId && templateLoading) || (evaluationId && evaluationLoading)) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <div className="h-8 w-8 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-muted-foreground">Cargando...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Progress Indicator */}
      <Card>
        <CardContent>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Progreso de Evaluación</h2>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {lastSaved && (
                <Badge variant="success">
                  Último guardado: {formatTime(lastSaved)}
                </Badge>
              )}
              {selectedTemplateId && (
                <Badge variant="info">
                  <FileUp className="w-3 h-3 mr-1" />
                  Plantilla cargada
                </Badge>
              )}
            </div>
          </div>

          <div className="flex items-start justify-between gap-2 sm:items-center">
            {availableSteps.map((step, index) => {
              const status = getStepStatus(index)
              return (
                <div key={step.id} className="flex min-w-0 flex-1 flex-col items-center text-center sm:flex-none sm:flex-row sm:text-left">
                  <div className="flex flex-col items-center">
                    <div
                      className={cn(
                        "flex h-12 w-12 items-center justify-center rounded-full text-base font-semibold transition-all",
                        status === 'completed' && "bg-colmayor-teal text-white",
                        status === 'current' && "bg-primary text-white ring-2 ring-colmayor-teal/30 ring-offset-2",
                        status === 'pending' && "bg-colmayor-navy-100 text-muted-foreground"
                      )}
                    >
                      {status === 'completed' ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      ) : (
                        index + 1
                      )}
                    </div>
                    <span className={cn(
                      "mt-2 max-w-[110px] text-center text-xs font-medium leading-tight sm:max-w-none",
                      status === 'current' ? "text-foreground" : "text-muted-foreground"
                    )}>
                      {step.label}
                    </span>
                  </div>
                  {index < availableSteps.length - 1 && (
                    <div className={cn(
                      "mx-2 hidden h-1 w-16 rounded sm:block lg:w-20",
                      status === 'completed' ? "bg-colmayor-teal" : "bg-colmayor-navy-100"
                    )} />
                  )}
                </div>
              )
            })}
          </div>

          {/* Question count for current step */}
          <div className="mt-4 pt-4 border-t border-border">
            {currentStep === 'pa' && (() => {
              const { answered, total } = countQuestionsAnswered(paValues)
              return (
                <p className="text-sm text-muted-foreground">
                  Preguntas respondidas: <span className="font-medium text-foreground">{answered}</span> de {total}
                </p>
              )
            })()}
            {currentStep === 'po' && (() => {
              const { answered, total } = countQuestionsAnswered(poValues)
              return (
                <p className="text-sm text-muted-foreground">
                  Preguntas respondidas: <span className="font-medium text-foreground">{answered}</span> de {total}
                </p>
              )
            })()}
            {currentStep === 'review' && (
              <p className="text-sm text-muted-foreground">
                Revisa tus respuestas antes de guardar los resultados.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Step Content */}
      <div className="min-h-[500px]">
        {currentStep === 'pa' && includePA && (
          <PAEvaluationPage values={paValues} onChange={handlePAChange} />
        )}
        {currentStep === 'po' && includePO && (
          <POEvaluationPage values={poValues} onChange={handlePOChange} />
        )}
        {currentStep === 'review' && (
          <ReviewStep
            paValues={paValues}
            poValues={poValues}
            includePA={includePA}
            includePO={includePO}
            onSaveDraft={handleSaveDraft}
            onLoadDraft={handleLoadDraft}
          />
        )}
      </div>

      {/* Navigation Buttons */}
      <div className="flex justify-between pt-4 border-t border-border">
        <Button
          variant="outline"
          onClick={handleBack}
          disabled={currentStepIndex <= 0}
        >
          ← Anterior
        </Button>

        {currentStep === 'review' ? (
          <Button
            variant="default"
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={handleSubmit}
            disabled={isSubmitting}
          >
            {isSubmitting && (
              <div className="h-4 w-4 border-2 border-current border-t-transparent rounded-full animate-spin mr-2" />
            )}
            {isSubmitting ? 'Guardando...' : 'Guardar y Ver Resultados'}
          </Button>
        ) : (
          <Button onClick={handleNext}>
            Siguiente →
          </Button>
        )}
      </div>
    </div>
  )
}

// Review Step Component
interface ReviewStepProps {
  paValues: RatingValues
  poValues: RatingValues
  includePA: boolean
  includePO: boolean
  onSaveDraft?: () => void
  onLoadDraft?: (event: React.ChangeEvent<HTMLInputElement>) => void
}

function ReviewStep({ paValues, poValues, includePA, includePO, onSaveDraft, onLoadDraft }: ReviewStepProps) {
  const paAspects = Object.keys(paValues)
  const poAspects = Object.keys(poValues)

  const calculateAspectAverage = (values: RatingValues, aspect: string) => {
    const aspectValues = Object.values(values[aspect] || {})
    if (aspectValues.length === 0) return 0
    const sum = aspectValues.reduce((a, b) => a + b, 0)
    return Math.round((sum / aspectValues.length) * 20) // Convert 0-5 to 0-100
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-6">
          <h2 className="text-xl font-bold mb-4">Resumen de Evaluación</h2>
          <p className="text-muted-foreground mb-6">
            Revisa el resumen de tus respuestas antes de guardar los resultados.
          </p>

          <div className="space-y-6">
            {includePA && (
              <div>
                <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                  <span className="w-8 h-8 bg-primary/10 text-primary rounded-full flex items-center justify-center text-sm font-bold">PA</span>
                  Proceso Administrativo
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {paAspects.map(aspect => {
                    const avg = calculateAspectAverage(paValues, aspect)
                    const label = ASPECT_LABELS_PA[aspect] || aspect
                    return (
                      <div key={aspect} className="bg-secondary border border-border/60 p-4 rounded-lg text-center">
                        <p className="text-sm text-muted-foreground mb-1">{label}</p>
                        <p className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">{avg}%</p>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {includePO && (
              <div>
                <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                  <span className="w-8 h-8 bg-success/10 text-success rounded-full flex items-center justify-center text-sm font-bold">PO</span>
                  Proceso Operativo
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {poAspects.map(aspect => {
                    const avg = calculateAspectAverage(poValues, aspect)
                    const label = ASPECT_LABELS_PO[aspect] || aspect
                    return (
                      <div key={aspect} className="bg-secondary border border-border/60 p-4 rounded-lg text-center">
                        <p className="text-sm text-muted-foreground mb-1">{label}</p>
                        <p className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">{avg}%</p>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Draft Actions */}
            <div className="flex gap-4 pt-4 border-t border-border">
              <Button
                variant="outline"
                onClick={onSaveDraft}
                disabled={Object.keys(paValues).length === 0 && Object.keys(poValues).length === 0}
              >
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                </svg>
                Guardar Borrador
              </Button>

              <Button
                variant="outline"
                onClick={() => document.getElementById('load-draft-input')?.click()}
              >
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
                Cargar Borrador
              </Button>
              <input
                id="load-draft-input"
                type="file"
                accept="application/json,.json"
                onChange={onLoadDraft}
                className="hidden"
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

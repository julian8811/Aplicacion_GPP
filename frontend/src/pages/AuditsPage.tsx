import { useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useAudits,
  useCreateAudit,
  useUpdateAudit,
  useDeleteAudit,
  useAuditFindings,
  useCreateAuditFinding,
  useUpdateAuditFinding,
  useDeleteAuditFinding,
} from '@/hooks/useAudits'
import { useMatrices } from '@/hooks/useApi'
import { useCreateNonconformity } from '@/hooks/useNonconformities'
import {
  ClipboardCheck,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  CalendarDays,
  User,
  Link2,
  ArrowRight,
  ListChecks,
} from 'lucide-react'
import { cn, formatShortDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type {
  AuditFindingInput,
  AuditFindingRecord,
  AuditFindingSeverity,
  AuditFindingStatus,
  AuditFindingType,
  AuditInput,
  AuditRecord,
  AuditStatus,
} from '@/types'

const FALLBACK_PA_ASPECTS = ['PLANEACIÓN', 'ORGANIZACIÓN', 'DIRECCIÓN', 'CONTROL']
const FALLBACK_PO_ASPECTS = ['LOGÍSTICA DE COMPRAS', 'GESTIÓN DE PRODUCCIÓN', 'LOGÍSTICA EXTERNA']

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const TEXTAREA_CLASS =
  'min-h-[88px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const AUDIT_STATUS_META: Record<AuditStatus, { label: string; className: string; summaryClass: string }> = {
  planificada: { label: 'Planificada', className: 'border-colmayor-navy-200 bg-colmayor-navy-50 text-colmayor-navy-700', summaryClass: 'border-colmayor-navy-200 bg-colmayor-navy-50 text-colmayor-navy-800' },
  en_curso: { label: 'En curso', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]', summaryClass: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
  completada: { label: 'Completada', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800', summaryClass: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
}

const FINDING_TYPE_META: Record<AuditFindingType, { label: string; className: string }> = {
  conformidad: { label: 'Conformidad', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
  no_conformidad: { label: 'No conformidad', className: 'border-error/25 bg-error/10 text-error' },
  observacion: { label: 'Observación', className: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]' },
  oportunidad: { label: 'Oportunidad', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
}

const FINDING_SEVERITY_META: Record<AuditFindingSeverity, { label: string; className: string }> = {
  alta: { label: 'Severidad alta', className: 'border-error/25 bg-error/10 text-error' },
  media: { label: 'Severidad media', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
  baja: { label: 'Severidad baja', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
}

const FINDING_STATUS_META: Record<AuditFindingStatus, { label: string; className: string }> = {
  abierto: { label: 'Abierto', className: 'border-error/25 bg-error/10 text-error' },
  en_tratamiento: { label: 'En tratamiento', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
  cerrado: { label: 'Cerrado', className: 'border-border bg-secondary text-muted-foreground' },
}

interface AuditFormState {
  title: string
  scope: string
  criteria: string
  auditor: string
  auditee: string
  planned_date: string
  status: AuditStatus
  conclusion: string
}

const DEFAULT_AUDIT_FORM: AuditFormState = {
  title: '',
  scope: '',
  criteria: '',
  auditor: '',
  auditee: '',
  planned_date: '',
  status: 'planificada',
  conclusion: '',
}

function auditToForm(audit: AuditRecord): AuditFormState {
  return {
    title: audit.title || '',
    scope: audit.scope || '',
    criteria: audit.criteria || '',
    auditor: audit.auditor || '',
    auditee: audit.auditee || '',
    planned_date: audit.planned_date || '',
    status: audit.status || 'planificada',
    conclusion: audit.conclusion || '',
  }
}

interface FindingFormState {
  aspect: string
  finding_type: AuditFindingType
  severity: AuditFindingSeverity
  description: string
  evidence: string
  status: AuditFindingStatus
}

const DEFAULT_FINDING_FORM: FindingFormState = {
  aspect: '',
  finding_type: 'observacion',
  severity: 'media',
  description: '',
  evidence: '',
  status: 'abierto',
}

function findingToForm(finding: AuditFindingRecord): FindingFormState {
  return {
    aspect: finding.aspect || '',
    finding_type: finding.finding_type || 'observacion',
    severity: finding.severity || 'media',
    description: finding.description || '',
    evidence: finding.evidence || '',
    status: finding.status || 'abierto',
  }
}

function DeleteConfirmation({
  message,
  onConfirm,
  onCancel,
}: {
  message: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-error">Confirmar eliminación</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-4 break-words text-sm text-muted-foreground">{message}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={onConfirm}>
              Eliminar
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export function AuditsPage() {
  const { data: audits, isLoading } = useAudits()
  const { data: matrices } = useMatrices()
  const createAudit = useCreateAudit()
  const updateAudit = useUpdateAudit()
  const deleteAudit = useDeleteAudit()
  const createFinding = useCreateAuditFinding()
  const updateFinding = useUpdateAuditFinding()
  const deleteFinding = useDeleteAuditFinding()
  const createNonconformity = useCreateNonconformity()

  const [searchParams] = useSearchParams()
  const initialAudit = searchParams.get('audit')
  const [selectedId, setSelectedId] = useState<string | null>(initialAudit)

  const [auditFormOpen, setAuditFormOpen] = useState(false)
  const [editingAudit, setEditingAudit] = useState<AuditRecord | null>(null)
  const [auditForm, setAuditForm] = useState<AuditFormState>(DEFAULT_AUDIT_FORM)
  const [deleteAuditTarget, setDeleteAuditTarget] = useState<AuditRecord | null>(null)

  const [findingFormOpen, setFindingFormOpen] = useState(false)
  const [editingFinding, setEditingFinding] = useState<AuditFindingRecord | null>(null)
  const [findingForm, setFindingForm] = useState<FindingFormState>(DEFAULT_FINDING_FORM)
  const [deleteFindingTarget, setDeleteFindingTarget] = useState<AuditFindingRecord | null>(null)
  const [convertingId, setConvertingId] = useState<string | null>(null)

  const auditList = audits || []
  const effectiveSelectedId = useMemo(() => {
    if (selectedId && auditList.some((audit) => audit.id === selectedId)) return selectedId
    return auditList[0]?.id ?? null
  }, [auditList, selectedId])

  const selectedAudit = auditList.find((audit) => audit.id === effectiveSelectedId) || null

  const { data: findings, isLoading: findingsLoading } = useAuditFindings(effectiveSelectedId || undefined)

  const aspectOptions = useMemo(() => {
    const pa = matrices?.PA && Object.keys(matrices.PA).length > 0 ? Object.keys(matrices.PA) : FALLBACK_PA_ASPECTS
    const po = matrices?.PO && Object.keys(matrices.PO).length > 0 ? Object.keys(matrices.PO) : FALLBACK_PO_ASPECTS
    return [...pa, ...po]
  }, [matrices])

  const aspectSelectOptions = useMemo(() => {
    if (findingForm.aspect && !aspectOptions.includes(findingForm.aspect)) {
      return [findingForm.aspect, ...aspectOptions]
    }
    return aspectOptions
  }, [aspectOptions, findingForm.aspect])

  const auditSummary = useMemo(
    () => ({
      total: auditList.length,
      planificada: auditList.filter((audit) => audit.status === 'planificada').length,
      en_curso: auditList.filter((audit) => audit.status === 'en_curso').length,
      completada: auditList.filter((audit) => audit.status === 'completada').length,
    }),
    [auditList]
  )

  const openCreateAudit = () => {
    setEditingAudit(null)
    setAuditForm(DEFAULT_AUDIT_FORM)
    setAuditFormOpen(true)
  }

  const openEditAudit = (audit: AuditRecord) => {
    setEditingAudit(audit)
    setAuditForm(auditToForm(audit))
    setAuditFormOpen(true)
  }

  const closeAuditForm = () => {
    setAuditFormOpen(false)
    setEditingAudit(null)
  }

  const submitAudit = async (event: FormEvent) => {
    event.preventDefault()
    if (!auditForm.title.trim()) {
      toast.error('Por favor completa el título de la auditoría')
      return
    }
    const payload: AuditInput = {
      title: auditForm.title.trim(),
      scope: auditForm.scope.trim() || null,
      criteria: auditForm.criteria.trim() || null,
      auditor: auditForm.auditor.trim() || null,
      auditee: auditForm.auditee.trim() || null,
      planned_date: auditForm.planned_date || null,
      status: auditForm.status,
      conclusion: auditForm.conclusion.trim() || null,
    }
    try {
      if (editingAudit) {
        await updateAudit.mutateAsync({ id: editingAudit.id, ...payload })
      } else {
        const created = await createAudit.mutateAsync(payload)
        if (created?.id) setSelectedId(created.id)
      }
      closeAuditForm()
    } catch {
      toast.error('No se pudo guardar la auditoría')
    }
  }

  const confirmDeleteAudit = () => {
    if (deleteAuditTarget) {
      if (deleteAuditTarget.id === effectiveSelectedId) setSelectedId(null)
      deleteAudit.mutate(deleteAuditTarget.id)
      setDeleteAuditTarget(null)
    }
  }

  const openCreateFinding = () => {
    setEditingFinding(null)
    setFindingForm(DEFAULT_FINDING_FORM)
    setFindingFormOpen(true)
  }

  const openEditFinding = (finding: AuditFindingRecord) => {
    setEditingFinding(finding)
    setFindingForm(findingToForm(finding))
    setFindingFormOpen(true)
  }

  const closeFindingForm = () => {
    setFindingFormOpen(false)
    setEditingFinding(null)
  }

  const submitFinding = async (event: FormEvent) => {
    event.preventDefault()
    if (!effectiveSelectedId) return
    if (!findingForm.description.trim()) {
      toast.error('Por favor completa la descripción del hallazgo')
      return
    }
    const payload: Omit<AuditFindingInput, 'nonconformity_id'> = {
      aspect: findingForm.aspect || null,
      finding_type: findingForm.finding_type,
      severity: findingForm.severity,
      description: findingForm.description.trim(),
      evidence: findingForm.evidence.trim() || null,
      status: findingForm.status,
    }
    try {
      if (editingFinding) {
        await updateFinding.mutateAsync({ id: editingFinding.id, ...payload })
      } else {
        await createFinding.mutateAsync({ auditId: effectiveSelectedId, ...payload })
      }
      closeFindingForm()
    } catch {
      toast.error('No se pudo guardar el hallazgo')
    }
  }

  const confirmDeleteFinding = () => {
    if (deleteFindingTarget) {
      deleteFinding.mutate(deleteFindingTarget.id)
      setDeleteFindingTarget(null)
    }
  }

  const convertToNonconformity = async (finding: AuditFindingRecord) => {
    if (!effectiveSelectedId) return
    setConvertingId(finding.id)
    try {
      const rawDescription = (finding.description || '').trim()
      const title = rawDescription
        ? rawDescription.slice(0, 120).trim() || 'No conformidad derivada de auditoría'
        : 'No conformidad derivada de auditoría'
      const descriptionParts: string[] = []
      if (rawDescription) descriptionParts.push(rawDescription)
      const evidence = (finding.evidence || '').trim()
      if (evidence) descriptionParts.push(`Evidencia: ${evidence}`)
      const created = await createNonconformity.mutateAsync({
        title,
        description: descriptionParts.length > 0 ? descriptionParts.join('\n\n') : null,
        source: 'auditoria',
        severity: finding.severity,
        status: 'abierta',
        process_id: null,
        audit_id: effectiveSelectedId,
        root_cause_method: null,
        root_cause: null,
        five_whys: [],
        ishikawa_category: null,
        corrective_action: null,
        preventive_action: null,
        responsible: null,
        due_date: null,
        verification_date: null,
        effectiveness_check: null,
      })
      await updateFinding.mutateAsync({
        id: finding.id,
        nonconformity_id: created.id,
        status: 'en_tratamiento',
      })
    } catch {
      toast.error('No se pudo convertir el hallazgo en no conformidad')
    } finally {
      setConvertingId(null)
    }
  }

  const isSavingAudit = createAudit.isPending || updateAudit.isPending
  const isSavingFinding = createFinding.isPending || updateFinding.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando auditorías...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Auditorías Internas
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Planifica, ejecuta y da seguimiento a las auditorías internas del sistema de gestión.
          </p>
        </div>
        <Button onClick={openCreateAudit} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nueva auditoría
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Total</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{auditSummary.total}</p>
        </div>
        {(Object.keys(AUDIT_STATUS_META) as AuditStatus[]).map((status) => (
          <div key={status} className={cn('rounded-[18px] border p-5', AUDIT_STATUS_META[status].summaryClass)}>
            <p className="text-xs font-bold uppercase tracking-[0.1em]">{AUDIT_STATUS_META[status].label}</p>
            <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{auditSummary[status]}</p>
          </div>
        ))}
      </div>

      {auditList.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <ClipboardCheck className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has programado auditorías internas. Crea la primera para evaluar tu sistema de gestión.
            </p>
            <Button onClick={openCreateAudit} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primera auditoría
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Audits list */}
          <div className="space-y-4 xl:col-span-5">
            {auditList.map((audit) => {
              const statusMeta = AUDIT_STATUS_META[audit.status] || AUDIT_STATUS_META.planificada
              const isSelected = audit.id === effectiveSelectedId
              return (
                <Card
                  key={audit.id}
                  className={cn(
                    'mb-0 flex min-w-0 flex-col transition-shadow',
                    isSelected && 'ring-2 ring-colmayor-teal/60 ring-offset-2 ring-offset-background'
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', statusMeta.className)}>
                          {statusMeta.label}
                        </span>
                        {audit.planned_date && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatShortDate(audit.planned_date)}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 break-words text-base font-semibold leading-snug text-foreground">
                        {audit.title}
                      </h3>
                    </div>
                  </div>

                  {audit.scope && (
                    <p className="mt-2 break-words text-sm text-foreground/85">
                      <span className="font-semibold text-muted-foreground">Alcance:</span> {audit.scope}
                    </p>
                  )}
                  {audit.criteria && (
                    <p className="mt-1 break-words text-sm text-foreground/85">
                      <span className="font-semibold text-muted-foreground">Criterios:</span> {audit.criteria}
                    </p>
                  )}
                  {(audit.auditor || audit.auditee) && (
                    <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
                      <User className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="break-words">
                        {audit.auditor ? `Auditor: ${audit.auditor}` : ''}
                        {audit.auditor && audit.auditee ? ' · ' : ''}
                        {audit.auditee ? `Auditado: ${audit.auditee}` : ''}
                      </span>
                    </p>
                  )}
                  {audit.conclusion && (
                    <p className="mt-3 break-words rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] p-3 text-sm text-foreground/85">
                      {audit.conclusion}
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-3">
                    <Button
                      size="sm"
                      variant={isSelected ? 'default' : 'outline'}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedId(audit.id)}
                    >
                      <ListChecks className="mr-1 h-4 w-4" />
                      Hallazgos
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openEditAudit(audit)}>
                      <Pencil className="mr-1 h-4 w-4" />
                      Editar
                    </Button>
                    <button
                      type="button"
                      onClick={() => setDeleteAuditTarget(audit)}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                      title="Eliminar"
                      aria-label={`Eliminar ${audit.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </Card>
              )
            })}
          </div>

          {/* Findings panel */}
          <section className="rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-6 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-7">
            {selectedAudit ? (
              <>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold tracking-[-0.01em]">Hallazgos</h2>
                    <p className="mt-1 break-words text-sm text-muted-foreground">{selectedAudit.title}</p>
                  </div>
                  <Button size="sm" onClick={openCreateFinding} className="shrink-0">
                    <Plus className="mr-1 h-4 w-4" />
                    Agregar hallazgo
                  </Button>
                </div>

                {findingsLoading ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">Cargando hallazgos...</p>
                ) : !findings || findings.length === 0 ? (
                  <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-10 text-center">
                    <AlertCircle className="mb-3 h-9 w-9 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                      Esta auditoría aún no tiene hallazgos registrados.
                    </p>
                  </div>
                ) : (
                  <div className="mt-5 space-y-4">
                    {findings.map((finding) => {
                      const typeMeta = FINDING_TYPE_META[finding.finding_type] || FINDING_TYPE_META.observacion
                      const severityMeta = FINDING_SEVERITY_META[finding.severity] || FINDING_SEVERITY_META.media
                      const statusMeta = FINDING_STATUS_META[finding.status] || FINDING_STATUS_META.abierto
                      return (
                        <div
                          key={finding.id}
                          className="rounded-xl border border-colmayor-navy/[0.07] bg-[#F8FAF9] p-4"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', typeMeta.className)}>
                              {typeMeta.label}
                            </span>
                            <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', severityMeta.className)}>
                              {severityMeta.label}
                            </span>
                            <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', statusMeta.className)}>
                              {statusMeta.label}
                            </span>
                            {finding.aspect && (
                              <span className="text-xs font-semibold text-muted-foreground">{finding.aspect}</span>
                            )}
                          </div>

                          <p className="mt-2 break-words text-sm font-medium leading-relaxed text-foreground">
                            {finding.description}
                          </p>
                          {finding.evidence && (
                            <p className="mt-2 break-words text-sm text-muted-foreground">
                              <span className="font-semibold">Evidencia:</span> {finding.evidence}
                            </p>
                          )}

                          {finding.nonconformity_id && (
                            <div className="mt-3">
                              <Link
                                to="/nonconformities"
                                className="inline-flex items-center gap-1.5 rounded-full border border-colmayor-orange-200 bg-colmayor-orange-50 px-3 py-1 text-xs font-bold text-[#9A540E] hover:underline"
                              >
                                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                                No conformidad vinculada · Ver en No Conformidades
                              </Link>
                            </div>
                          )}

                          <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-3">
                            {!finding.nonconformity_id && (
                              <Button
                                size="sm"
                                variant="brand"
                                disabled={convertingId === finding.id}
                                onClick={() => convertToNonconformity(finding)}
                              >
                                <ArrowRight className="mr-1 h-4 w-4" />
                                {convertingId === finding.id ? 'Convirtiendo...' : 'Convertir en no conformidad'}
                              </Button>
                            )}
                            <Button size="sm" variant="outline" onClick={() => openEditFinding(finding)}>
                              <Pencil className="mr-1 h-4 w-4" />
                              Editar
                            </Button>
                            <button
                              type="button"
                              onClick={() => setDeleteFindingTarget(finding)}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                              title="Eliminar"
                              aria-label="Eliminar hallazgo"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            ) : (
              <div className="py-10 text-center text-sm text-muted-foreground">
                Selecciona una auditoría para ver sus hallazgos.
              </div>
            )}
          </section>
        </div>
      )}

      {/* Audit modal */}
      {auditFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-2xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>{editingAudit ? 'Editar auditoría' : 'Nueva auditoría'}</CardTitle>
              <button
                type="button"
                onClick={closeAuditForm}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={submitAudit} className="max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto px-6 py-5">
              <div>
                <label htmlFor="audit-title" className="mb-1 block text-sm font-medium">
                  Título *
                </label>
                <Input
                  id="audit-title"
                  value={auditForm.title}
                  onChange={(event) => setAuditForm((current) => ({ ...current, title: event.target.value }))}
                  placeholder="Ej: Auditoría interna de procesos operativos"
                  required
                />
              </div>
              <div>
                <label htmlFor="audit-scope" className="mb-1 block text-sm font-medium">
                  Alcance
                </label>
                <Input
                  id="audit-scope"
                  value={auditForm.scope}
                  onChange={(event) => setAuditForm((current) => ({ ...current, scope: event.target.value }))}
                  placeholder="Procesos o áreas incluidos"
                />
              </div>
              <div>
                <label htmlFor="audit-criteria" className="mb-1 block text-sm font-medium">
                  Criterios
                </label>
                <Input
                  id="audit-criteria"
                  value={auditForm.criteria}
                  onChange={(event) => setAuditForm((current) => ({ ...current, criteria: event.target.value }))}
                  placeholder="Norma o requisitos de referencia"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="audit-auditor" className="mb-1 block text-sm font-medium">
                    Auditor
                  </label>
                  <Input
                    id="audit-auditor"
                    value={auditForm.auditor}
                    onChange={(event) => setAuditForm((current) => ({ ...current, auditor: event.target.value }))}
                    placeholder="Nombre del auditor"
                  />
                </div>
                <div>
                  <label htmlFor="audit-auditee" className="mb-1 block text-sm font-medium">
                    Auditado
                  </label>
                  <Input
                    id="audit-auditee"
                    value={auditForm.auditee}
                    onChange={(event) => setAuditForm((current) => ({ ...current, auditee: event.target.value }))}
                    placeholder="Área o responsable auditado"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="audit-date" className="mb-1 block text-sm font-medium">
                    Fecha planificada
                  </label>
                  <Input
                    id="audit-date"
                    type="date"
                    value={auditForm.planned_date}
                    onChange={(event) => setAuditForm((current) => ({ ...current, planned_date: event.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="audit-status" className="mb-1 block text-sm font-medium">
                    Estado
                  </label>
                  <select
                    id="audit-status"
                    value={auditForm.status}
                    onChange={(event) => setAuditForm((current) => ({ ...current, status: event.target.value as AuditStatus }))}
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(AUDIT_STATUS_META) as AuditStatus[]).map((status) => (
                      <option key={status} value={status}>
                        {AUDIT_STATUS_META[status].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="audit-conclusion" className="mb-1 block text-sm font-medium">
                  Conclusión
                </label>
                <textarea
                  id="audit-conclusion"
                  value={auditForm.conclusion}
                  onChange={(event) => setAuditForm((current) => ({ ...current, conclusion: event.target.value }))}
                  placeholder="Conclusión general de la auditoría..."
                  className={TEXTAREA_CLASS}
                />
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeAuditForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSavingAudit}>
                  {isSavingAudit ? 'Guardando...' : editingAudit ? 'Guardar cambios' : 'Crear auditoría'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Finding modal */}
      {findingFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-2xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>{editingFinding ? 'Editar hallazgo' : 'Nuevo hallazgo'}</CardTitle>
              <button
                type="button"
                onClick={closeFindingForm}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={submitFinding} className="max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto px-6 py-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="finding-aspect" className="mb-1 block text-sm font-medium">
                    Aspecto
                  </label>
                  <select
                    id="finding-aspect"
                    value={findingForm.aspect}
                    onChange={(event) => setFindingForm((current) => ({ ...current, aspect: event.target.value }))}
                    className={SELECT_CLASS}
                  >
                    <option value="">Sin aspecto</option>
                    {aspectSelectOptions.map((aspect) => (
                      <option key={aspect} value={aspect}>
                        {aspect}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="finding-type" className="mb-1 block text-sm font-medium">
                    Tipo de hallazgo
                  </label>
                  <select
                    id="finding-type"
                    value={findingForm.finding_type}
                    onChange={(event) =>
                      setFindingForm((current) => ({ ...current, finding_type: event.target.value as AuditFindingType }))
                    }
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(FINDING_TYPE_META) as AuditFindingType[]).map((type) => (
                      <option key={type} value={type}>
                        {FINDING_TYPE_META[type].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="finding-severity" className="mb-1 block text-sm font-medium">
                    Severidad
                  </label>
                  <select
                    id="finding-severity"
                    value={findingForm.severity}
                    onChange={(event) =>
                      setFindingForm((current) => ({ ...current, severity: event.target.value as AuditFindingSeverity }))
                    }
                    className={SELECT_CLASS}
                  >
                    <option value="alta">Alta</option>
                    <option value="media">Media</option>
                    <option value="baja">Baja</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="finding-status" className="mb-1 block text-sm font-medium">
                    Estado
                  </label>
                  <select
                    id="finding-status"
                    value={findingForm.status}
                    onChange={(event) =>
                      setFindingForm((current) => ({ ...current, status: event.target.value as AuditFindingStatus }))
                    }
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(FINDING_STATUS_META) as AuditFindingStatus[]).map((status) => (
                      <option key={status} value={status}>
                        {FINDING_STATUS_META[status].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="finding-description" className="mb-1 block text-sm font-medium">
                  Descripción *
                </label>
                <textarea
                  id="finding-description"
                  value={findingForm.description}
                  onChange={(event) => setFindingForm((current) => ({ ...current, description: event.target.value }))}
                  placeholder="Describe el hallazgo identificado..."
                  className={TEXTAREA_CLASS}
                  required
                />
              </div>
              <div>
                <label htmlFor="finding-evidence" className="mb-1 block text-sm font-medium">
                  Evidencia
                </label>
                <textarea
                  id="finding-evidence"
                  value={findingForm.evidence}
                  onChange={(event) => setFindingForm((current) => ({ ...current, evidence: event.target.value }))}
                  placeholder="Registros, documentos o entrevistas que soportan el hallazgo..."
                  className={TEXTAREA_CLASS}
                />
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeFindingForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSavingFinding}>
                  {isSavingFinding ? 'Guardando...' : editingFinding ? 'Guardar cambios' : 'Agregar hallazgo'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteAuditTarget && (
        <DeleteConfirmation
          message={`¿Eliminar la auditoría ${deleteAuditTarget.title}? Sus hallazgos también se eliminarán. Esta acción no se puede deshacer.`}
          onConfirm={confirmDeleteAudit}
          onCancel={() => setDeleteAuditTarget(null)}
        />
      )}

      {deleteFindingTarget && (
        <DeleteConfirmation
          message="¿Eliminar este hallazgo? Esta acción no se puede deshacer."
          onConfirm={confirmDeleteFinding}
          onCancel={() => setDeleteFindingTarget(null)}
        />
      )}
    </div>
  )
}

import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useDocuments,
  useCreateDocument,
  useUpdateDocument,
  useDeleteDocument,
  useNewDocumentVersion,
  useDocumentAcknowledgments,
  useCreateDocumentAcknowledgment,
  useDeleteDocumentAcknowledgment,
} from '@/hooks/useDocuments'
import { useProcesses } from '@/hooks/useProcesses'
import { useUpload } from '@/hooks/useUpload'
import {
  FileText,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  FilePlus2,
  CheckCircle2,
  CalendarDays,
  Network,
  User,
  Users,
  Mail,
  ExternalLink,
  Upload,
} from 'lucide-react'
import { cn, formatDate, formatShortDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import { toStorageRef } from '@/lib/storage'
import { StorageFileLink } from '@/components/shared/StorageFileLink'
import type {
  DocumentInput,
  DocumentRecord,
  DocumentStatus,
  DocumentType,
  ProcessRecord,
} from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const TEXTAREA_CLASS =
  'min-h-[88px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const UPLOAD_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.docx,.doc,.csv,.txt'

function extractUploadError(error: unknown): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const detail = (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail
    if (typeof detail === 'string' && detail) return detail
  }
  if (error instanceof Error && error.message) return error.message
  return 'No se pudo subir el archivo'
}

const DOC_TYPE_LABELS: Record<DocumentType, string> = {
  procedimiento: 'Procedimiento',
  politica: 'Política',
  formato: 'Formato',
  registro: 'Registro',
  instructivo: 'Instructivo',
}

const STATUS_META: Record<DocumentStatus, { label: string; className: string; summaryClass: string }> = {
  borrador: { label: 'Borrador', className: 'border-border bg-secondary text-muted-foreground', summaryClass: 'border-border bg-secondary text-foreground' },
  en_revision: { label: 'En revisión', className: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]', summaryClass: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]' },
  vigente: { label: 'Vigente', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800', summaryClass: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
  obsoleto: { label: 'Obsoleto', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]', summaryClass: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
}

interface DocumentFormState {
  code: string
  title: string
  doc_type: DocumentType
  aspect: string
  process_id: string
  version: string
  status: DocumentStatus
  description: string
  content: string
  file_url: string
  approved_by: string
  review_date: string
}

const DEFAULT_FORM: DocumentFormState = {
  code: '',
  title: '',
  doc_type: 'procedimiento',
  aspect: '',
  process_id: '',
  version: '1.0',
  status: 'borrador',
  description: '',
  content: '',
  file_url: '',
  approved_by: '',
  review_date: '',
}

function toFormState(doc: DocumentRecord): DocumentFormState {
  return {
    code: doc.code || '',
    title: doc.title || '',
    doc_type: doc.doc_type || 'procedimiento',
    aspect: doc.aspect || '',
    process_id: doc.process_id || '',
    version: doc.version || '1.0',
    status: doc.status || 'borrador',
    description: doc.description || '',
    content: doc.content || '',
    file_url: doc.file_url || '',
    approved_by: doc.approved_by || '',
    review_date: doc.review_date || '',
  }
}

function DeleteConfirmation({
  name,
  onConfirm,
  onCancel,
}: {
  name: string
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
          <p className="mb-4 break-words text-sm text-muted-foreground">
            ¿Eliminar el documento <span className="font-semibold text-foreground">{name}</span>? Esta
            acción no se puede deshacer.
          </p>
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

function AcknowledgmentsModal({
  document,
  onClose,
}: {
  document: DocumentRecord
  onClose: () => void
}) {
  const { data: acknowledgments, isLoading, isError } = useDocumentAcknowledgments(document.id)
  const createAcknowledgment = useCreateDocumentAcknowledgment()
  const deleteAcknowledgment = useDeleteDocumentAcknowledgment()
  const [readerName, setReaderName] = useState('')
  const [readerEmail, setReaderEmail] = useState('')
  const [notes, setNotes] = useState('')

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!readerName.trim()) {
      toast.error('El nombre del lector es obligatorio')
      return
    }
    try {
      await createAcknowledgment.mutateAsync({
        documentId: document.id,
        reader_name: readerName.trim(),
        reader_email: readerEmail.trim() || null,
        notes: notes.trim() || null,
      })
      setReaderName('')
      setReaderEmail('')
      setNotes('')
    } catch {
      toast.error('No se pudo registrar el acuse')
    }
  }

  const list = acknowledgments || []

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Acuses de lectura"
    >
      <div className="my-auto w-full max-w-2xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
        <div className="flex items-start justify-between gap-3 border-b border-border/70 px-6 py-4">
          <div className="min-w-0">
            <CardTitle>Acuses de lectura</CardTitle>
            <p className="mt-1 break-words text-sm text-muted-foreground">
              {document.code} · {document.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="Cerrar acuses"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[calc(100dvh-10rem)] space-y-5 overflow-y-auto px-6 py-5">
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Cargando acuses...</p>
          ) : isError ? (
            <p className="text-sm text-error">No se pudieron cargar los acuses de lectura.</p>
          ) : list.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-secondary/40 px-4 py-6 text-center">
              <p className="text-sm text-muted-foreground">Sin acuses registrados</p>
            </div>
          ) : (
            <div className="space-y-3">
              {list.map((ack) => (
                <div
                  key={ack.id}
                  className="flex flex-col gap-2 rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] px-4 py-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold text-foreground">{ack.reader_name}</p>
                    <p className="mt-1 flex items-start gap-1.5 break-all text-sm text-muted-foreground">
                      <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{ack.reader_email || 'Sin correo'}</span>
                    </p>
                    <p className="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
                      <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{formatDate(ack.acknowledged_at)}</span>
                    </p>
                    {ack.notes && (
                      <p className="mt-2 break-words text-sm leading-relaxed text-foreground/85">{ack.notes}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteAcknowledgment.mutate({ documentId: document.id, id: ack.id })}
                    disabled={deleteAcknowledgment.isPending}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center self-end rounded-md text-error transition-colors hover:bg-error/10 disabled:opacity-50 sm:self-start"
                    title="Eliminar acuse"
                    aria-label={`Eliminar acuse de ${ack.reader_name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-colmayor-navy/[0.06] bg-white p-4">
            <h4 className="text-sm font-semibold text-foreground">Registrar acuse</h4>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ack-reader-name" className="mb-1 block text-sm font-medium">
                  Nombre del lector *
                </label>
                <Input
                  id="ack-reader-name"
                  value={readerName}
                  onChange={(event) => setReaderName(event.target.value)}
                  placeholder="Ej: María Fernanda Gómez"
                  required
                />
              </div>
              <div>
                <label htmlFor="ack-reader-email" className="mb-1 block text-sm font-medium">
                  Correo electrónico
                </label>
                <Input
                  id="ack-reader-email"
                  type="email"
                  value={readerEmail}
                  onChange={(event) => setReaderEmail(event.target.value)}
                  placeholder="nombre@correo.com"
                />
              </div>
            </div>
            <div>
              <label htmlFor="ack-notes" className="mb-1 block text-sm font-medium">
                Notas
              </label>
              <textarea
                id="ack-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Observaciones sobre la lectura del documento..."
                className={TEXTAREA_CLASS}
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={createAcknowledgment.isPending}>
                {createAcknowledgment.isPending ? 'Registrando...' : 'Registrar acuse'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}

export function DocumentsPage() {
  const { data: documents, isLoading } = useDocuments()
  const { data: processes } = useProcesses()
  const createDocument = useCreateDocument()
  const updateDocument = useUpdateDocument()
  const deleteDocument = useDeleteDocument()
  const newVersion = useNewDocumentVersion()
  const uploadFile = useUpload()

  const [typeFilter, setTypeFilter] = useState<'all' | DocumentType>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | DocumentStatus>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<DocumentRecord | null>(null)
  const [form, setForm] = useState<DocumentFormState>(DEFAULT_FORM)
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null)
  const [ackDocument, setAckDocument] = useState<DocumentRecord | null>(null)

  const allDocs = documents || []
  const processList: ProcessRecord[] = processes || []
  const processName = useMemo(() => {
    const map = new Map<string, string>()
    for (const process of processList) map.set(process.id, process.name)
    return map
  }, [processList])

  const filtered = useMemo(
    () =>
      allDocs.filter(
        (doc) =>
          (typeFilter === 'all' || doc.doc_type === typeFilter) &&
          (statusFilter === 'all' || doc.status === statusFilter)
      ),
    [allDocs, typeFilter, statusFilter]
  )

  const statusCounts = useMemo(() => {
    const counts: Record<DocumentStatus, number> = { borrador: 0, en_revision: 0, vigente: 0, obsoleto: 0 }
    for (const doc of allDocs) counts[doc.status] = (counts[doc.status] || 0) + 1
    return counts
  }, [allDocs])

  const openCreate = () => {
    setEditing(null)
    setForm(DEFAULT_FORM)
    setFormOpen(true)
  }

  const openEdit = (doc: DocumentRecord) => {
    setEditing(doc)
    setForm(toFormState(doc))
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.code.trim() || !form.title.trim() || !form.version.trim()) {
      toast.error('Por favor completa el código, el título y la versión del documento')
      return
    }
    const payload: DocumentInput = {
      code: form.code.trim(),
      title: form.title.trim(),
      doc_type: form.doc_type,
      aspect: form.aspect.trim() || null,
      process_id: form.process_id || null,
      version: form.version.trim(),
      status: form.status,
      description: form.description.trim() || null,
      content: form.content.trim() || null,
      file_url: form.file_url.trim() || null,
      approved_by: form.approved_by.trim() || null,
      review_date: form.review_date || null,
    }
    try {
      if (editing) {
        await updateDocument.mutateAsync({ id: editing.id, ...payload })
      } else {
        await createDocument.mutateAsync(payload)
      }
      closeForm()
    } catch {
      toast.error('No se pudo guardar el documento')
    }
  }

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const response = await uploadFile.mutateAsync({ file, folder: 'documents' })
      if (!response.path) throw new Error('Upload path missing')
      setForm((current) => ({ ...current, file_url: toStorageRef(response.path) }))
      toast.success('Archivo subido. Se guardó como referencia privada.')
    } catch (error) {
      toast.error(extractUploadError(error))
    }
  }

  const approveDocument = (doc: DocumentRecord) => {
    updateDocument.mutate({ id: doc.id, status: 'vigente' })
  }

  const requestNewVersion = (doc: DocumentRecord) => {
    newVersion.mutate(doc.id)
  }

  const confirmDelete = () => {
    if (deleteTarget) {
      deleteDocument.mutate(deleteTarget.id)
      setDeleteTarget(null)
    }
  }

  const isSaving = createDocument.isPending || updateDocument.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando documentos...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Documentos
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Controla la información documentada del sistema de gestión: versiones, aprobación y vigencia.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nuevo documento
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Total</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{allDocs.length}</p>
        </div>
        {(Object.keys(STATUS_META) as DocumentStatus[]).map((status) => (
          <div key={status} className={cn('rounded-[18px] border p-5', STATUS_META[status].summaryClass)}>
            <p className="text-xs font-bold uppercase tracking-[0.1em]">{STATUS_META[status].label}</p>
            <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{statusCounts[status]}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-4 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
        <div className="min-w-[180px] flex-1">
          <label htmlFor="doc-type-filter" className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Tipo
          </label>
          <select
            id="doc-type-filter"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as 'all' | DocumentType)}
            className={SELECT_CLASS}
          >
            <option value="all">Todos los tipos</option>
            {(Object.keys(DOC_TYPE_LABELS) as DocumentType[]).map((type) => (
              <option key={type} value={type}>
                {DOC_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[180px] flex-1">
          <label htmlFor="doc-status-filter" className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Estado
          </label>
          <select
            id="doc-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'all' | DocumentStatus)}
            className={SELECT_CLASS}
          >
            <option value="all">Todos los estados</option>
            {(Object.keys(STATUS_META) as DocumentStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </div>
        <div className="pb-2 text-sm text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? 'documento' : 'documentos'}
        </div>
      </div>

      {/* List */}
      {allDocs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <FileText className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has registrado documentos. Crea el primer documento para iniciar el control documental.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primer documento
            </Button>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">No hay documentos que coincidan con los filtros.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filtered.map((doc) => {
            const statusMeta = STATUS_META[doc.status] || STATUS_META.borrador
            const linkedProcess = doc.process_id ? processName.get(doc.process_id) : undefined
            return (
              <Card key={doc.id} className="mb-0 min-w-0">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-md bg-colmayor-navy px-2.5 py-1 text-xs font-bold tracking-wide text-white">
                        {doc.code}
                      </span>
                      <span className="inline-flex items-center rounded-md border border-border bg-secondary px-2 py-1 text-xs font-bold text-foreground">
                        v{doc.version}
                      </span>
                      <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', statusMeta.className)}>
                        {statusMeta.label}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-border bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                        {DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}
                      </span>
                    </div>
                    <h3 className="mt-2 break-words text-base font-semibold leading-snug text-foreground">
                      {doc.title}
                    </h3>
                    {doc.description && (
                      <p className="mt-2 break-words text-sm leading-relaxed text-foreground/85">{doc.description}</p>
                    )}
                    <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm text-muted-foreground sm:grid-cols-2 xl:grid-cols-3">
                      <p className="break-words">
                        <span className="font-semibold text-foreground/80">Aspecto:</span> {doc.aspect || 'Sin aspecto'}
                      </p>
                      <p className="flex items-start gap-1.5">
                        <Network className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="break-words">{linkedProcess || 'Sin proceso'}</span>
                      </p>
                      <p className="flex items-start gap-1.5">
                        <User className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="break-words">Aprobado por: {doc.approved_by || '—'}</span>
                      </p>
                      <p className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {doc.approved_at ? `Aprobado el ${formatDate(doc.approved_at)}` : 'Sin aprobación'}
                        </span>
                      </p>
                      <p className="flex items-start gap-1.5">
                        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Revisión: {doc.review_date ? formatShortDate(doc.review_date) : 'Sin fecha'}
                        </span>
                      </p>
                      {doc.file_url && (
                        <p className="flex items-start gap-1.5">
                          <ExternalLink className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <StorageFileLink
                            href={doc.file_url}
                            className="break-all font-semibold text-colmayor-teal-700 hover:underline"
                          />
                        </p>
                      )}
                      <p className="flex items-start gap-1.5">
                        <Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Acuses: {doc.acknowledgments_count ?? 0}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:w-[230px] lg:shrink-0 lg:flex-col lg:items-stretch">
                    {doc.status !== 'vigente' && (
                      <Button
                        size="sm"
                        variant="brand"
                        disabled={updateDocument.isPending}
                        onClick={() => approveDocument(doc)}
                      >
                        <CheckCircle2 className="mr-1 h-4 w-4" />
                        Aprobar
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={newVersion.isPending}
                      onClick={() => requestNewVersion(doc)}
                    >
                      <FilePlus2 className="mr-1 h-4 w-4" />
                      Nueva versión
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setAckDocument(doc)}>
                      <Users className="mr-1 h-4 w-4" />
                      Ver acuses
                    </Button>
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => openEdit(doc)} className="flex-1">
                        <Pencil className="mr-1 h-4 w-4" />
                        Editar
                      </Button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(doc)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                        title="Eliminar"
                        aria-label={`Eliminar ${doc.code} ${doc.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-2xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>{editing ? 'Editar documento' : 'Nuevo documento'}</CardTitle>
              <button
                type="button"
                onClick={closeForm}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto px-6 py-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="doc-code" className="mb-1 block text-sm font-medium">
                    Código *
                  </label>
                  <Input
                    id="doc-code"
                    value={form.code}
                    onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))}
                    placeholder="Ej: PROC-PROD-01"
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="doc-title" className="mb-1 block text-sm font-medium">
                    Título *
                  </label>
                  <Input
                    id="doc-title"
                    value={form.title}
                    onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                    placeholder="Ej: Procedimiento de control de producción"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="doc-type" className="mb-1 block text-sm font-medium">
                    Tipo *
                  </label>
                  <select
                    id="doc-type"
                    value={form.doc_type}
                    onChange={(event) => setForm((current) => ({ ...current, doc_type: event.target.value as DocumentType }))}
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(DOC_TYPE_LABELS) as DocumentType[]).map((type) => (
                      <option key={type} value={type}>
                        {DOC_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="doc-version" className="mb-1 block text-sm font-medium">
                    Versión *
                  </label>
                  <Input
                    id="doc-version"
                    value={form.version}
                    onChange={(event) => setForm((current) => ({ ...current, version: event.target.value }))}
                    placeholder="1.0"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="doc-status" className="mb-1 block text-sm font-medium">
                    Estado
                  </label>
                  <select
                    id="doc-status"
                    value={form.status}
                    onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as DocumentStatus }))}
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(STATUS_META) as DocumentStatus[]).map((status) => (
                      <option key={status} value={status}>
                        {STATUS_META[status].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="doc-aspect" className="mb-1 block text-sm font-medium">
                    Aspecto
                  </label>
                  <Input
                    id="doc-aspect"
                    value={form.aspect}
                    onChange={(event) => setForm((current) => ({ ...current, aspect: event.target.value }))}
                    placeholder="Ej: GESTIÓN DE PRODUCCIÓN"
                  />
                </div>
                <div>
                  <label htmlFor="doc-process" className="mb-1 block text-sm font-medium">
                    Proceso asociado
                  </label>
                  <select
                    id="doc-process"
                    value={form.process_id}
                    onChange={(event) => setForm((current) => ({ ...current, process_id: event.target.value }))}
                    className={SELECT_CLASS}
                  >
                    <option value="">Sin proceso</option>
                    {processList.map((process) => (
                      <option key={process.id} value={process.id}>
                        {process.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="doc-description" className="mb-1 block text-sm font-medium">
                  Descripción
                </label>
                <textarea
                  id="doc-description"
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  placeholder="Objeto y alcance del documento..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div>
                <label htmlFor="doc-content" className="mb-1 block text-sm font-medium">
                  Contenido
                </label>
                <textarea
                  id="doc-content"
                  value={form.content}
                  onChange={(event) => setForm((current) => ({ ...current, content: event.target.value }))}
                  placeholder="Contenido o resumen del documento..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div>
                <label htmlFor="doc-file-url" className="mb-1 block text-sm font-medium">
                  Enlace al archivo
                </label>
                <Input
                  id="doc-file-url"
                  value={form.file_url}
                  onChange={(event) => setForm((current) => ({ ...current, file_url: event.target.value }))}
                  placeholder="https://..."
                />
              </div>

              <div>
                <label htmlFor="doc-file-upload" className="mb-1 block text-sm font-medium">
                  Subir archivo
                </label>
                <Input
                  id="doc-file-upload"
                  type="file"
                  accept={UPLOAD_ACCEPT}
                  onChange={handleFileUpload}
                  disabled={uploadFile.isPending}
                  className="file:mr-3 file:cursor-pointer file:rounded-md file:bg-colmayor-navy file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                />
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {uploadFile.isPending
                    ? 'Subiendo archivo...'
                    : 'PDF, imagen, hoja de cálculo, documento o texto. Máximo 5 MB.'}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="doc-approved-by" className="mb-1 block text-sm font-medium">
                    Aprobado por
                  </label>
                  <Input
                    id="doc-approved-by"
                    value={form.approved_by}
                    onChange={(event) => setForm((current) => ({ ...current, approved_by: event.target.value }))}
                    placeholder="Nombre o cargo"
                  />
                </div>
                <div>
                  <label htmlFor="doc-review-date" className="mb-1 block text-sm font-medium">
                    Fecha de revisión
                  </label>
                  <Input
                    id="doc-review-date"
                    type="date"
                    value={form.review_date}
                    onChange={(event) => setForm((current) => ({ ...current, review_date: event.target.value }))}
                  />
                </div>
              </div>

              {editing?.approved_at && (
                <p className="rounded-lg border border-colmayor-teal-200 bg-colmayor-teal-50 px-3 py-2 text-xs text-colmayor-teal-800">
                  Aprobado el {formatDate(editing.approved_at)} (fecha gestionada automáticamente).
                </p>
              )}
              {form.status === 'vigente' && (
                <p className="rounded-lg border border-colmayor-teal-200 bg-colmayor-teal-50 px-3 py-2 text-xs text-colmayor-teal-800">
                  Al guardar como «Vigente» se registra la fecha de aprobación y las demás versiones del
                  mismo código pasan a «Obsoleto».
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear documento'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <DeleteConfirmation
          name={`${deleteTarget.code} · ${deleteTarget.title}`}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {ackDocument && (
        <AcknowledgmentsModal document={ackDocument} onClose={() => setAckDocument(null)} />
      )}
    </div>
  )
}

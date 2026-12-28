import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type {
  DocumentAcknowledgment,
  DocumentAcknowledgmentInput,
  DocumentInput,
  DocumentRecord,
} from '@/types'

export function useDocuments() {
  return useQuery({
    queryKey: ['documents'],
    queryFn: async () => {
      const response = await api.get('/documents')
      return response.data as DocumentRecord[]
    },
  })
}

export function useCreateDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: Partial<DocumentInput>) => {
      const response = await api.post('/documents', data)
      return response.data as DocumentRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      toast.success('Documento creado correctamente')
    },
  })
}

export function useUpdateDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<DocumentInput>) => {
      const response = await api.put(`/documents/${id}`, data)
      return response.data as DocumentRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      toast.success('Documento actualizado')
    },
  })
}

export function useDeleteDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/documents/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['document-acknowledgments'] })
      toast.success('Documento eliminado')
    },
  })
}

export function useNewDocumentVersion() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post(`/documents/${id}/new-version`)
      return response.data as DocumentRecord
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      toast.success(`Nueva versión ${created.version} creada`)
    },
  })
}

export function useDocumentAcknowledgments(documentId?: string | null) {
  return useQuery({
    queryKey: ['document-acknowledgments', documentId],
    queryFn: async () => {
      const response = await api.get(`/documents/${documentId}/acknowledgments`)
      return response.data as DocumentAcknowledgment[]
    },
    enabled: !!documentId,
  })
}

export function useCreateDocumentAcknowledgment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      documentId,
      ...data
    }: { documentId: string } & DocumentAcknowledgmentInput) => {
      const response = await api.post(`/documents/${documentId}/acknowledgments`, data)
      return response.data as DocumentAcknowledgment
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['document-acknowledgments', variables.documentId] })
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      toast.success('Acuse registrado correctamente')
    },
  })
}

export function useDeleteDocumentAcknowledgment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }: { documentId: string; id: string }) => {
      await api.delete(`/document-acknowledgments/${id}`)
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['document-acknowledgments', variables.documentId] })
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      toast.success('Acuse eliminado')
    },
  })
}

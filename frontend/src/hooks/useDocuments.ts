import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type { DocumentInput, DocumentRecord } from '@/types'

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

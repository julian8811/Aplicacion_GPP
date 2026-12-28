import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type { NonconformityInput, NonconformityRecord } from '@/types'

export function useNonconformities() {
  return useQuery({
    queryKey: ['nonconformities'],
    queryFn: async () => {
      const response = await api.get('/nonconformities')
      return response.data as NonconformityRecord[]
    },
  })
}

export function useCreateNonconformity() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: Partial<NonconformityInput>) => {
      const response = await api.post('/nonconformities', data)
      return response.data as NonconformityRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['nonconformities'] })
      queryClient.invalidateQueries({ queryKey: ['audits'] })
      queryClient.invalidateQueries({ queryKey: ['audit-findings'] })
      toast.success('No conformidad creada correctamente')
    },
  })
}

export function useUpdateNonconformity() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<NonconformityInput>) => {
      const response = await api.put(`/nonconformities/${id}`, data)
      return response.data as NonconformityRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['nonconformities'] })
      toast.success('No conformidad actualizada')
    },
  })
}

export function useDeleteNonconformity() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/nonconformities/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['nonconformities'] })
      queryClient.invalidateQueries({ queryKey: ['audits'] })
      queryClient.invalidateQueries({ queryKey: ['audit-findings'] })
      toast.success('No conformidad eliminada')
    },
  })
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type { RiskInput, RiskRecord } from '@/types'

export function useRisks() {
  return useQuery({
    queryKey: ['risks'],
    queryFn: async () => {
      const response = await api.get('/risks')
      return response.data as RiskRecord[]
    },
  })
}

export function useCreateRisk() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: RiskInput) => {
      const response = await api.post('/risks', data)
      return response.data as RiskRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['risks'] })
      toast.success('Riesgo creado correctamente')
    },
  })
}

export function useUpdateRisk() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<RiskInput>) => {
      const response = await api.put(`/risks/${id}`, data)
      return response.data as RiskRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['risks'] })
      toast.success('Riesgo actualizado')
    },
  })
}

export function useDeleteRisk() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/risks/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['risks'] })
      toast.success('Riesgo eliminado')
    },
  })
}

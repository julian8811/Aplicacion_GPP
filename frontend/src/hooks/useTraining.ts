import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type { TrainingInput, TrainingRecord } from '@/types'

export function useTraining() {
  return useQuery({
    queryKey: ['training'],
    queryFn: async () => {
      const response = await api.get('/training')
      return response.data as TrainingRecord[]
    },
  })
}

export function useCreateTraining() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: TrainingInput) => {
      const response = await api.post('/training', data)
      return response.data as TrainingRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['training'] })
      toast.success('Registro de formación creado correctamente')
    },
  })
}

export function useUpdateTraining() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<TrainingInput>) => {
      const response = await api.put(`/training/${id}`, data)
      return response.data as TrainingRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['training'] })
      toast.success('Registro de formación actualizado')
    },
  })
}

export function useDeleteTraining() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/training/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['training'] })
      toast.success('Registro de formación eliminado')
    },
  })
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type { ProcessInput, ProcessRecord } from '@/types'

export function useProcesses() {
  return useQuery({
    queryKey: ['processes'],
    queryFn: async () => {
      const response = await api.get('/processes')
      return response.data as ProcessRecord[]
    },
  })
}

export function useCreateProcess() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: ProcessInput) => {
      const response = await api.post('/processes', data)
      return response.data as ProcessRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['processes'] })
      toast.success('Proceso creado correctamente')
    },
  })
}

export function useUpdateProcess() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<ProcessInput>) => {
      const response = await api.put(`/processes/${id}`, data)
      return response.data as ProcessRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['processes'] })
      toast.success('Proceso actualizado')
    },
  })
}

export function useDeleteProcess() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/processes/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['processes'] })
      toast.success('Proceso eliminado')
    },
  })
}

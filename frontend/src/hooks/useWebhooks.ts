import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type {
  Webhook,
  WebhookDelivery,
  WebhookInput,
  WebhookTestResponse,
} from '@/types'

export function useWebhooks() {
  return useQuery({
    queryKey: ['webhooks'],
    queryFn: async () => {
      const response = await api.get('/webhooks')
      return response.data as Webhook[]
    },
    // Deliveries counts also change from dispatched domain events outside this page.
    staleTime: 0,
    refetchOnMount: 'always',
  })
}

export function useCreateWebhook() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: WebhookInput) => {
      const response = await api.post('/webhooks', data)
      return response.data as Webhook
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['webhooks'] })
      toast.success('Webhook creado correctamente')
    },
  })
}

export function useUpdateWebhook() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<WebhookInput>) => {
      const response = await api.put(`/webhooks/${id}`, data)
      return response.data as Webhook
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['webhooks'] })
      toast.success('Webhook actualizado')
    },
  })
}

export function useDeleteWebhook() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/webhooks/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['webhooks'] })
      queryClient.invalidateQueries({ queryKey: ['webhook-deliveries'] })
      toast.success('Webhook eliminado')
    },
  })
}

export function useTestWebhook() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post(`/webhooks/${id}/test`)
      return response.data as WebhookTestResponse
    },
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ['webhooks'] })
      queryClient.invalidateQueries({ queryKey: ['webhook-deliveries', id] })
    },
  })
}

export function useWebhookDeliveries(id: string | null | undefined) {
  return useQuery({
    queryKey: ['webhook-deliveries', id],
    queryFn: async () => {
      const response = await api.get(`/webhooks/${id}/deliveries`)
      return response.data as WebhookDelivery[]
    },
    enabled: !!id,
    staleTime: 0,
    refetchOnMount: 'always',
  })
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type {
  PublicLink,
  PublicLinkInfo,
  PublicLinkInput,
  PublicSubmitPayload,
  PublicSubmitResult,
} from '@/types'

export function useLinks() {
  return useQuery({
    queryKey: ['links'],
    queryFn: async () => {
      const response = await api.get('/links')
      return response.data as PublicLink[]
    },
  })
}

export function useCreateLink() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: PublicLinkInput) => {
      const response = await api.post('/links', data)
      return response.data as PublicLink
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['links'] })
      toast.success('Enlace creado correctamente')
    },
  })
}

export function useUpdateLink() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<PublicLinkInput>) => {
      const response = await api.put(`/links/${id}`, data)
      return response.data as PublicLink
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['links'] })
      toast.success('Enlace actualizado')
    },
  })
}

export function useDeleteLink() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/links/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['links'] })
      queryClient.invalidateQueries({ queryKey: ['evaluations'] })
      toast.success('Enlace eliminado')
    },
  })
}

export function useRegenerateLink() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post(`/links/${id}/regenerate`)
      return response.data as PublicLink
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['links'] })
      toast.success('Token regenerado. El enlace anterior ya no es válido.')
    },
  })
}

// Public endpoints: no auth required. In guest mode the api interceptor routes
// these calls to the local guest adapter (including ?mode=guest loads).
export function usePublicLink(token: string | undefined) {
  return useQuery({
    queryKey: ['public-link', token],
    queryFn: async () => {
      const response = await api.get(`/public/links/${token}`)
      return response.data as PublicLinkInfo
    },
    enabled: !!token,
    retry: false,
  })
}

export function useSubmitPublicLink(token: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: PublicSubmitPayload) => {
      const response = await api.post(`/public/links/${token}/submit`, data)
      return response.data as PublicSubmitResult
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['evaluations'] })
      queryClient.invalidateQueries({ queryKey: ['links'] })
    },
  })
}

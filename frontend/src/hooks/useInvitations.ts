import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type {
  Invitation,
  InvitationAcceptResponse,
  InvitationInput,
  PublicInvitationInfo,
} from '@/types'

export function useInvitations() {
  return useQuery({
    queryKey: ['invitations'],
    queryFn: async () => {
      const response = await api.get('/invitations')
      return response.data as Invitation[]
    },
  })
}

export function useCreateInvitation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: InvitationInput) => {
      const response = await api.post('/invitations', data)
      return response.data as Invitation
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invitations'] })
      toast.success('Invitación creada correctamente')
    },
  })
}

export function useRevokeInvitation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete(`/invitations/${id}`)
      return response.data as Invitation
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invitations'] })
      toast.success('Invitación revocada')
    },
  })
}

// Public token lookup: no auth required. In guest mode the api interceptor
// routes these calls to the local guest adapter (including ?mode=guest loads).
export function usePublicInvitation(token: string | undefined) {
  return useQuery({
    queryKey: ['public-invitation', token],
    queryFn: async () => {
      const response = await api.get(`/invitations/token/${encodeURIComponent(token || '')}`)
      return response.data as PublicInvitationInfo
    },
    enabled: !!token,
    retry: false,
  })
}

export function useAcceptInvitation(token: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const response = await api.post(
        `/invitations/token/${encodeURIComponent(token || '')}/accept`
      )
      return response.data as InvitationAcceptResponse
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['invitations'] })
      queryClient.invalidateQueries({ queryKey: ['public-invitation', token] })
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      if (data?.role) {
        queryClient.invalidateQueries({ queryKey: ['profile', 'me'] })
      }
    },
  })
}

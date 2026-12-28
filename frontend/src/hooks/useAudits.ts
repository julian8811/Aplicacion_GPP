import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { toast } from '@/lib/toast'
import type { AuditFindingInput, AuditFindingRecord, AuditInput, AuditRecord } from '@/types'

export function useAudits() {
  return useQuery({
    queryKey: ['audits'],
    queryFn: async () => {
      const response = await api.get('/audits')
      return response.data as AuditRecord[]
    },
  })
}

export function useCreateAudit() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (data: AuditInput) => {
      const response = await api.post('/audits', data)
      return response.data as AuditRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['audits'] })
      toast.success('Auditoría creada correctamente')
    },
  })
}

export function useUpdateAudit() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<AuditInput>) => {
      const response = await api.put(`/audits/${id}`, data)
      return response.data as AuditRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['audits'] })
      toast.success('Auditoría actualizada')
    },
  })
}

export function useDeleteAudit() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/audits/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['audits'] })
      queryClient.invalidateQueries({ queryKey: ['audit-findings'] })
      toast.success('Auditoría eliminada')
    },
  })
}

export function useAuditFindings(auditId?: string) {
  return useQuery({
    queryKey: ['audit-findings', auditId],
    queryFn: async () => {
      const response = await api.get(`/audits/${auditId}/findings`)
      return response.data as AuditFindingRecord[]
    },
    enabled: !!auditId,
  })
}

export function useCreateAuditFinding() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ auditId, ...data }: { auditId: string } & Partial<AuditFindingInput>) => {
      const response = await api.post(`/audits/${auditId}/findings`, data)
      return response.data as AuditFindingRecord
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['audit-findings', variables.auditId] })
      toast.success('Hallazgo registrado correctamente')
    },
  })
}

export function useUpdateAuditFinding() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<AuditFindingInput>) => {
      const response = await api.put(`/audit-findings/${id}`, data)
      return response.data as AuditFindingRecord
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['audit-findings'] })
      toast.success('Hallazgo actualizado')
    },
  })
}

export function useDeleteAuditFinding() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/audit-findings/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['audit-findings'] })
      toast.success('Hallazgo eliminado')
    },
  })
}

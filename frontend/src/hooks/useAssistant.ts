import { useMutation } from '@tanstack/react-query'
import api from '@/lib/api'
import type {
  AssistantActionPlanDraft,
  AssistantRootCause,
  AssistantSummary,
} from '@/types'

export function useAssistantActionPlanDraft() {
  return useMutation({
    mutationFn: async (data: { evaluation_id?: string; aspect?: string }) => {
      const response = await api.post('/assistant/action-plan-draft', data)
      return response.data as AssistantActionPlanDraft
    },
  })
}

export function useAssistantSummary() {
  return useMutation({
    mutationFn: async (data: { evaluation_id?: string }) => {
      const response = await api.post('/assistant/summary', data)
      return response.data as AssistantSummary
    },
  })
}

export function useAssistantRootCause() {
  return useMutation({
    mutationFn: async (data: { title: string; description?: string }) => {
      const response = await api.post('/assistant/root-cause', data)
      return response.data as AssistantRootCause
    },
  })
}

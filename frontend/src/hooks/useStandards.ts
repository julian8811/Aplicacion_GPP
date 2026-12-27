import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import type { StandardsResponse } from '@/types'

export function useStandards(evaluationId?: string) {
  return useQuery({
    queryKey: ['standards', evaluationId],
    queryFn: async () => {
      const response = await api.get(`/standards/${evaluationId}`)
      return response.data as StandardsResponse
    },
    enabled: !!evaluationId,
  })
}

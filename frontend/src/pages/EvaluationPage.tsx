import { Navigate, useParams } from 'react-router-dom'

export function EvaluationPage() {
  const { id } = useParams<{ id: string }>()

  if (!id) {
    return <Navigate to="/evaluate" replace />
  }

  return <Navigate to={`/evaluate/wizard?id=${encodeURIComponent(id)}`} replace />
}

export function EvaluationDetailPage({ id }: { id: string }) {
  return <Navigate to={`/results/${encodeURIComponent(id)}`} replace />
}

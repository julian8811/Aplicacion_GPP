import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { ProtectedRoute } from '@/components/auth/ProtectedRoute'
import { Toaster } from 'sonner'
import { ErrorBoundary } from '@/components/shared/ErrorBoundary'
import { PageLoader } from '@/components/shared/PageLoader'

// Route-level code splitting: pages (and their chart/table dependencies) load on demand
const DashboardPage = lazy(() => import('@/pages/DashboardPage').then(m => ({ default: m.DashboardPage })))
const EvaluationPage = lazy(() => import('@/pages/EvaluationPage').then(m => ({ default: m.EvaluationPage })))
const EvaluationWizardPage = lazy(() => import('@/pages/EvaluationWizardPage').then(m => ({ default: m.EvaluationWizardPage })))
const PAEvaluationPage = lazy(() => import('@/pages/PAEvaluationPage').then(m => ({ default: m.PAEvaluationPage })))
const POEvaluationPage = lazy(() => import('@/pages/POEvaluationPage').then(m => ({ default: m.POEvaluationPage })))
const ResultsPage = lazy(() => import('@/pages/ResultsPage').then(m => ({ default: m.ResultsPage })))
const ActionPlanPage = lazy(() => import('@/pages/ActionPlanPage').then(m => ({ default: m.ActionPlanPage })))
const ProcessesPage = lazy(() => import('@/pages/ProcessesPage').then(m => ({ default: m.ProcessesPage })))
const CompliancePage = lazy(() => import('@/pages/CompliancePage').then(m => ({ default: m.CompliancePage })))
const RecommendationsPage = lazy(() => import('@/pages/RecommendationsPage').then(m => ({ default: m.RecommendationsPage })))
const HistoryPage = lazy(() => import('@/pages/HistoryPage').then(m => ({ default: m.HistoryPage })))
const BenchmarkingPage = lazy(() => import('@/pages/BenchmarkingPage').then(m => ({ default: m.BenchmarkingPage })))
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then(m => ({ default: m.SettingsPage })))
const NewEvaluationPage = lazy(() => import('@/pages/NewEvaluationPage').then(m => ({ default: m.NewEvaluationPage })))
const TemplatesPage = lazy(() => import('@/pages/TemplatesPage').then(m => ({ default: m.TemplatesPage })))
const ComparisonPage = lazy(() => import('@/pages/ComparisonPage').then(m => ({ default: m.ComparisonPage })))
const SchedulesPage = lazy(() => import('@/pages/SchedulesPage').then(m => ({ default: m.SchedulesPage })))
const RisksPage = lazy(() => import('@/pages/RisksPage').then(m => ({ default: m.RisksPage })))
const NonconformitiesPage = lazy(() => import('@/pages/NonconformitiesPage').then(m => ({ default: m.NonconformitiesPage })))
const AuditsPage = lazy(() => import('@/pages/AuditsPage').then(m => ({ default: m.AuditsPage })))
const DocumentsPage = lazy(() => import('@/pages/DocumentsPage').then(m => ({ default: m.DocumentsPage })))
const SuppliersPage = lazy(() => import('@/pages/SuppliersPage').then(m => ({ default: m.SuppliersPage })))
const TrainingPage = lazy(() => import('@/pages/TrainingPage').then(m => ({ default: m.TrainingPage })))
const AssistantPage = lazy(() => import('@/pages/AssistantPage').then(m => ({ default: m.AssistantPage })))
const ExportPage = lazy(() => import('@/pages/admin/ExportPage').then(m => ({ default: m.ExportPage })))
const LoginPage = lazy(() => import('@/pages/auth/LoginPage').then(m => ({ default: m.LoginPage })))
const SignupPage = lazy(() => import('@/pages/auth/SignupPage').then(m => ({ default: m.SignupPage })))
const SitesPage = lazy(() => import('@/pages/SitesPage').then(m => ({ default: m.SitesPage })))
const LinksPage = lazy(() => import('@/pages/LinksPage').then(m => ({ default: m.LinksPage })))
const ApiTokensPage = lazy(() => import('@/pages/ApiTokensPage').then(m => ({ default: m.ApiTokensPage })))
const WebhooksPage = lazy(() => import('@/pages/WebhooksPage').then(m => ({ default: m.WebhooksPage })))
const PublicSelfAssessmentPage = lazy(() =>
  import('@/pages/PublicSelfAssessmentPage').then(m => ({ default: m.PublicSelfAssessmentPage }))
)
const InvitationsPage = lazy(() => import('@/pages/InvitationsPage').then(m => ({ default: m.InvitationsPage })))
const AcceptInvitationPage = lazy(() =>
  import('@/pages/AcceptInvitationPage').then(m => ({ default: m.AcceptInvitationPage }))
)

export default function App() {
  return (
    <>
      <Toaster position="top-right" richColors toastOptions={{ className: 'font-sans' }} />
      <ErrorBoundary>
        <Suspense fallback={<PageLoader fullscreen />}>
          <Routes>
            {/* Public auth routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/self-assessment/:token" element={<PublicSelfAssessmentPage />} />
            <Route path="/accept-invitation/:token" element={<AcceptInvitationPage />} />

            {/* Protected routes wrapped in AppShell */}
            <Route element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
              <Route path="/" element={<Navigate to="/dashboard" />} />
              <Route path="dashboard" element={<DashboardPage />} />
              <Route path="evaluate" element={<NewEvaluationPage />} />
              <Route path="evaluate/wizard" element={<EvaluationWizardPage />} />
              <Route path="evaluate/pa" element={<PAEvaluationPage />} />
              <Route path="evaluate/po" element={<POEvaluationPage />} />
              <Route path="evaluate/:id" element={<EvaluationPage />} />
              <Route path="results" element={<ResultsPage />} />
              <Route path="results/:id" element={<ResultsPage />} />
              <Route path="action-plans" element={<ActionPlanPage />} />
              <Route path="processes" element={<ProcessesPage />} />
              <Route path="risks" element={<RisksPage />} />
              <Route path="nonconformities" element={<NonconformitiesPage />} />
              <Route path="audits" element={<AuditsPage />} />
              <Route path="documents" element={<DocumentsPage />} />
              <Route path="suppliers" element={<SuppliersPage />} />
              <Route path="training" element={<TrainingPage />} />
              <Route path="assistant" element={<AssistantPage />} />
              <Route path="compliance" element={<CompliancePage />} />
              <Route path="recommendations" element={<RecommendationsPage />} />
              <Route path="history" element={<HistoryPage />} />
              <Route path="benchmarking" element={<BenchmarkingPage />} />
              <Route path="templates" element={<TemplatesPage />} />
              <Route path="schedules" element={<SchedulesPage />} />
              <Route path="compare" element={<ComparisonPage />} />
              <Route path="sites" element={<SitesPage />} />
              <Route path="links" element={<LinksPage />} />
              <Route path="api-tokens" element={<ApiTokensPage />} />
              <Route path="webhooks" element={<WebhooksPage />} />
              <Route path="team" element={<InvitationsPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="admin/export" element={<ExportPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </>
  )
}

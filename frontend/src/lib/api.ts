import axios from 'axios'
import { useAuthStore } from '@/stores/authStore'
import { guestAdapter } from './guestApi'
import { supabase } from './supabase'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000'

export const api = axios.create({
  baseURL: `${API_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
})

function isGuestActive(): boolean {
  if (useAuthStore.getState().isGuest) return true
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('mode') === 'guest'
}

function isAuthEndpoint(url?: string): boolean {
  if (!url) return false
  return url.includes('/auth/') || url.endsWith('/auth') || url.includes('/login')
}

let redirectingToLogin = false

// Route guest-mode requests to the local in-memory adapter; attach auth token otherwise.
api.interceptors.request.use((config) => {
  if (isGuestActive()) {
    config.adapter = guestAdapter
    return config
  }
  const state = useAuthStore.getState()
  if (state.session?.access_token) {
    config.headers.Authorization = `Bearer ${state.session.access_token}`
  }
  return config
})

// Handle expired/invalid sessions globally for authenticated (non-guest) mode.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status
    const url = error?.config?.url as string | undefined

    if (status === 401 && !isGuestActive() && !isAuthEndpoint(url)) {
      useAuthStore.getState().reset()
      if (
        typeof window !== 'undefined' &&
        !redirectingToLogin &&
        !window.location.pathname.startsWith('/login')
      ) {
        redirectingToLogin = true
        // Clear the Supabase local session too so useAuth cannot rehydrate
        // the expired user after redirecting to /login.
        supabase.auth
          .signOut({ scope: 'local' })
          .catch(() => {})
          .finally(() => {
            if (!window.location.pathname.startsWith('/login')) {
              window.location.assign('/login')
            }
          })
      }
    }

    return Promise.reject(error)
  }
)

// Notification preferences API
export const notificationApi = {
  getPreferences: () => api.get('/notifications/preferences'),
  updatePreferences: (prefs: {
    action_plan_reminders: boolean
    weekly_summary: boolean
    marketing: boolean
  }) => api.put('/notifications/preferences', prefs),
  sendTestEmail: (email: string) => api.post('/notifications/test', { email }),
  sendNotification: (type: string, data?: object) =>
    api.post('/notifications/send', { type, data }),
}

export default api

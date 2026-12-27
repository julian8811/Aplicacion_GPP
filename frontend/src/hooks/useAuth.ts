import { useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { clearClientState } from '@/lib/clientState'

export function useAuth() {
  const {
    user,
    session,
    isLoading,
    isGuest,
    setSession,
    setGuestMode,
    reset
  } = useAuthStore()

  // Check for guest mode from URL (or a previously persisted guest session)
  const checkGuestMode = useCallback(() => {
    let guestFromUrl = false
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      guestFromUrl = params.get('mode') === 'guest'
    }
    if (guestFromUrl) {
      setGuestMode(true)
    }
    return guestFromUrl || useAuthStore.getState().isGuest
  }, [setGuestMode])

  // Login with email/password
  const login = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    })

    if (error) {
      return { error }
    }

    clearClientState()
    setSession(data.session)
    setGuestMode(false)
    return { error: null }
  }, [setSession, setGuestMode])

  // Signup with email/password
  const signup = useCallback(async (
    email: string,
    password: string,
    establishmentName: string
  ) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          establishment_name: establishmentName
        }
      }
    })

    if (error) {
      return { error }
    }

    clearClientState()

    // If sign up successful but email confirmation needed, session is null
    if (data.session) {
      setSession(data.session)
      setGuestMode(false)
    }

    return { error: null }
  }, [setSession, setGuestMode])

  // Logout
  const logout = useCallback(async () => {
    try {
      await supabase.auth.signOut()
    } finally {
      reset()
    }
  }, [reset])

  // Listen for auth state changes
  useEffect(() => {
    const guestMode = checkGuestMode()

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
        setSession(session)
      } else if (event === 'SIGNED_OUT') {
        reset()
      }
    })

    if (guestMode) {
      setGuestMode(true)
      setSession(null)
      return () => {
        subscription.unsubscribe()
      }
    }

    // Initial session check
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setSession(session)
      } else {
        setSession(null)
        checkGuestMode()
      }
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [setSession, reset, checkGuestMode, setGuestMode])

  return {
    user,
    session,
    isLoading,
    isGuest,
    login,
    signup,
    logout,
    checkGuestMode
  }
}

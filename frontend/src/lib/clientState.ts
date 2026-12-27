import { queryClient } from './queryClient'
import { useDraftStore } from '@/store/draftStore'
import { resetGuestData } from './guestData'

/**
 * Clear all user-scoped client state: React Query cache, persisted drafts and
 * the in-memory guest dataset. Called on logout, auth reset and 401.
 */
export function clearClientState(): void {
  queryClient.clear()
  useDraftStore.getState().clearDrafts()
  useDraftStore.persist.clearStorage()
  resetGuestData()
}

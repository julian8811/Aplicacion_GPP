import { useMutation } from '@tanstack/react-query'
import api from '@/lib/api'
import type { SignedUrlResponse, UploadResponse } from '@/types'

export interface UploadInput {
  file: File
  folder?: string
}

export function useUpload() {
  return useMutation({
    mutationFn: async ({ file, folder }: UploadInput) => {
      const formData = new FormData()
      formData.append('file', file)
      if (folder) formData.append('folder', folder)
      // Override the JSON default so axios keeps the FormData intact; the
      // browser then fills in the multipart boundary itself.
      const response = await api.post('/uploads', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      return response.data as UploadResponse
    },
  })
}

/** Request a fresh short-lived signed URL for an owned private upload path. */
export function useSignedFileUrl() {
  return useMutation({
    mutationFn: async (path: string) => {
      const response = await api.get('/uploads/signed-url', { params: { path } })
      return response.data as SignedUrlResponse
    },
  })
}

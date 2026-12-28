import { useSignedFileUrl } from '@/hooks/useUpload'
import { parseStorageRef } from '@/lib/storage'
import { toast } from '@/lib/toast'

interface StorageFileLinkProps {
  href: string
  className?: string
}

/**
 * Renders an external URL as a normal link, or a private Storage reference as a
 * button that requests a fresh signed URL just in time for authorized access.
 */
export function StorageFileLink({ href, className }: StorageFileLinkProps) {
  const storagePath = parseStorageRef(href)
  const signedUrl = useSignedFileUrl()

  if (!storagePath) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className}>
        Ver archivo
      </a>
    )
  }

  const handleOpen = async () => {
    try {
      const result = await signedUrl.mutateAsync(storagePath)
      window.open(result.url, '_blank', 'noopener,noreferrer')
    } catch {
      toast.error('No se pudo obtener el enlace temporal del archivo')
    }
  }

  return (
    <button
      type="button"
      onClick={handleOpen}
      disabled={signedUrl.isPending}
      className={`cursor-pointer text-left disabled:opacity-60 ${className || ''}`}
    >
      {signedUrl.isPending ? 'Abriendo...' : 'Ver archivo'}
    </button>
  )
}

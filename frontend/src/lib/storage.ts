export const STORAGE_REF_PREFIX = 'gpp-storage://'

/** Build the stable reference persisted in document.file_url for private uploads. */
export function toStorageRef(path: string): string {
  return `${STORAGE_REF_PREFIX}${path}`
}

/** Return the private Storage path from a reference, or null for normal URLs/invalid refs. */
export function parseStorageRef(value: string | null | undefined): string | null {
  if (!value || !value.startsWith(STORAGE_REF_PREFIX)) return null
  const path = value.slice(STORAGE_REF_PREFIX.length)
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('..')) return null
  return path
}

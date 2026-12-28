import { test, expect } from '@playwright/test'

test('guest upload persists private storage reference and renews signed URL', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as unknown as { __openedFileUrls?: string[] }).__openedFileUrls = []
    window.open = ((url?: string | URL) => {
      ;(window as unknown as { __openedFileUrls: string[] }).__openedFileUrls.push(String(url ?? ''))
      return null
    }) as typeof window.open
  })

  await page.goto('/documents?mode=guest')
  await page.getByRole('button', { name: /Nuevo documento/i }).first().click()
  await page.locator('#doc-code').fill('QA-PRIV-01')
  await page.locator('#doc-title').fill('Documento privado QA')
  await page.locator('#doc-file-upload').setInputFiles({
    name: 'privado.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 private'),
  })

  const fileUrl = page.locator('#doc-file-url')
  await expect(fileUrl).toHaveValue(/^gpp-storage:\/\/guest\/documents\/[a-f0-9]{32}\.pdf$/)
  await expect(fileUrl).not.toHaveValue(/^blob:|^data:/)

  await page.locator('form').getByRole('button', { name: /^Crear documento$/ }).click()
  await expect(page.getByText('QA-PRIV-01')).toBeVisible()

  const card = page
    .locator('div')
    .filter({ hasText: 'QA-PRIV-01' })
    .filter({ has: page.getByRole('button', { name: 'Ver archivo' }) })
    .last()
  await card.getByRole('button', { name: 'Ver archivo' }).click()

  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __openedFileUrls?: string[] }).__openedFileUrls || []
      )
    )
    .toContainEqual(expect.stringMatching(/^blob:/))
})

test('external document URL stays a direct link', async ({ page }) => {
  await page.goto('/documents?mode=guest')
  await page.getByRole('button', { name: /Nuevo documento/i }).first().click()
  await page.locator('#doc-code').fill('QA-EXT-01')
  await page.locator('#doc-title').fill('Documento externo QA')
  await page.locator('#doc-file-url').fill('https://example.com/manual.pdf')
  await page.locator('form').getByRole('button', { name: /^Crear documento$/ }).click()
  await expect(page.locator('a[href="https://example.com/manual.pdf"]').first()).toBeVisible()
})

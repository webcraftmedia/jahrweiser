import { test, expect } from '@playwright/test'

import { DEFAULT_USER, loginAs, waitForHydration } from './helpers/api-mocks'

import type { Page } from '@playwright/test'

/**
 * What Chrome does with cookies blocked for the site: reading `localStorage`
 * throws, and `navigator.cookieEnabled` is false. Content settings cannot be
 * switched from Playwright, so the page gets the same behaviour injected.
 */
async function blockCookies(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException(
          "Failed to read the 'localStorage' property from 'Window': Access is denied for this document.",
          'SecurityError',
        )
      },
    })
    Object.defineProperty(Navigator.prototype, 'cookieEnabled', { get: () => false })
  })
}

test.describe('Blocked cookies', () => {
  test('the login page still works and says what to do', async ({ page }) => {
    await blockCookies(page)
    await page.goto('/login?redirect=/projekt/feedback')
    await waitForHydration(page)

    await expect(
      page.getByRole('alert').filter({ hasText: 'Cookies sind blockiert' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Einloggen' })).toBeVisible()
    await expect(page.getByText('Internal Server Error')).toHaveCount(0)
  })

  test('nothing on the page throws on the locked storage', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await blockCookies(page)
    await page.goto('/login')
    await waitForHydration(page)
    expect(errors).toEqual([])
  })

  test('no notice while cookies are allowed', async ({ page }) => {
    await page.goto('/login')
    await waitForHydration(page)
    await expect(page.getByText('Cookies sind blockiert')).toHaveCount(0)
  })
})

/**
 * Puts the app into its error state the way `showError()` does. A real cause is
 * hard to come by on purpose: without a session the server sends every
 * unknown path to /login, and inside the app the calendar route takes them.
 */
async function showError(page: Page, status: number) {
  await loginAs(page, DEFAULT_USER)
  // The start page moves on to the current month by itself; an error shown
  // before that would be cleared by the navigation.
  await page.waitForURL(/\/\d{4}\/\d{1,2}$/)
  await page.evaluate((code) => {
    const nuxt = (
      window as unknown as { useNuxtApp: () => { payload: { error?: unknown } } }
    ).useNuxtApp()
    nuxt.payload.error = { status: code, statusCode: code, message: 'Test', fatal: false }
  }, status)
}

test.describe('Error page', () => {
  test('explains a failure in German, centred on the page', async ({ page }) => {
    await showError(page, 500)

    const heading = page.getByRole('heading', { name: 'Etwas ist schiefgelaufen' })
    await expect(heading).toBeVisible()
    await expect(page.getByText('Fehlercode 500')).toBeVisible()
    await expect(page.getByText('Test', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Neu laden' })).toBeVisible()

    // Centred on both axes, not glued to the top left as Nuxt's own page was.
    const viewport = page.viewportSize()
    const box = await heading.boundingBox()
    expect(viewport && box).toBeTruthy()
    if (!viewport || !box) return
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(4)
    expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(viewport.height / 4)
  })

  test('names a missing page and leads back to the start page', async ({ page }) => {
    await showError(page, 404)
    await expect(page.getByRole('heading', { name: 'Seite nicht gefunden' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Neu laden' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Zur Startseite' }).click()
    await expect(page.getByRole('heading', { name: 'Seite nicht gefunden' })).toHaveCount(0)
    await expect(page.getByText('Willkommen Test')).toBeVisible()
  })
})

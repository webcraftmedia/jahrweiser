/**
 * `localStorage` for settings that are nice to keep but not needed to work —
 * zoom and dark mode.
 *
 * With cookies blocked for the site, Chrome throws a `SecurityError` on merely
 * *reading* `window.localStorage`, not only on using it. Unguarded, that took
 * the login page down with Nuxt's bare 500 page. shared/storageGuard.ts now
 * puts a storage in memory in its place before the app starts; this stays as
 * the second belt, and catches a full storage too. Without storage the
 * settings simply last until the next page load.
 */

export function readSetting(key: string): string | null {
  try {
    return localStorage.getItem(key)
    // eslint-disable-next-line no-catch-all/no-catch-all -- storage blocked: no stored setting, the default applies
  } catch {
    return null
  }
}

export function writeSetting(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
    // eslint-disable-next-line no-catch-all/no-catch-all -- storage blocked or full: the setting lasts for this page load
  } catch {
    // Nothing to do.
  }
}

/**
 * Whether the browser refuses cookies for this site. The login cannot work
 * then: the session lives in a cookie the browser would drop.
 *
 * `navigator.cookieEnabled` covers Chrome and Firefox. Safari may report
 * cookies as enabled and still lock the storage, which shared/storageGuard.ts
 * notices before the app starts and replaces.
 */
export function cookiesBlocked(): boolean {
  return (
    !navigator.cookieEnabled ||
    (window as { __jwStorageBlocked?: boolean }).__jwStorageBlocked === true
  )
}

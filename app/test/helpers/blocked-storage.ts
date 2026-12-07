import { onTestFinished } from 'vitest'

/**
 * Makes the browser behave as with cookies blocked for the site: Chrome then
 * throws on merely reading `localStorage`, and reports cookies as disabled.
 * Undone when the test finishes.
 */
export function blockStorage(): void {
  const targets = [globalThis, window] as object[]
  const saved = targets.map((target) => Object.getOwnPropertyDescriptor(target, 'localStorage'))
  for (const target of targets) {
    Object.defineProperty(target, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException(
          "Failed to read the 'localStorage' property from 'Window': Access is denied for this document.",
          'SecurityError',
        )
      },
    })
  }
  const cookieEnabled = Object.getOwnPropertyDescriptor(navigator, 'cookieEnabled')
  Object.defineProperty(navigator, 'cookieEnabled', { configurable: true, get: () => false })
  onTestFinished(() => {
    targets.forEach((target, i) => {
      const descriptor = saved[i]
      if (descriptor) Object.defineProperty(target, 'localStorage', descriptor)
      else Reflect.deleteProperty(target, 'localStorage')
    })
    if (cookieEnabled) Object.defineProperty(navigator, 'cookieEnabled', cookieEnabled)
    else Reflect.deleteProperty(navigator, 'cookieEnabled')
  })
}

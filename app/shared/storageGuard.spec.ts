import { describe, expect, it } from 'vitest'

import { STORAGE_GUARD } from './storageGuard'

interface FakeWindow {
  localStorage?: Storage | null
  sessionStorage?: Storage | null
  __jwStorageBlocked?: boolean
}

/**
 * Runs the guard as it is shipped, against a window of the test's making. The
 * Function constructor is the point, as in BootFallback.spec.ts: the script
 * reaches the browser as text, and the input is our own constant.
 */
function runGuard(win: FakeWindow) {
  // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval -- see above
  new Function('window', STORAGE_GUARD)(win)
}

function locked(win: FakeWindow, name: 'localStorage' | 'sessionStorage', configurable = true) {
  Object.defineProperty(win, name, {
    configurable,
    get() {
      throw new DOMException('Access is denied for this document.', 'SecurityError')
    },
  })
}

describe('STORAGE_GUARD', () => {
  it('leaves a working storage alone', () => {
    const win: FakeWindow = { localStorage, sessionStorage: localStorage }
    runGuard(win)
    expect(win.localStorage).toBe(localStorage)
    expect(win.__jwStorageBlocked).toBeUndefined()
  })

  it('replaces a locked storage with one in memory, and says so', () => {
    const win: FakeWindow = { sessionStorage: localStorage }
    locked(win, 'localStorage')
    runGuard(win)

    expect(win.__jwStorageBlocked).toBe(true)
    expect(win.sessionStorage).toBe(localStorage)
    const storage = win.localStorage as Storage
    expect(storage.getItem('a')).toBeNull()
    storage.setItem('a', 1 as unknown as string)
    storage.setItem('b', 'x')
    expect(storage.getItem('a')).toBe('1')
    expect(storage).toHaveLength(2)
    expect(storage.key(0)).toBe('a')
    expect(storage.key(2)).toBeNull()
    expect(storage.key(-1)).toBeNull()
    storage.removeItem('a')
    expect(storage.getItem('a')).toBeNull()
    storage.clear()
    expect(storage).toHaveLength(0)
  })

  it('does not hand out inherited properties as stored values', () => {
    const win: FakeWindow = {}
    runGuard(win)
    expect(win.localStorage?.getItem('toString')).toBeNull()
  })

  it('replaces a storage the browser switched off entirely', () => {
    const win: FakeWindow = { localStorage: null, sessionStorage: localStorage }
    runGuard(win)
    expect(win.localStorage?.getItem('a')).toBeNull()
    expect(win.__jwStorageBlocked).toBe(true)
  })

  it('survives a storage it cannot replace', () => {
    const win: FakeWindow = { localStorage }
    locked(win, 'sessionStorage', false)
    expect(() => {
      runGuard(win)
    }).not.toThrow()
    expect(win.__jwStorageBlocked).toBe(true)
  })
})

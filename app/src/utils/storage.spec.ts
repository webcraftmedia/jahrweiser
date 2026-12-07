import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { blockStorage } from '../../test/helpers/blocked-storage'

import { cookiesBlocked, readSetting, writeSetting } from './storage'

describe('storage', () => {
  it('reads and writes settings', () => {
    writeSetting('jahrweiser-test', 'a')
    expect(readSetting('jahrweiser-test')).toBe('a')
    localStorage.removeItem('jahrweiser-test')
    expect(readSetting('jahrweiser-test')).toBeNull()
  })

  it('reads nothing when the browser locks the storage', () => {
    localStorage.setItem('jahrweiser-test', 'a')
    onTestFinished(() => {
      localStorage.removeItem('jahrweiser-test')
    })
    blockStorage()
    expect(readSetting('jahrweiser-test')).toBeNull()
  })

  it('writes nowhere, without throwing, when the browser locks the storage', () => {
    blockStorage()
    expect(() => {
      writeSetting('jahrweiser-test', 'a')
    }).not.toThrow()
  })

  it('swallows a full storage', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => {
      writeSetting('jahrweiser-test', 'a')
    }).not.toThrow()
  })

  describe('cookiesBlocked', () => {
    it('is false in a browser that allows both', () => {
      expect(cookiesBlocked()).toBe(false)
    })

    it('is true when the browser reports cookies as disabled', () => {
      vi.spyOn(navigator, 'cookieEnabled', 'get').mockReturnValue(false)
      expect(cookiesBlocked()).toBe(true)
    })

    it('is true when cookies look enabled but the storage guard found it locked', () => {
      const win = window as { __jwStorageBlocked?: boolean }
      win.__jwStorageBlocked = true
      onTestFinished(() => {
        delete win.__jwStorageBlocked
      })
      expect(cookiesBlocked()).toBe(true)
    })
  })
})

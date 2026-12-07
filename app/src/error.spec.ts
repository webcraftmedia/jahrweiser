import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { NuxtError } from '#app'

import { blockStorage } from '../test/helpers/blocked-storage'

import ErrorPage from './error.vue'

const { clearErrorMock, reloadMock } = vi.hoisted(() => ({
  clearErrorMock: vi.fn(),
  reloadMock: vi.fn(),
}))
mockNuxtImport('clearError', () => clearErrorMock)
mockNuxtImport('reloadNuxtApp', () => reloadMock)

function mountError(status: number, message = 'boom') {
  return mountSuspended(ErrorPage, {
    props: { error: { status, message } as NuxtError },
  })
}

describe('Page: error', () => {
  beforeEach(() => {
    clearErrorMock.mockReset()
    reloadMock.mockReset()
  })

  it('names a missing page and only offers the way home', async () => {
    const wrapper = await mountError(404)
    expect(wrapper.find('h1').text()).toBe('pages.error.not-found.title')
    expect(wrapper.find('[data-action="reload"]').exists()).toBe(false)
    expect(wrapper.find('[data-action="home"]').exists()).toBe(true)
  })

  it('shows a plain message instead of the exception', async () => {
    const wrapper = await mountError(500, "Failed to read the 'localStorage' property")
    expect(wrapper.find('h1').text()).toBe('pages.error.generic.title')
    expect(wrapper.text()).not.toContain('localStorage')
    expect(wrapper.text()).toContain('pages.error.code')
  })

  it('names blocked cookies as the cause when they are', async () => {
    blockStorage()
    const wrapper = await mountError(500)
    expect(wrapper.find('h1').text()).toBe('pages.error.cookies.title')
    expect(wrapper.text()).toContain('components.CookieNotice.hint')
  })

  it('reloads the page', async () => {
    const wrapper = await mountError(500)
    await wrapper.find('[data-action="reload"]').trigger('click')
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it('leaves the error for the start page', async () => {
    const wrapper = await mountError(500)
    await wrapper.find('[data-action="home"]').trigger('click')
    expect(clearErrorMock).toHaveBeenCalledWith({ redirect: '/' })
  })
})

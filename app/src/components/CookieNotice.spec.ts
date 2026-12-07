import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'

import { blockStorage } from '../../test/helpers/blocked-storage'

import Component from './CookieNotice.vue'

describe('Component: CookieNotice', () => {
  it('stays away while the browser allows cookies', async () => {
    const wrapper = await mountSuspended(Component)
    expect(wrapper.find('[data-testid="cookie-notice"]').exists()).toBe(false)
  })

  it('explains what to do when the browser refuses cookies', async () => {
    blockStorage()
    const wrapper = await mountSuspended(Component)
    const notice = wrapper.find('[data-testid="cookie-notice"]')
    expect(notice.attributes('role')).toBe('alert')
    expect(notice.text()).toContain('components.CookieNotice.title')
    expect(notice.text()).toContain('components.CookieNotice.text')
    expect(notice.text()).toContain('components.CookieNotice.hint')
  })
})

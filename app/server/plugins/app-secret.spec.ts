// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import { nitro } from '../../test/setup-server'

vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

async function runPlugin(appSecret: unknown): Promise<void> {
  nitro.useRuntimeConfig = () => ({ appSecret }) as never
  const { default: plugin } = await import('./app-secret')
  ;(plugin as unknown as () => void)()
}

describe('app-secret plugin', () => {
  it('stops a built server without a secret, naming the variable', async () => {
    await expect(runPlugin('')).rejects.toThrow(/NUXT_APP_SECRET is not set\..*openssl rand/)
  })

  it('lets a built server with a usable secret start', async () => {
    await expect(runPlugin('x'.repeat(32))).resolves.toBeUndefined()
  })
})

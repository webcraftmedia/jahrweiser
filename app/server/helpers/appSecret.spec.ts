// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { APP_SECRET_MIN_LENGTH, appSecretProblem } from './appSecret'

describe('appSecretProblem', () => {
  it('accepts a secret of the minimum length', () => {
    expect(appSecretProblem('x'.repeat(APP_SECRET_MIN_LENGTH))).toBeUndefined()
  })

  it('accepts the output of `openssl rand -base64 32`', () => {
    expect(appSecretProblem('q8Jm1xH0oT2u7Zr5pYv9WcKd3sLbN6aFeGiE4hRjQkA=')).toBeUndefined()
  })

  it.each([undefined, ''])('reports a missing secret (%j)', (secret) => {
    expect(appSecretProblem(secret)).toBe('NUXT_APP_SECRET is not set.')
  })

  it('reports a secret that is too short', () => {
    expect(appSecretProblem('x'.repeat(APP_SECRET_MIN_LENGTH - 1))).toMatch(/at least 32/)
  })

  it.each([1234567890, true, { a: 1 }])(
    'reports a value Nitro parsed into a non-string (%j)',
    (secret) => {
      expect(appSecretProblem(secret)).toMatch(/parsed as a non-string/)
    },
  )
})

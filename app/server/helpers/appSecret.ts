/**
 * Nuxt derives every module key from `runtimeConfig.appSecret`
 * (`NUXT_APP_SECRET`); nuxt-auth-utils seals the session cookie with one. Nuxt
 * enforces the same minimum, but only lazily: a missing secret turns every
 * request that touches the session into a 500 while the process looks healthy.
 */
export const APP_SECRET_MIN_LENGTH = 32

/**
 * Why `secret` cannot be used as the app secret, or `undefined` if it can.
 *
 * Not a string means Nitro parsed the environment value (a number, `true`,
 * JSON) — Nuxt rejects that too.
 */
export function appSecretProblem(secret: unknown): string | undefined {
  if (typeof secret !== 'string' || secret === '') {
    return secret === undefined || secret === ''
      ? 'NUXT_APP_SECRET is not set.'
      : 'NUXT_APP_SECRET was parsed as a non-string; quote it or use `openssl rand -base64 32`.'
  }
  if (secret.length < APP_SECRET_MIN_LENGTH) {
    return `NUXT_APP_SECRET must be at least ${APP_SECRET_MIN_LENGTH} characters.`
  }
  return undefined
}

import { appSecretProblem } from '../helpers/appSecret'

/**
 * Refuse to start a built server without a usable `NUXT_APP_SECRET`.
 *
 * A build never generates one (`nuxt dev` does, so this passes there). Without
 * it the server would come up and answer every page with a 500 — pm2 would
 * report it as running. Throwing here instead stops the process at boot with a
 * message that names the variable (docu/prod-deploy-commands.md).
 */
export default defineNitroPlugin(() => {
  const problem = appSecretProblem(useRuntimeConfig().appSecret)
  if (problem) throw new Error(`${problem} Generate one with \`openssl rand -base64 32\`.`)
})

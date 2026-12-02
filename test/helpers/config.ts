import { defaultConfig } from '../../server/config.js'
import type { HoloConfig } from '../../shared/types.js'
import type { Deps } from '../../server/app.js'

/** Config de test : valeurs par défaut génériques, propriétaire fictif. */
export const TEST_CONFIG: Omit<HoloConfig, 'allowedOrigins'> = {
  ...defaultConfig('/home/ada', () => false, 'en-US'),
  owner: 'octocat',
}

export const TEST_SETUP: Deps['setup'] = { file: '/home/ada/.config/holohq/config.json', firstRun: false, configError: null }

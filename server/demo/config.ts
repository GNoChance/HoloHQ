/** Config du mode démo : en mémoire seulement, jamais lue ni écrite dans le fichier de l'utilisateur. */
import type { Lang, HoloConfig } from '../../shared/types.js'
import { defaultConfig } from '../config.js'
import { DEMO_OWNER, DEMO_ROOT } from './data.js'

export const DEMO_PORT = 4243

/** `port` : celui où la démo écoute (4243 par défaut, ou --port) ; la garde Host/Origin en dépend. */
export function demoConfig(lang: Lang, port: number = DEMO_PORT): HoloConfig {
  // Valeurs par défaut génériques (skills holohq:*, éditeur, apparence), calculées pour un dossier fictif.
  const base = defaultConfig(DEMO_ROOT, () => false, lang)
  return {
    ...base,
    port,
    owner: DEMO_OWNER,
    projectsRoot: DEMO_ROOT,
    roots: [DEMO_ROOT],
    exclude: [],
    language: lang,
    labelSet: lang,
    allowedOrigins: [`http://localhost:${port}`, `http://127.0.0.1:${port}`],
  }
}

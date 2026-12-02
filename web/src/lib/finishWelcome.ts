export type Post = (path: string, body?: unknown) => Promise<unknown>
export type FinishResult = { saved: false; error: unknown } | { saved: true; autostartError?: unknown }

/**
 * Fin de l'écran Bienvenue : enregistre la config, puis (case cochée seulement) active le démarrage auto.
 * Un échec du démarrage auto n'annule pas l'enregistrement : il est rendu à l'appelant pour l'accueil.
 */
export async function finishWelcome(post: Post, configBody: unknown, autostart: boolean): Promise<FinishResult> {
  try {
    await post('/api/config', configBody)
  } catch (error) {
    return { saved: false, error }
  }
  if (!autostart) return { saved: true }
  try {
    await post('/api/autostart', { enabled: true })
    return { saved: true }
  } catch (autostartError) {
    return { saved: true, autostartError }
  }
}

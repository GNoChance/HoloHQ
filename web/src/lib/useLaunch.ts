import { useCallback, useRef, useState } from 'react'
import { api } from '../api'
import { fail, type Failure, type Notice } from '../i18n/errorText'

/**
 * Lancements Claude d'un projet, un seul à la fois : un double-clic n'ouvre pas deux terminaux.
 * `run` prend le verrou (synchrone, via une ref) pour toute l'opération, vérifications comprises ;
 * `launching` sert à désactiver les boutons pendant ce temps.
 */
export function useLaunch(projectId: string) {
  const inFlight = useRef(false)
  const [launching, setLaunching] = useState(false)
  const [msg, setMsg] = useState<Notice | Failure | null>(null)

  const run = useCallback(async (fn: () => Promise<void>) => {
    if (inFlight.current) return
    inFlight.current = true
    setLaunching(true)
    try {
      await fn()
    } finally {
      inFlight.current = false
      setLaunching(false)
    }
  }, [])

  /** POST …/launch ; à appeler dans `run`. Rend vrai si le serveur a accepté (202). */
  const post = useCallback(
    async (body: Record<string, unknown>, ok: Notice): Promise<boolean> => {
      setMsg(null)
      try {
        await api.post(`/api/projects/${projectId}/launch`, body)
        setMsg(ok)
        return true
      } catch (e) {
        setMsg(fail(e))
        return false
      }
    },
    [projectId],
  )

  return { launching, msg, setMsg, run, post }
}

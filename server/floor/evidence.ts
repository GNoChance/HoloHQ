/** Champs d'un outil qui portent un chemin. */
const PATH_KEYS = ['file_path', 'path', 'notebook_path', 'cwd'] as const
/** Outils dont un texte peut citer des chemins, et les champs de ce texte. */
const TEXT_KEYS: Record<string, readonly string[]> = {
  Bash: ['command'], PowerShell: ['command'], Agent: ['prompt'], Task: ['prompt'], SendMessage: ['message', 'content', 'prompt'],
}
/** Texte lu au plus, et chemins retenus au plus, par outil. */
const TEXT_CHARS = 16_384
const TOKENS_MAX = 40

/** Chemin absolu entre guillemets : il peut contenir des espaces. */
const QUOTED = /(["'`])((?:[A-Za-z]:[\\/]|\/)[^"'`\r\n]*)\1/g
/** Chemin absolu nu : `C:\…`, `C:/…` (aussi dans `--out=C:/…` et `file:///C:/…`) ou `/…` (ni une URL, ni un chemin relatif). */
const BARE = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'`|<>;&(),]*|(?<![\w.~:/\\$}*-])\/(?:\\ |[^\s"'`|<>;&(),\\])+/g

/** Ponctuation finale d'une phrase ou d'un Markdown : retirée par la fin, en temps linéaire (une regex `…+$` serait quadratique). */
function trimEnd(token: string): string {
  let end = token.length
  while (end > 0 && '.,:!?*]}'.includes(token[end - 1])) end--
  return token.slice(0, end)
}

/** Chemins absolus cités dans une commande ou une consigne, sans doublon. */
export function pathTokens(text: string): string[] {
  const out = new Set<string>()
  const rest = text.slice(0, TEXT_CHARS).replace(QUOTED, (_all, _quote, path: string) => {
    out.add(path)
    return ' '
  })
  for (const [token] of rest.matchAll(BARE)) out.add(trimEnd(token.replace(/\\ /g, ' ')))
  return [...out].slice(0, TOKENS_MAX)
}

/**
 * Chemins qu'un tool_use désigne : ses champs de chemin, et les chemins absolus de sa commande ou de sa consigne.
 * Ils servent seulement à trouver le projet d'un agent : ils ne quittent jamais le serveur.
 */
export function evidenceOf(name: string, input: Record<string, unknown>): string[] {
  const strings = (keys: readonly string[]) => keys.map((k) => input[k]).filter((v): v is string => typeof v === 'string' && v !== '')
  return [...strings(PATH_KEYS), ...strings(Object.hasOwn(TEXT_KEYS, name) ? TEXT_KEYS[name] : []).flatMap(pathTokens)]
}

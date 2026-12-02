import { spawn } from 'node:child_process'

const URL_RE = /^http:\/\/localhost:\d{1,5}\/$/

/** Commande d'ouverture du navigateur par défaut. L'URL doit être exactement http://localhost:<port>/ (aucun métacaractère possible). */
export function browserCommand(platform: NodeJS.Platform, url: string): { cmd: string; args: string[] } {
  if (!URL_RE.test(url)) throw new Error(`Refusing to open unexpected URL: ${url}`)
  if (platform === 'win32') return { cmd: 'cmd.exe', args: ['/c', 'start', '""', url] }
  if (platform === 'darwin') return { cmd: 'open', args: [url] }
  return { cmd: 'xdg-open', args: [url] }
}

/** Ouvre l'URL dans le navigateur, détaché ; best-effort (un échec n'arrête pas le serveur). */
export function openBrowser(url: string, onError: (msg: string) => void = () => {}): void {
  try {
    const { cmd, args } = browserCommand(process.platform, url)
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true })
    child.on('error', (e) => onError(`Could not open the browser (${cmd}): ${e.message}`))
    child.unref()
  } catch (e) {
    onError(e instanceof Error ? e.message : String(e))
  }
}

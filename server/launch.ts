import { lstatSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { errorBody, type ApiErrorBody } from '../shared/errors.js'
import type { Deps } from './app.js'
import { SKILL_NAME } from './skills.js'

/**
 * Contexte de lancement : l'OS, le terminal choisi dans les réglages (null = automatique),
 * l'environnement et la présence d'un exécutable dans le PATH.
 */
export type LaunchCtx = { platform: NodeJS.Platform; terminal: string | null; env: NodeJS.ProcessEnv; has: (exe: string) => boolean }
export type Launch = { cmd: string; args: string[] }
type Refused = ApiErrorBody

const CONTROL = /[\0-\x1f\x7f]/
/** Caractères que cmd.exe interprète même dans un argument (`&`, `|`, redirections, `^`, `%VAR%`, `!VAR!`, guillemet). */
const CMD_META = /[&|<>^%!"]/

/** Refus communs à tous les lancements : un chemin pris pour une option, ou contenant un caractère de contrôle. */
function checkPath(path: string): Refused | null {
  if (path.startsWith('-')) return errorBody('pathRefused')
  if (CONTROL.test(path)) return errorBody('pathControlChar')
  return null
}
function checkCmdPath(path: string): Refused | null {
  return CMD_META.test(path) ? errorBody('pathCmdMeta') : null
}

/** UUID strict d'une conversation Claude Code : jamais pris pour une option, ni un chemin. */
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Caractères refusés dans une consigne : métacaractères de cmd.exe, `;` (séparateur de Windows Terminal), `\`, retours à la ligne. */
const PROMPT_META = /[&|<>^%!";\\\r\n]/

/** Ce que `claude` doit faire : lancer une skill, reprendre une conversation, continuer la dernière, ou démarrer sur une consigne. */
export type ClaudeWhat = { skill: string } | { resume: string } | { continue: true } | { prompt: string }

/** Lance `claude` dans un nouveau terminal, dans le dossier du projet. Arguments séparés, jamais de chaîne shell (sauf l'AppleScript, échappé). */
export function claudeLaunch(projectPath: string, what: ClaudeWhat, ctx: LaunchCtx): Launch | Refused {
  let claudeArgs: string[]
  if ('skill' in what) {
    if (!SKILL_NAME.test(what.skill)) return errorBody('skillInvalid')
    claudeArgs = ['/' + what.skill]
  } else if ('resume' in what) {
    if (!SESSION_ID.test(what.resume)) return errorBody('sessionIdInvalid')
    claudeArgs = ['--resume', what.resume]
  } else if ('continue' in what) {
    claudeArgs = ['--continue']
  } else {
    if (PROMPT_META.test(what.prompt)) return errorBody('promptInvalid')
    claudeArgs = [what.prompt]
  }
  const bad = checkPath(projectPath)
  if (bad) return bad
  if (ctx.platform === 'win32') return windows(projectPath, claudeArgs, ctx)
  if (ctx.platform === 'darwin') return mac(projectPath, claudeArgs, ctx)
  return linux(projectPath, claudeArgs, ctx)
}

/**
 * cmd.exe cherche une commande dans le dossier courant (ici le projet) avant le PATH : un `claude.cmd` posé
 * à la racine d'un dépôt passerait avant le vrai claude. Cette variable coupe cette recherche ; texte fixe,
 * sans valeur injectée (le `&&` collé évite une espace finale dans la valeur).
 */
const NO_CWD_SEARCH = ['set', 'NoDefaultCurrentDirectoryInExePath=1&&']

function windows(path: string, claudeArgs: string[], ctx: LaunchCtx): Launch | Refused {
  if (path.includes(';')) return errorBody('pathSemicolon')
  // wt.exe ne transmet pas l'environnement du serveur : la variable est posée dans la console elle-même.
  if (ctx.terminal === 'wt' || ctx.has('wt.exe')) return { cmd: 'wt.exe', args: ['-d', path, 'cmd.exe', '/k', ...NO_CWD_SEARCH, 'claude', ...claudeArgs] }
  // Repli : `start` ouvre une nouvelle console ; ici le chemin est relu par cmd.exe. La variable est posée
  // avant `start` (sinon le `&&` serait lu par ce premier cmd) et héritée par la nouvelle console.
  const bad = checkCmdPath(path)
  if (bad) return bad
  return { cmd: 'cmd.exe', args: ['/c', ...NO_CWD_SEARCH, 'start', '""', '/D', path, 'cmd.exe', '/k', 'claude', ...claudeArgs] }
}

/** Protège pour sh : entre apostrophes, chaque `'` devient `'\''`. */
const shellQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`
/** Protège pour une chaîne AppleScript : `\` puis `"`. */
const appleQuote = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/** Argument sans caractère spécial pour sh : laissé tel quel (`--resume`, `/skill`) ; sinon protégé par `shellQuote`. */
const shellArg = (s: string): string => (/^[A-Za-z0-9_.\/:=-]+$/.test(s) ? s : shellQuote(s))

function mac(path: string, claudeArgs: string[], ctx: LaunchCtx): Launch | Refused {
  // La commande est tapée dans le shell de l'utilisateur ; sous fish, \' et \\ restent des échappements
  // entre apostrophes : une barre oblique inverse pourrait faire sortir le chemin de ses apostrophes.
  if (path.includes('\\')) return errorBody('pathBackslash')
  const command = appleQuote(`cd ${shellQuote(path)} && claude ${claudeArgs.map(shellArg).join(' ')}`)
  const script =
    ctx.terminal?.toLowerCase() === 'iterm'
      ? [
          'tell application "iTerm"',
          'activate',
          'set w to (create window with default profile)',
          `tell current session of w to write text ${command}`,
          'end tell',
        ].join('\n')
      : ['tell application "Terminal"', 'activate', `do script ${command}`, 'end tell'].join('\n')
  return { cmd: 'osascript', args: ['-e', script] }
}

const LINUX_TERMINALS = ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xfce4-terminal', 'kitty', 'alacritty']

function linux(path: string, claudeArgs: string[], ctx: LaunchCtx): Launch | Refused {
  // Terminal choisi dans les réglages mais absent : on le dit au lieu d'un lancement qui échoue sans bruit.
  if (ctx.terminal && !ctx.has(ctx.terminal)) return errorBody('terminalNotFound', { terminal: ctx.terminal })
  const term = ctx.terminal || ctx.env.TERMINAL || LINUX_TERMINALS.find((t) => ctx.has(t))
  if (!term) return errorBody('noTerminal')
  switch (posix.basename(term)) {
    case 'gnome-terminal':
      return { cmd: term, args: ['--working-directory', path, '--', 'claude', ...claudeArgs] }
    case 'konsole':
      return { cmd: term, args: ['--workdir', path, '-e', 'claude', ...claudeArgs] }
    case 'xfce4-terminal':
      return { cmd: term, args: ['--working-directory', path, '-x', 'claude', ...claudeArgs] }
    case 'kitty':
      return { cmd: term, args: ['--directory', path, 'claude', ...claudeArgs] }
    case 'alacritty':
      return { cmd: term, args: ['--working-directory', path, '-e', 'claude', ...claudeArgs] }
    default:
      // Le chemin est un argument positionnel ($1), jamais interpolé dans la chaîne -c.
      return { cmd: term, args: ['-e', 'sh', '-c', 'cd "$1" && shift && exec claude "$@"', 'sh', path, ...claudeArgs] }
  }
}

/**
 * Ouvre le projet dans l'éditeur. Sous Windows, une commande sans extension (ou .cmd/.bat) est un shim
 * (`code.cmd`) que seul cmd.exe sait lancer : on passe par `cmd.exe /c`, le chemin restant un argument séparé.
 */
export function editorLaunch(projectPath: string, editorCommand: string, platform: NodeJS.Platform): Launch | Refused {
  const bad = checkPath(projectPath)
  if (bad) return bad
  if (platform === 'win32' && ['', '.cmd', '.bat'].includes(win32.extname(editorCommand).toLowerCase())) {
    const badCmd = checkCmdPath(projectPath)
    if (badCmd) return badCmd
    return { cmd: 'cmd.exe', args: ['/c', editorCommand, projectPath] }
  }
  return { cmd: editorCommand, args: [projectPath] }
}

/**
 * `has()` : cherche l'exécutable dans le PATH (et avec les extensions de PATHEXT sous Windows), de façon synchrone.
 * Un chemin (avec / ou \) est vérifié tel quel, sans passer par le PATH.
 */
export function pathLookup(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): (exe: string) => boolean {
  const win = platform === 'win32'
  const p = win ? win32 : posix
  // Sous Windows, le nom de la variable varie (`Path`, `PATH`) : recherche sans casse.
  const get = (name: string): string => {
    const key = win ? Object.keys(env).find((k) => k.toUpperCase() === name) : name
    return (key && env[key]) || ''
  }
  const dirs = get('PATH').split(p.delimiter).filter(Boolean)
  // Sous Windows, chaque extension est aussi essayée en minuscules : un FS sensible à la casse (Linux) ne trouve pas `Code.EXE`.
  const exts = win ? ['', ...new Set(get('PATHEXT').split(';').filter(Boolean).flatMap((e) => [e, e.toLowerCase()]))] : ['']
  // lstat et non stat : les alias d'exécution de Windows (WindowsApps\wt.exe) refusent stat (EACCES).
  const isFile = (f: string): boolean => {
    try {
      const s = lstatSync(f, { throwIfNoEntry: false })
      return s !== undefined && !s.isDirectory()
    } catch {
      return false
    }
  }
  // Un répertoire sans `\` (ex. /usr/bin) se joint en POSIX : win32.join le rendrait introuvable hors Windows.
  const joinDir = (d: string, f: string): string => (win && !d.includes('\\') ? posix : p).join(d, f)
  return (exe) => (/[\\/]/.test(exe) ? exts.some((x) => isFile(exe + x)) : dirs.some((d) => exts.some((x) => isFile(joinDir(d, exe + x)))))
}

/** Contexte de lancement : la machine (injectée, sinon la vraie) et le terminal des réglages, relu à chaque appel. */
export function launchCtx(deps: Pick<Deps, 'config' | 'launchHost'>): LaunchCtx {
  const host = deps.launchHost ?? { platform: process.platform, env: process.env, has: pathLookup(process.env, process.platform) }
  return { ...host, terminal: deps.config.terminal }
}

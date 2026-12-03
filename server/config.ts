import { existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, posix, win32 } from 'node:path'
import { errorBody, type ApiErrorBody, type ConfigReason } from '../shared/errors.js'
import { parseHex } from '../shared/color.js'
import { DEFAULT_APPEARANCE, THEME_IDS, FLOOR_VIEWS, type Appearance, type CustomColors, type Effects, type FloorView, type ThemeId } from '../shared/themes.js'
import type { Lang, HoloConfig, SkillsConfig } from '../shared/types.js'
import { SKILL_NAME } from './skills.js'

export type StoredConfig = Omit<HoloConfig, 'allowedOrigins'>

/** Chemin du fichier de config de l'utilisateur, selon l'OS. */
export function configPath(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string {
  if (env.HOLOHQ_CONFIG) return env.HOLOHQ_CONFIG
  if (platform === 'win32') return win32.join(env.APPDATA || win32.join(home, 'AppData', 'Roaming'), 'holohq', 'config.json')
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', 'holohq', 'config.json')
  return posix.join(env.XDG_CONFIG_HOME || posix.join(home, '.config'), 'holohq', 'config.json')
}

/** Langue tirée de la locale du système : français si elle commence par « fr », anglais sinon. */
export const localeLang = (locale: string): Lang => (locale.toLowerCase().startsWith('fr') ? 'fr' : 'en')

/** Valeurs par défaut génériques, calculées pour la machine de l'utilisateur. */
export function defaultConfig(home: string, exists: (p: string) => boolean, locale: string): StoredConfig {
  const p = home.includes('\\') ? win32 : posix
  const candidates = ['Projects', 'projects', 'code', 'dev', 'src'].map((n) => p.join(home, n))
  const projectsRoot = candidates.find((c) => exists(c)) ?? candidates[0]
  const lang = localeLang(locale)
  return {
    port: 4242,
    owner: null,
    projectsRoot,
    roots: [projectsRoot],
    exclude: [],
    language: lang,
    labelSet: lang,
    editorCommand: 'code',
    terminal: null,
    globalSkillsDir: p.join(home, '.claude', 'skills'),
    skills: { resume: 'holohq:catch-up', wrapUp: 'holohq:wrap-up', kickoff: 'holohq:kickoff' },
    appearance: { ...DEFAULT_APPEARANCE },
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const isThemeId = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v)
const isEffects = (v: unknown): v is Effects => v === 'full' || v === 'subtle'
const isFloor = (v: unknown): v is FloorView => (FLOOR_VIEWS as readonly unknown[]).includes(v)
/** Couleur `#rrggbb` normalisée en minuscules ; null sinon. */
const hexColor = (v: unknown): string | null => (typeof v === 'string' && parseHex(v) ? v.toLowerCase() : null)
function customColors(v: unknown): CustomColors | null {
  if (!isObj(v)) return null
  const accent = hexColor(v.accent)
  const accent2 = hexColor(v.accent2)
  return accent && accent2 && (v.mode === 'dark' || v.mode === 'light') ? { accent, accent2, mode: v.mode } : null
}

/**
 * Apparence saisie : thème connu, couleurs `#rrggbb`, effets full/subtle, rendu de l'étage connu s'il est donné ; null si un champ est invalide.
 * Perso exige ses deux couleurs (sinon l'interface afficherait Holo en croyant Perso choisi).
 */
function appearanceInput(v: unknown): Appearance | null {
  if (!isObj(v) || !isThemeId(v.theme) || !isEffects(v.effects)) return null
  if (v.floor !== undefined && !isFloor(v.floor)) return null
  const floor = v.floor === undefined ? {} : { floor: v.floor }
  if (v.custom === undefined) return v.theme === 'custom' ? null : { theme: v.theme, effects: v.effects, ...floor }
  const custom = customColors(v.custom)
  return custom ? { theme: v.theme, custom, effects: v.effects, ...floor } : null
}

/** Apparence lue dans le fichier : chaque champ invalide revient au défaut (Perso invalide écarté, Perso sans couleurs → Holo). */
function appearanceFromFile(v: unknown): Appearance {
  const a = isObj(v) ? v : {}
  const custom = customColors(a.custom)
  const theme = isThemeId(a.theme) && !(a.theme === 'custom' && !custom) ? a.theme : DEFAULT_APPEARANCE.theme
  const out: Appearance = { theme, effects: isEffects(a.effects) ? a.effects : DEFAULT_APPEARANCE.effects }
  if (custom) out.custom = custom
  if (isFloor(a.floor)) out.floor = a.floor
  return out
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const isLang = (v: unknown): v is Lang => v === 'en' || v === 'fr'
type Fail = { ok: false } & ApiErrorBody
const bad = (field: string, reason: ConfigReason): Fail => ({ ok: false, ...errorBody('configInvalid', { field, reason }) })
/** Raison précise d'un refus : un tiret initial ou un caractère de contrôle se distinguent du motif général. */
function why(v: unknown, fallback: ConfigReason): ConfigReason {
  if (typeof v !== 'string') return fallback
  const t = v.trim()
  if (/[\0\r\n]/.test(t)) return 'controlChar'
  return t.startsWith('-') ? 'leadingDash' : fallback
}

/** Chaîne propre : non vide après trim, sans NUL ni saut de ligne, ne commençant pas par « - » (jamais prise pour une option). */
function cleanStr(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t === '' || t.startsWith('-') || /[\0\r\n]/.test(t) ? null : t
}
const isAbs = (p: string, platform: NodeJS.Platform): boolean => (platform === 'win32' ? win32 : posix).isAbsolute(p)
/** Sous Windows, la casse et le séparateur final ne comptent pas ; ailleurs, comparaison exacte. */
function samePath(a: string, b: string, platform: NodeJS.Platform): boolean {
  if (platform !== 'win32') return a === b
  const norm = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase()
  return norm(a) === norm(b)
}
function absPath(v: unknown, platform: NodeJS.Platform): string | null {
  const t = cleanStr(v)
  return t !== null && isAbs(t, platform) ? t : null
}
/**
 * Exécutable (éditeur, terminal) : nom ou chemin sans espace ni métacaractère shell.
 * C'est toujours un exécutable lancé via execFile, jamais une chaîne shell.
 */
const EXECUTABLE_RE = /^[A-Za-z0-9._\\/:+-]+$/
function executable(v: unknown): string | null {
  const t = cleanStr(v)
  return t !== null && EXECUTABLE_RE.test(t) ? t : null
}

/**
 * Valide une saisie de réglages (POST /api/config) ; ne garde que les champs connus, nettoyés (trim, doublons retirés).
 * Les dossiers sont des chemins absolus (selon `platform`) ; `exclude` accepte aussi un simple nom de dossier.
 */
export function validateConfigInput(body: unknown, platform: NodeJS.Platform = process.platform): { ok: true; value: Partial<HoloConfig> } | Fail {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { ok: false, ...errorBody('invalidJson') }
  const b = body as Record<string, unknown>
  const value: Partial<HoloConfig> = {}
  const projectsRoot = absPath(b.projectsRoot, platform)
  if (projectsRoot === null) return bad('projectsRoot', why(b.projectsRoot, 'absolutePath'))
  value.projectsRoot = projectsRoot
  if (!Array.isArray(b.roots)) return bad('roots', 'absolutePath')
  const roots = b.roots.map((r) => absPath(r, platform))
  if (roots.some((r) => r === null)) return bad('roots', why(b.roots.find((r, i) => roots[i] === null), 'absolutePath'))
  value.roots = [...new Set(roots as string[])]
  if (!value.roots.some((r) => samePath(r, projectsRoot, platform))) return bad('projectsRoot', 'projectsRootNotInRoots')
  if (!isLang(b.language)) return bad('language', 'language')
  value.language = b.language
  if (b.exclude !== undefined) {
    if (!Array.isArray(b.exclude)) return bad('exclude', 'excludeEntry')
    const ex = b.exclude.map((e) => {
      const t = cleanStr(e)
      return t !== null && (isAbs(t, platform) || !/[\\/]/.test(t)) ? t : null
    })
    if (ex.some((e) => e === null)) return bad('exclude', why(b.exclude.find((e, i) => ex[i] === null), 'excludeEntry'))
    value.exclude = [...new Set(ex as string[])]
  }
  if (b.labelSet !== undefined) {
    if (!isLang(b.labelSet)) return bad('labelSet', 'language')
    value.labelSet = b.labelSet
  }
  if (b.editorCommand !== undefined) {
    const e = executable(b.editorCommand)
    if (e === null) return bad('editorCommand', why(b.editorCommand, 'executable'))
    value.editorCommand = e
  }
  if (b.terminal !== undefined) {
    if (b.terminal === null) value.terminal = null
    else {
      const t = executable(b.terminal)
      if (t === null) return bad('terminal', why(b.terminal, 'executable'))
      value.terminal = t
    }
  }
  if (b.owner !== undefined) {
    if (typeof b.owner !== 'string' || !OWNER_RE.test(b.owner)) return bad('owner', 'owner')
    value.owner = b.owner
  }
  if (b.skills !== undefined) {
    const sk = b.skills
    if (sk === null || typeof sk !== 'object' || Array.isArray(sk)) return bad('skills', 'skill')
    const out: Partial<SkillsConfig> = {}
    for (const [k, v] of Object.entries(sk)) {
      if (k !== 'resume' && k !== 'wrapUp' && k !== 'kickoff') return bad(`skills.${k}`, 'skill')
      if (typeof v !== 'string' || !SKILL_NAME.test(v)) return bad(`skills.${k}`, 'skill')
      out[k] = v
    }
    value.skills = out as SkillsConfig
  }
  if (b.appearance !== undefined) {
    const a = appearanceInput(b.appearance)
    if (a === null) return bad('appearance', 'appearance')
    value.appearance = a
  }
  return { ok: true, value }
}

/** Port forcé par HOLOHQ_PORT (tests, second exemplaire) ; null si absent ou invalide. */
export function portFromEnv(env: NodeJS.ProcessEnv): number | null {
  const n = Number(env.HOLOHQ_PORT)
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null
}

/** Écarte les champs du fichier dont la valeur est invalide (retour au défaut pour ce champ) ; garde la valeur nettoyée. */
function sanitizeUser(user: Record<string, unknown>, defaults: StoredConfig): Partial<StoredConfig> {
  const need = { projectsRoot: defaults.projectsRoot, roots: defaults.roots, language: defaults.language }
  const out: Record<string, unknown> = {}
  const checked = (input: Record<string, unknown>) => {
    const r = validateConfigInput({ ...need, ...input })
    return r.ok ? (r.value as Record<string, unknown>) : null
  }
  for (const [k, v] of Object.entries(user)) {
    if (k === 'port') {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 65535) out.port = v
    } else if (k === 'owner') {
      if (v === null || (typeof v === 'string' && OWNER_RE.test(v))) out.owner = v
    } else if (k === 'globalSkillsDir') {
      const g = cleanStr(v)
      if (g !== null) out.globalSkillsDir = g
    } else if (k === 'skills') {
      // Une clé invalide n'invalide pas les autres.
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        const good: Record<string, unknown> = {}
        for (const [sk, sv] of Object.entries(v)) {
          const r = checked({ skills: { [sk]: sv } })
          if (r) Object.assign(good, r.skills)
        }
        out.skills = good
      }
    } else if (k === 'appearance') {
      out.appearance = appearanceFromFile(v)
    } else if (k === 'projectsRoot') {
      // Champ lu seul : on le valide avec lui-même comme dossier scanné (l'appartenance est vérifiée à l'enregistrement).
      const r = checked({ projectsRoot: v, roots: [v] })
      if (r) out.projectsRoot = r.projectsRoot
    } else if (k === 'roots') {
      const r = checked({ roots: v, projectsRoot: Array.isArray(v) ? v[0] : undefined })
      if (r) out.roots = r.roots
    } else if (['language', 'exclude', 'labelSet', 'editorCommand', 'terminal'].includes(k)) {
      const r = checked({ [k]: v })
      if (r) out[k] = r[k]
    }
  }
  return out as Partial<StoredConfig>
}

export interface LoadOpts {
  /** Port forcé (HOLOHQ_PORT) : prime sur celui du fichier. */
  port?: number
  dev?: boolean
  home: string
  exists: (p: string) => boolean
  locale: string
}

/** Port enregistré dans le fichier (4242 si absent, illisible ou invalide) : jamais l'override HOLOHQ_PORT. */
export function storedPort(file: string): number {
  try {
    const p = (JSON.parse(readFileSync(file, 'utf8')) as { port?: unknown }).port
    if (typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= 65535) return p
  } catch {
    // fichier absent ou illisible
  }
  return 4242
}

export function loadConfig(file: string, opts: LoadOpts): { config: HoloConfig; firstRun: boolean; configError: string | null } {
  const defaults = defaultConfig(opts.home, opts.exists, opts.locale)
  let user: Partial<StoredConfig> = {}
  let firstRun = false
  let configError: string | null = null
  if (!existsSync(file)) {
    firstRun = true
  } else {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('the file must contain a JSON object')
      user = sanitizeUser(parsed as Record<string, unknown>, defaults)
    } catch (e) {
      firstRun = true
      configError = `${file} : ${e instanceof Error ? e.message : String(e)}`
    }
  }
  const merged: StoredConfig = { ...defaults, ...user, skills: { ...defaults.skills, ...(user.skills ?? {}) } }
  if (opts.port) merged.port = opts.port
  const allowedOrigins = [`http://localhost:${merged.port}`, `http://127.0.0.1:${merged.port}`]
  if (opts.dev) allowedOrigins.push('http://localhost:5173')
  return { config: { ...merged, allowedOrigins }, firstRun, configError }
}

/** Enregistre la config ; si l'ancien fichier était illisible, il est d'abord conservé en `.bak`. */
export async function saveConfig(file: string, cfg: StoredConfig, hadError: boolean): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  if (hadError && existsSync(file)) await copyFile(file, `${file}.bak`)
  await writeFile(file, JSON.stringify(cfg, null, 2) + '\n', 'utf8')
}

/**
 * Erreurs de l'API : le serveur renvoie un code stable (+ variables), l'interface le traduit.
 * `error` reste un texte anglais lisible (curl, logs, anciens clients).
 */
export const ERROR_CODES = [
  'hostRefused', 'missingHeader', 'originRefused',
  'unknownProject', 'noRepo', 'noOwner',
  'invalidName', 'repoNameRequired',
  'skillMissing', 'skillUnknown', 'skillInvalid', 'sessionIdInvalid', 'promptInvalid', 'launchBodyInvalid', 'conversationUnknown',
  'editorNotFound', 'terminalNotFound', 'noTerminal',
  'pathRefused', 'pathControlChar', 'pathCmdMeta', 'pathSemicolon', 'pathBackslash',
  'noSprint', 'journalExists',
  'invalidJson', 'configInvalid', 'configWriteFailed', 'autostartFailed',
  'github', 'githubUnreachable', 'conflict', 'folderExists', 'repoExists', 'originExists',
  'badRequest', 'fieldRequired', 'fieldInvalid', 'themeTooLong', 'invalidNumber', 'invalidDate',
  'internal', 'serverUnreachable', 'demoMode',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]
export type ErrorVars = Record<string, string | number>
export interface ApiErrorBody { error: string; code: ErrorCode; vars?: ErrorVars }

/** Raisons d'un réglage refusé (`vars.reason` de `configInvalid`). */
export const CONFIG_REASONS = ['absolutePath', 'leadingDash', 'controlChar', 'executable', 'language', 'skill', 'owner', 'projectsRootNotInRoots', 'appearance', 'excludeEntry'] as const
export type ConfigReason = (typeof CONFIG_REASONS)[number]

export const CONFIG_REASON_EN: Record<ConfigReason, string> = {
  absolutePath: 'absolute path expected',
  leadingDash: 'must not start with "-"',
  controlChar: 'must not contain a line break or control character',
  executable: 'executable name or path without spaces or special characters expected',
  language: '"en" or "fr" expected',
  skill: 'invalid skill name or unknown key',
  owner: 'invalid GitHub login',
  projectsRootNotInRoots: 'must be one of the scanned folders',
  appearance: 'unknown theme, invalid #rrggbb color or effects other than "full" / "subtle"',
  excludeEntry: 'absolute path or folder name expected',
}

/** Texte anglais de chaque code ; `{name}` est remplacé par `vars.name`. */
export const ERROR_EN: Record<ErrorCode, string> = {
  hostRefused: 'Host refused',
  missingHeader: 'Missing X-HoloHQ header',
  originRefused: 'Origin refused',
  unknownProject: 'Unknown project',
  noRepo: 'No GitHub repository',
  noOwner: 'GitHub owner unknown (gh not connected)',
  invalidName: 'Invalid name (a-z, 0-9, hyphens)',
  repoNameRequired: 'Repository name is required',
  skillMissing: 'Skill missing',
  skillUnknown: 'Unknown skill',
  skillInvalid: 'Invalid skill name: launch refused',
  sessionIdInvalid: 'Invalid conversation id: launch refused',
  promptInvalid: 'Prompt contains a forbidden character: launch refused',
  launchBodyInvalid: 'Invalid launch request: expected exactly one of skill, resume, continue, newSkill',
  conversationUnknown: 'Unknown conversation for this project',
  editorNotFound: 'Editor not found ({editor}): set it in Settings',
  terminalNotFound: 'Terminal not found ({terminal}): set it in Settings',
  noTerminal: 'No terminal found: set "terminal" in Settings',
  pathRefused: 'Project path starts with "-": launch refused',
  pathControlChar: 'Project path contains a line break or control character: launch refused',
  pathCmdMeta: 'Project path contains a special character for cmd.exe (& | < > ^ % ! "): launch refused',
  pathSemicolon: 'Project path contains ";": launch refused (Windows Terminal command separator)',
  pathBackslash: 'Project path contains "\\": launch refused on macOS',
  noSprint: 'No current sprint',
  journalExists: 'Journal already exists',
  invalidJson: 'Invalid JSON',
  configInvalid: '{field}: {reason}',
  configWriteFailed: 'Could not write the settings: {detail}',
  autostartFailed: 'Could not change the autostart: {detail}',
  github: 'GitHub error: {detail}',
  githubUnreachable: 'GitHub unreachable',
  conflict: 'Conflict',
  folderExists: 'Folder {path} already exists',
  repoExists: 'Repository {repo} already exists',
  originExists: 'This project already has an origin remote',
  badRequest: 'Bad request',
  fieldRequired: '{field} is required',
  fieldInvalid: '{field} is invalid',
  themeTooLong: 'Theme is too long (44 characters max)',
  invalidNumber: 'Invalid number',
  invalidDate: 'Due date is invalid (YYYY-MM-DD)',
  internal: 'Internal error: {detail}',
  serverUnreachable: 'Server unreachable',
  demoMode: 'Demo mode: this action is disabled.',
}

export function fillVars(text: string, vars?: ErrorVars): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (vars && name in vars ? String(vars[name]) : whole))
}

/** Corps d'une réponse d'erreur : `error` en anglais (+ `detail` entre parenthèses), `code` et `vars` pour l'interface. */
export function errorBody(code: ErrorCode, vars?: ErrorVars, detail?: string): ApiErrorBody {
  // `reason` d'un réglage : texte anglais de la raison.
  const shown = vars && typeof vars.reason === 'string' && vars.reason in CONFIG_REASON_EN ? { ...vars, reason: CONFIG_REASON_EN[vars.reason as ConfigReason] } : vars
  const error = fillVars(ERROR_EN[code], shown) + (detail ? ` (${detail})` : '')
  return vars ? { error, code, vars } : { error, code }
}

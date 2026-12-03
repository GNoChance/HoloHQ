import type { ApiErrorBody } from './errors.js'
import type { Appearance } from './themes.js'
export interface RepoRef { owner: string; name: string }
export interface LocalProject { id: string; name: string; path: string; repo: RepoRef | null; duplicates: string[] }
/** Réponse de POST /api/new-project : `launchError` si le projet est créé mais que le terminal n'a pas pu s'ouvrir. */
export type NewProjectResult = LocalProject & { launchError?: ApiErrorBody }
export interface GitStatus { branch: string; modified: number; untracked: number; ahead: number | null; lastCommit: { hash: string; date: string; subject: string } | null }
export interface RemoteRepo { owner: string; name: string; url: string; isPrivate: boolean; isFork: boolean; isArchived: boolean; pushedAt: string; openPrs: number; localPath: string | null }
export interface Milestone { number: number; title: string; dueOn: string | null; createdAt: string; open: number; closed: number }
export interface IssueRef { number: number; title: string; url: string; state: 'OPEN' | 'CLOSED'; labels: string[]; milestone: number | null }
export type Effort = 'S' | 'M' | 'L'
export type Impact = 'high' | 'medium' | 'low'
export type Quadrant = 'tout-de-suite' | 'gros-chantiers' | 'bonus' | 'a-oublier' | 'a-classer'
export interface Idea extends IssueRef { theme: string; effort: Effort | null; impact: Impact | null; quadrant: Quadrant }
export interface SessionEntry { date: string; fait: string; reste: string; prochaine: string; url: string; createdAt: string }
export interface PullRequestRef { number: number; title: string; url: string; isDraft: boolean; author: string | null }
export interface ProjectDetail {
  sprint: (Milestone & { issues: IssueRef[] }) | null
  ideas: Idea[]
  openBugs: number
  openPrs: number
  prs: PullRequestRef[]
  journal: { number: number; url: string; sessions: SessionEntry[] } | null
  hasConvention: boolean
}
export interface SkillInfo { name: string; description: string; scope: 'projet' | 'global' | 'plugin' }
export type Lang = 'en' | 'fr'
export interface SkillsConfig { resume: string; wrapUp: string; kickoff: string }
export interface HoloConfig {
  port: number; owner: string | null; projectsRoot: string; roots: string[]; exclude: string[]
  language: Lang; labelSet: Lang; editorCommand: string; terminal: string | null
  globalSkillsDir: string; skills: SkillsConfig; allowedOrigins: string[]
  appearance: Appearance
}

export type Tier = 'actif' | 'recent' | 'veille'
export interface HomeProject { id: string; name: string; tier: Tier; lastActivity: string | null; branch: string | null; dirty: number; lastSubject: string | null; openPrs: number }
export interface HomeResume { projectId: string; name: string; fait: string | null; prochaine: string | null; lastSubject: string | null; hasJournal: boolean }
export interface HomeDeadline { projectId: string; name: string; title: string; dueOn: string | null; closed: number; total: number }
export interface HomeTodo { projectId: string; name: string; kind: 'prs' | 'dirty' | 'journal'; count: number }
export interface HomeData { generatedAt: string; projects: HomeProject[]; resume: HomeResume | null; deadlines: HomeDeadline[]; todo: HomeTodo[]; github: 'ok' | 'erreur' }

export interface ToolsInfo { git: boolean; gh: boolean; ghAuth: boolean; claude: boolean }
/** Réponse de GET /api/config. */
export interface ConfigInfo {
  firstRun: boolean; configError: string | null; platform: string; owner: string | null
  projectsRoot: string; roots: string[]; exclude: string[]; language: Lang; labelSet: Lang
  editorCommand: string; terminal: string | null; skills: SkillsConfig; appearance: Appearance
  /** null : pas encore détectés (hors premier lancement, la détection tourne en arrière-plan) ; à traiter comme disponibles. */
  tools: ToolsInfo | null; suggestedRoots: string[]
  /** Mode démo : données fictives, écritures refusées (code `demoMode`). */
  demo: boolean
}

/** Un commit récent ; `unpushed` : sur aucune branche distante (null : dépôt sans remote, inconnu). */
export interface CommitRef { hash: string; date: string; subject: string; unpushed: boolean | null }

/** Une conversation Claude Code locale, rattachée à un projet. `title: null` : afficher « Sans titre ». */
export interface ClaudeConversation { id: string; title: string | null; updatedAt: string; branch: string | null; lastPrompt: string | null; active: boolean }
export type ConversationsResult = { readable: true; items: ClaudeConversation[] } | { readable: false }

/** L'étage : les sessions Claude Code et leurs sous-agents au travail. */
export type AgentState = 'working' | 'waiting' | 'resting'
export type ActionVerb = 'edit' | 'read' | 'run' | 'search' | 'delegate' | 'web' | 'other'
export interface AgentAction { verb: ActionVerb; target: string | null }
export interface FloorAgent {
  id: string; kind: 'session' | 'subagent'; parentId: string | null; projectId: string | null; state: AgentState
  title: string | null; role: string | null; model: string | null; task: string | null; action: AgentAction | null
  since: string; updatedAt: string
}
export interface FloorProject { id: string; name: string; tier: Tier; lastActivity: string | null }
export interface FloorData { generatedAt: string; readable: boolean; projects: FloorProject[]; agents: FloorAgent[] }

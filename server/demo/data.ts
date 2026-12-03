/**
 * Jeu de données du mode démo : projets fictifs, sans rapport avec de vrais projets.
 * Toutes les dates sont des écarts en jours (`daysAgo`, fractions permises), convertis à partir de `now()` :
 * les niveaux d'orbite restent justes quel que soit le jour où la démo tourne.
 * Labels en jeu anglais, journaux au format anglais du plugin.
 */
import type { Effort, Impact } from '../../shared/types.js'

export const DEMO_OWNER = 'holohq-demo'
export const DEMO_ROOT = '/demo'

const DAY_MS = 86_400_000

/** Date ISO située `daysAgo` jours avant `now` (négatif : dans le futur). */
export const daysAgoIso = (now: Date, daysAgo: number): string => new Date(now.getTime() - daysAgo * DAY_MS).toISOString()

/** Chemin fictif d'un projet ; toujours avec des « / », quel que soit l'OS. */
export const demoPath = (name: string): string => `${DEMO_ROOT}/${name}`

export interface DemoIdea { title: string; theme?: string; effort?: Effort; impact?: Impact }
export interface DemoSprint {
  title: string
  /** Échéance dans N jours ; null : jalon sans échéance. */
  dueInDays: number | null
  createdDaysAgo: number
  issues: Array<{ title: string; closed: boolean; labels?: string[] }>
}
export interface DemoSession { daysAgo: number; done: string; left: string; next: string }
export interface DemoConversation { id: string; title: string; daysAgo: number; branch: string; lastPrompt: string }
export interface DemoProject {
  name: string
  /** Dépôt GitHub `holohq-demo/<name>` ; false : projet local seulement. */
  github: boolean
  isPrivate?: boolean
  branch: string
  modified: number
  untracked: number
  /** Commits d'avance sur l'amont ; null : pas d'amont. */
  ahead: number | null
  /** Du plus récent au plus ancien. */
  commits: Array<[daysAgo: number, subject: string]>
  openPrs?: number
  bugs?: number
  sprint?: DemoSprint
  ideas?: DemoIdea[]
  /** Dernière session du journal ; absent : pas de journal. */
  journal?: DemoSession
  /** Conversations Claude Code fictives (jamais `active` : toujours bien dans le passé). */
  conversations?: DemoConversation[]
  /** Skills propres au projet (`.claude/skills`). */
  skills?: Array<{ name: string; description: string }>
}

export const DEMO_PROJECTS: DemoProject[] = [
  {
    name: 'orbit-notes',
    github: true,
    branch: 'feat/offline-sync',
    modified: 2,
    untracked: 1,
    ahead: 1,
    conversations: [
      { id: '3f1c9a52-7d4e-4b8a-9c21-5e6d0a1b7f30', title: 'Sync queue design', daysAgo: 2.5, branch: 'feat/offline-sync', lastPrompt: 'How should the queue replay failed writes?' },
      { id: 'b7e4d608-12a9-4c35-8f7b-0d93a6c2e514', title: 'Fix note ordering', daysAgo: 6, branch: 'main', lastPrompt: 'Notes jump around after a sync, why?' },
    ],
    commits: [
      [0.08, 'feat: persist the offline queue in IndexedDB'],
      [0.9, 'feat: conflict banner on reconnect'],
      [1.7, 'refactor: extract the sync worker'],
      [2.6, 'fix: keep the cursor position after a remote edit'],
      [4.1, 'feat: queue edits while offline'],
    ],
    openPrs: 2,
    bugs: 1,
    sprint: {
      title: 'Sprint 4: Offline mode',
      dueInDays: 5,
      createdDaysAgo: 9,
      issues: [
        { title: 'Queue edits while offline', closed: true, labels: ['theme:sync'] },
        { title: 'Conflict banner on reconnect', closed: true, labels: ['theme:sync'] },
        { title: 'Persist the queue in IndexedDB', closed: true, labels: ['theme:sync'] },
        { title: 'Retry with exponential backoff', closed: false, labels: ['theme:sync', 'effort:S'] },
        { title: 'Offline indicator in the header', closed: false, labels: ['theme:editor'] },
        { title: 'Docs: how sync works', closed: false, labels: ['documentation'] },
      ],
    },
    ideas: [
      { title: 'Keyboard shortcut to pin a note', theme: 'editor', effort: 'S', impact: 'high' },
      { title: 'Word count in the status bar', theme: 'editor', effort: 'S', impact: 'medium' },
      { title: 'End-to-end encrypted sync', theme: 'sync', effort: 'L', impact: 'high' },
      { title: 'Plugin API for custom note types', theme: 'platform', effort: 'M', impact: 'high' },
      { title: 'Confetti when a checklist is done', theme: 'fun', effort: 'S', impact: 'low' },
      { title: 'Rewrite the parser in another language', theme: 'platform', effort: 'L', impact: 'low' },
      { title: 'Import a folder of Markdown files', theme: 'import' },
      { title: 'Share a read-only link to a note' },
    ],
    journal: {
      daysAgo: 0.1,
      done: 'Offline queue persisted in IndexedDB; conflict banner wired to the sync status.',
      left: 'Retry with backoff, offline indicator, sync docs.',
      next: 'Implement exponential backoff in the sync worker (#5).',
    },
    skills: [{ name: 'release-notes', description: 'Draft the release notes from the merged pull requests.' }],
  },
  {
    name: 'pixel-forge',
    github: true,
    branch: 'main',
    modified: 0,
    untracked: 0,
    // Projet de la capture `docs/assets/project.png` : conversations, un commit non poussé et des PR ouvertes.
    ahead: 1,
    conversations: [
      { id: '8a2d5c17-4e9b-4f06-b3a1-6c7e9d0f2b48', title: 'GIF export pipeline', daysAgo: 0.4, branch: 'main', lastPrompt: 'Can the GIF encoder reuse the sprite sheet palette?' },
      { id: 'c94e1f03-5b2a-4d78-8e6c-1a0b3d7f9e25', title: 'Crash on empty frames', daysAgo: 1.6, branch: 'main', lastPrompt: 'Export fails when a frame has no pixels, find why' },
      { id: '5d7b0e29-a1c4-4f83-9d52-e8f61b3c0a97', title: 'Onion skin opacity', daysAgo: 3.1, branch: 'main', lastPrompt: 'Make the previous frame fade to 30 percent' },
    ],
    commits: [
      [1.5, 'feat: export sprites as a sheet'],
      [2.2, 'feat: onion skin for the previous frame'],
      [3.9, 'fix: palette swap ignored transparent pixels'],
      [5.3, 'chore: bump the canvas library'],
      [8.0, 'feat: frame timeline'],
    ],
    openPrs: 2,
    bugs: 2,
    sprint: {
      title: 'v0.9: Export',
      dueInDays: 9,
      createdDaysAgo: 12,
      issues: [
        { title: 'Export as PNG sprite sheet', closed: true, labels: ['theme:export'] },
        { title: 'Export as animated GIF', closed: false, labels: ['theme:export', 'effort:M'] },
        { title: 'Remember the last export folder', closed: false },
        { title: 'Crash when exporting an empty frame', closed: false, labels: ['bug'] },
      ],
    },
    ideas: [
      { title: 'Tile mode preview', theme: 'canvas', effort: 'S', impact: 'high' },
      { title: 'Collaborative editing', theme: 'canvas', effort: 'L', impact: 'medium' },
      { title: 'Retro CRT filter', theme: 'fun', effort: 'S', impact: 'low' },
    ],
    journal: {
      daysAgo: 1.5,
      done: 'Sprite sheet export with padding options.',
      left: 'GIF export, empty-frame crash.',
      next: 'Fix the crash on empty frames before starting the GIF export.',
    },
  },
  {
    name: 'tide-planner',
    github: true,
    isPrivate: true,
    branch: 'main',
    modified: 3,
    untracked: 0,
    ahead: 0,
    commits: [
      [3.2, 'feat: tide table for the next 7 days'],
      [3.4, 'feat: harbour search'],
      [6.5, 'chore: project skeleton'],
      [6.6, 'chore: initial commit'],
    ],
    ideas: [
      { title: 'Moon phase next to each day', theme: 'forecast', effort: 'S', impact: 'medium' },
      { title: 'Offline maps of the coast', theme: 'maps', effort: 'L', impact: 'low' },
    ],
  },
  {
    name: 'lumen-cli',
    github: false,
    branch: 'main',
    modified: 0,
    untracked: 1,
    ahead: null,
    commits: [
      [5.8, 'feat: --watch rebuilds on change'],
      [7.5, 'feat: colour themes for the output'],
      [12.0, 'chore: initial commit'],
    ],
    skills: [{ name: 'bench', description: 'Run the benchmark suite and compare with the last run.' }],
  },
  {
    name: 'kiln',
    github: true,
    branch: 'main',
    modified: 0,
    untracked: 0,
    ahead: 0,
    commits: [
      [9.3, 'feat: firing schedule presets'],
      [11.0, 'fix: temperature graph off by one hour'],
      [15.4, 'feat: cone chart'],
      [19.0, 'docs: wiring diagram'],
      [26.0, 'feat: read the thermocouple'],
    ],
    sprint: {
      title: 'Glaze log',
      dueInDays: null,
      createdDaysAgo: 20,
      issues: [
        { title: 'Log each firing with photos', closed: true },
        { title: 'Search past firings by glaze', closed: false, labels: ['effort:M'] },
      ],
    },
    ideas: [
      { title: 'Alert when the kiln cools below 100°C', theme: 'alerts', effort: 'S', impact: 'high' },
      { title: 'Share schedules with other potters', theme: 'community', effort: 'M', impact: 'low' },
    ],
    journal: {
      daysAgo: 9.3,
      done: 'Firing schedule presets for bisque and glaze.',
      left: 'Search past firings.',
      next: 'Index firings by glaze name.',
    },
  },
  {
    name: 'quartz-blog',
    github: true,
    branch: 'draft/winter-post',
    modified: 1,
    untracked: 0,
    ahead: 0,
    commits: [
      [14.2, 'post: draft of the winter notes'],
      [16.0, 'feat: reading time on each post'],
      [22.5, 'fix: RSS dates in UTC'],
      [40.0, 'post: building a tiny static site generator'],
      [61.0, 'feat: tag pages'],
    ],
    ideas: [
      { title: 'Webmentions under each post', theme: 'social', effort: 'M', impact: 'medium' },
      { title: 'Series navigation', theme: 'reading', effort: 'S', impact: 'medium' },
    ],
    journal: {
      daysAgo: 14.2,
      done: 'First draft of the winter post.',
      left: 'Photos and proofreading.',
      next: 'Pick the photos for the winter post.',
    },
  },
  {
    name: 'relay-bot',
    github: false,
    branch: 'main',
    modified: 0,
    untracked: 0,
    ahead: null,
    commits: [
      [21.0, 'feat: forward messages between two channels'],
      [23.0, 'feat: rate limit'],
      [25.0, 'chore: initial commit'],
    ],
  },
  {
    name: 'ember-ui',
    github: true,
    branch: 'main',
    modified: 0,
    untracked: 0,
    ahead: 2,
    commits: [
      [27.0, 'feat: tooltip component'],
      [27.2, 'docs: button variants'],
      [33.0, 'fix: focus ring hidden in high-contrast mode'],
      [44.0, 'feat: dialog component'],
      [58.0, 'chore: storybook setup'],
    ],
    openPrs: 1,
    bugs: 1,
    ideas: [
      { title: 'Dark mode tokens', theme: 'theming', effort: 'M', impact: 'high' },
      { title: 'Date picker', theme: 'components', effort: 'L', impact: 'medium' },
      { title: 'Animated toast stack', theme: 'components', effort: 'S', impact: 'low' },
    ],
    journal: {
      daysAgo: 27.0,
      done: 'Tooltip component with keyboard support.',
      left: 'Review the dialog pull request.',
      next: 'Merge the dialog focus-trap pull request.',
    },
  },
  {
    name: 'atlas-maps',
    github: true,
    branch: 'main',
    modified: 0,
    untracked: 0,
    ahead: 0,
    commits: [
      [45.0, 'feat: hillshade layer'],
      [52.0, 'feat: GPX import'],
      [70.0, 'fix: tiles flicker when zooming'],
      [90.0, 'feat: offline tile cache'],
      [120.0, 'chore: initial commit'],
    ],
    ideas: [
      { title: 'Elevation profile of a track', theme: 'tracks', effort: 'M', impact: 'high' },
      { title: '3D terrain view', theme: 'render', effort: 'L', impact: 'low' },
    ],
    journal: {
      daysAgo: 45.0,
      done: 'Hillshade layer.',
      left: 'Elevation profile.',
      next: 'Sample the elevation along a GPX track.',
    },
  },
  {
    name: 'nimbus-sync',
    github: true,
    isPrivate: true,
    branch: 'main',
    modified: 0,
    untracked: 0,
    ahead: 0,
    commits: [
      [80.0, 'fix: resume interrupted uploads'],
      [95.0, 'feat: selective sync'],
      [130.0, 'feat: watch folders'],
      [160.0, 'chore: initial commit'],
    ],
  },
  {
    name: 'fable-cards',
    github: false,
    branch: 'main',
    modified: 0,
    untracked: 0,
    ahead: null,
    commits: [
      [120.0, 'feat: shuffle and deal'],
      [140.0, 'feat: card templates'],
      [150.0, 'chore: initial commit'],
    ],
  },
  {
    name: 'vector-garden',
    github: true,
    branch: 'master',
    modified: 0,
    untracked: 0,
    ahead: 0,
    commits: [
      [200.0, 'feat: L-system trees'],
      [230.0, 'feat: wind animation'],
      [260.0, 'feat: SVG export'],
      [300.0, 'chore: initial commit'],
    ],
    ideas: [{ title: 'Seasons: leaves change colour', theme: 'render', effort: 'M', impact: 'medium' }],
    journal: {
      daysAgo: 200.0,
      done: 'L-system trees with three presets.',
      left: 'Seasons.',
      next: 'Try a colour ramp for autumn leaves.',
    },
  },
]

/** Dépôts GitHub sans copie locale (proposés au clonage dans la barre latérale). */
export const DEMO_REMOTE_ONLY: Array<{ name: string; pushedDaysAgo: number; isPrivate: boolean; isFork: boolean; isArchived: boolean }> = [
  { name: 'comet-docs', pushedDaysAgo: 18, isPrivate: false, isFork: false, isArchived: false },
  { name: 'legacy-site', pushedDaysAgo: 400, isPrivate: false, isFork: false, isArchived: true },
]

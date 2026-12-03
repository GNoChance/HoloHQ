import { useCallback, useEffect, useId, useRef, useState, type ToggleEvent } from 'react'
import type { ClaudeConversation, CommitRef, ConversationsResult, ProjectDetail, SessionEntry, SkillInfo } from '../../../shared/types'
import { api } from '../api'
import { ConfirmDialog } from './ConfirmDialog'
import type { ProjectWithGit } from './Sidebar'
import { useT } from '../i18n/I18n'
import type { Key } from '../i18n/en'
import { ago } from '../lib/time'
import { useLaunch } from '../lib/useLaunch'
import { errorText, fail, notice, noticeText, type Failure } from '../i18n/errorText'

const SCOPE_LABEL: Record<SkillInfo['scope'], Key> = { projet: 'project.scopeProject', global: 'project.scopeGlobal', plugin: 'project.scopePlugin' }
/** Éléments affichés avant « Voir plus ». */
const SHOWN = 8
/** Même fenêtre que le serveur pour « en cours » : une conversation reprise d'ici est tenue pour ouverte pendant 2 min. */
const ACTIVE_MS = 2 * 60 * 1000
/** Relecture des conversations tant que la page est visible : l'état « en cours » change avec le temps. */
const POLL_MS = 60 * 1000
/** Écart minimal entre deux relectures de fond (retour sur l'onglet : `focus` et `visibilitychange` arrivent ensemble). */
const REREAD_GAP_MS = 1000

interface Props {
  project: ProjectWithGit
  detail: ProjectDetail | null | undefined // undefined = chargement
  noRepo: boolean
  /** Skill d'une session neuve (config.skills.resume). */
  resumeSkill: string
  claudeMissing: boolean
  /** Échec du chargement de `detail` (gh hors ligne, non connecté…) : affiché à la place du journal. */
  detailErr: Failure | null
  onChanged: () => void
}

/** Cible de reprise : une conversation précise, une session neuve, ou `--continue` (historique illisible). */
type Target = { kind: 'resume'; conv: ClaudeConversation } | { kind: 'new' } | { kind: 'continue' }

type Item =
  | { kind: 'conv'; at: number; conv: ClaudeConversation }
  | { kind: 'session'; at: number; session: SessionEntry }
  | { kind: 'commit'; at: number; commit: CommitRef }

/** Bouton principal : la plus récente conversation non active ; toutes actives ou aucune : session neuve ; illisible : `--continue`. */
function primaryTarget(conv: ConversationsResult): Target {
  if (!conv.readable) return { kind: 'continue' }
  const free = conv.items.find((c) => !c.active)
  return free ? { kind: 'resume', conv: free } : { kind: 'new' }
}

/**
 * Entrée « Continuer la dernière conversation » du menu : même règle que le bouton principal,
 * sauf qu'à défaut de conversation libre elle vise la plus récente, active (confirmation), au lieu d'une session neuve.
 */
function menuContinueTarget(conv: ConversationsResult): Target | null {
  if (!conv.readable) return { kind: 'continue' }
  const free = conv.items.find((c) => !c.active)
  const c = free ?? conv.items[0]
  return c ? { kind: 'resume', conv: c } : null
}

/**
 * Conversations vues par la page : celles reprises d'ici depuis moins de 2 min sont tenues pour « en cours »,
 * leur fichier n'étant pas forcément déjà modifié (le serveur peut encore les dire inactives).
 */
export function withResumed(conv: ConversationsResult, resumedAt: Record<string, number>, now: number): ConversationsResult {
  if (!conv.readable) return conv
  return { readable: true, items: conv.items.map((c) => (!c.active && now - (resumedAt[c.id] ?? -Infinity) < ACTIVE_MS ? { ...c, active: true } : c)) }
}

/**
 * Au clic, d'après une lecture fraîche : la conversation à confirmer si elle est « en cours », sinon null.
 * Absente de la lecture (relecture en échec, sortie des 5 plus récentes) : on garde l'état affiché.
 */
export function activeTarget(fresh: ConversationsResult, shown: ClaudeConversation, resumedAt: Record<string, number>, now: number): ClaudeConversation | null {
  const seen = withResumed(fresh, resumedAt, now)
  const c = (seen.readable ? seen.items.find((x) => x.id === shown.id) : undefined) ?? shown
  return c.active ? c : null
}

/** Relecture de fond (focus, onglet visible, minuterie) : pas si une est en cours ou vient de partir. */
export function shouldReread(inFlight: number, lastStart: number, now: number): boolean {
  return inFlight === 0 && now - lastStart >= REREAD_GAP_MS
}

/**
 * Relecture en échec (réseau, serveur arrêté) : on garde le dernier résultat reçu, pour ne pas faire disparaître
 * la liste ni basculer le bouton sur `--continue` ; seul un premier chargement retombe sur « illisible ».
 */
export function afterFailedRead(lastGood: ConversationsResult | null): ConversationsResult {
  return lastGood ?? { readable: false }
}

function time(iso: string): number {
  const n = Date.parse(iso)
  return Number.isNaN(n) ? 0 : n
}

/** Carte « Où j'en suis » : boutons de reprise, puis le fil (conversations Claude, sessions du journal, commits). */
export function ProjectThread({ project, detail, noRepo, resumeSkill, claudeMissing, detailErr, onChanged }: Props) {
  const t = useT()
  const [conv, setConv] = useState<ConversationsResult | null>(null)
  const [commits, setCommits] = useState<CommitRef[] | null>(null)
  const [skills, setSkills] = useState<SkillInfo[] | null>(null)
  const { launching, msg, setMsg, run, post } = useLaunch(project.id)
  // Conversations reprises depuis cette page (id → horodatage) : leur fichier n'est pas forcément déjà modifié,
  // le serveur peut donc encore les dire inactives ; sans ça, un second clic les reprendrait sans confirmation.
  const [resumedAt, setResumedAt] = useState<Record<string, number>>({})
  const [confirm, setConfirm] = useState<ClaudeConversation | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<Failure | null>(null)
  const menuId = useId()
  const menuRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)

  // Seule la réponse de la dernière lecture lancée est affichée.
  const convSeq = useRef(0)
  // Dernière réponse reçue du serveur, lectures en cours et heure de la dernière lancée.
  const lastGood = useRef<ConversationsResult | null>(null)
  const reading = useRef(0)
  const lastStart = useRef(0)
  /** Relit les conversations (lecture serveur en cache, ~1 ms) et rend le résultat frais. */
  const loadConv = useCallback(async (): Promise<ConversationsResult> => {
    const n = ++convSeq.current
    reading.current++
    lastStart.current = Date.now()
    let c: ConversationsResult
    try {
      c = await api.get<ConversationsResult>(`/api/projects/${project.id}/conversations`)
      lastGood.current = c
    } catch {
      // Premier chargement en échec : même repli qu'un historique illisible (`--continue`).
      c = afterFailedRead(lastGood.current)
    } finally {
      reading.current--
    }
    if (n === convSeq.current) setConv(c)
    return c
  }, [project.id])

  // Rechargé quand la liste des projets est relue (bouton ↻).
  useEffect(() => {
    let alive = true
    void loadConv()
    api
      .get<CommitRef[]>(`/api/projects/${project.id}/commits`)
      .then((c) => alive && setCommits(c))
      .catch(() => alive && setCommits([]))
    return () => {
      alive = false
      convSeq.current++
    }
  }, [project, loadConv])

  // « En cours » change avec le temps et hors de la page (conversation ouverte d'un terminal) : on relit au retour
  // sur la page, puis chaque minute tant qu'elle est visible. Les lancements relisent aussi juste avant de partir.
  useEffect(() => {
    const visible = () => document.visibilityState === 'visible'
    const reread = () => {
      if (shouldReread(reading.current, lastStart.current, Date.now())) void loadConv()
    }
    const onVisibility = () => {
      if (visible()) reread()
    }
    window.addEventListener('focus', reread)
    document.addEventListener('visibilitychange', onVisibility)
    const id = window.setInterval(() => {
      if (visible()) reread()
    }, POLL_MS)
    return () => {
      window.removeEventListener('focus', reread)
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(id)
    }
  }, [loadConv])

  // Le menu vit dans la couche supérieure (attribut popover), hors du biseau de la carte : on le ferme si la page défile.
  useEffect(() => {
    const close = (e: Event) => {
      const m = menuRef.current
      // Défilement de la liste du menu elle-même (molette, focus clavier sur un élément caché) : on le garde ouvert.
      if (e.target instanceof Node && m?.contains(e.target)) return
      if (m?.matches(':popover-open')) m.hidePopover()
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [])

  async function loadSkills(): Promise<SkillInfo[] | null> {
    if (skills) return skills
    try {
      const list = await api.get<SkillInfo[]>(`/api/projects/${project.id}/skills`)
      setSkills(list)
      return list
    } catch (e) {
      setMsg(fail(e))
      return null
    }
  }

  function onMenuToggle(e: ToggleEvent<HTMLDivElement>) {
    if (e.newState !== 'open') return
    const b = toggleRef.current?.getBoundingClientRect()
    const m = menuRef.current
    if (b && m) {
      m.style.top = `${b.bottom + 4}px`
      m.style.left = `${Math.max(8, Math.min(b.left, window.innerWidth - (m.offsetWidth || 320) - 8))}px`
    }
    void loadSkills()
  }

  function closeMenu() {
    const m = menuRef.current
    if (m?.matches(':popover-open')) m.hidePopover()
  }

  const launchSkill = (skill: string) => post({ skill }, notice('project.launched', { skill }))

  /** Session neuve : la skill de reprise doit exister pour ce projet (sinon, on invite à en choisir une dans le menu). */
  async function launchNew() {
    const list = await loadSkills()
    if (!list) return
    if (!list.some((s) => s.name === resumeSkill)) {
      setMsg(notice('project.skillNotFound', { skill: resumeSkill }))
      return
    }
    await launchSkill(resumeSkill)
  }

  /**
   * Reprend une conversation. Sans confirmation préalable, l'état « en cours » est relu au moment du clic
   * (pas celui du chargement de la page) : s'il l'est devenu, on demande confirmation au lieu de lancer.
   */
  function resume(c: ClaudeConversation, confirmed = false) {
    void run(async () => {
      if (!confirmed) {
        const busyNow = activeTarget(await loadConv(), c, resumedAt, Date.now())
        if (busyNow) {
          setConfirm(busyNow)
          return
        }
      }
      if (await post({ resume: c.id }, notice('thread.resumed'))) setResumedAt((m) => ({ ...m, [c.id]: Date.now() }))
    })
  }

  function go(target: Target) {
    closeMenu()
    if (target.kind === 'resume') resume(target.conv)
    else if (target.kind === 'continue') void run(async () => void (await post({ continue: true }, notice('thread.resumed'))))
    else void run(launchNew)
  }

  async function createJournal() {
    setBusy(true)
    setErr(null)
    try {
      await api.post(`/api/projects/${project.id}/journal`)
      onChanged()
    } catch (e) {
      setErr(fail(e))
    } finally {
      setBusy(false)
    }
  }

  const titleOf = (c: ClaudeConversation) => c.title ?? t('thread.untitled')
  const missingTip = claudeMissing ? t('claude.missingTip') : undefined

  const shown: ConversationsResult | null = conv && withResumed(conv, resumedAt, Date.now())
  const primary = shown ? primaryTarget(shown) : null
  const menuContinue = shown ? menuContinueTarget(shown) : null
  const primaryLabel = !primary
    ? '…'
    : primary.kind === 'resume'
      ? t('thread.continueTitle', { title: titleOf(primary.conv) })
      : primary.kind === 'new'
        ? t('thread.newSession')
        : t('thread.continueLast')
  const primaryTip = missingTip ?? (primary?.kind === 'new' ? t('project.launchWith', { skill: resumeSkill }) : primary?.kind === 'continue' ? t('thread.continueTip') : primary ? primaryLabel : undefined)

  // Fil : conversations (date du fichier), sessions du journal (date du commentaire), commits ; du plus récent au plus ancien.
  const items: Item[] = []
  if (shown?.readable) for (const c of shown.items) items.push({ kind: 'conv', at: time(c.updatedAt), conv: c })
  for (const s of detail?.journal?.sessions ?? []) items.push({ kind: 'session', at: time(s.createdAt), session: s })
  for (const c of commits ?? []) items.push({ kind: 'commit', at: time(c.date), commit: c })
  items.sort((a, b) => b.at - a.at)
  const visible = expanded ? items : items.slice(0, SHOWN)
  // Détail en échec : plus rien à attendre de lui (l'erreur s'affiche sous le fil).
  const loading = conv === null || commits === null || (detail === undefined && !detailErr)
  const now = new Date()

  return (
    <section className="card">
      <div className="label">{t('thread.title')}</div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button className="btn btn-primary thread-main" disabled={claudeMissing || launching || !primary} title={primaryTip} onClick={() => primary && go(primary)}>
          <span className="truncate">{primaryLabel}</span>
        </button>
        <button ref={toggleRef} className="btn" popoverTarget={menuId} disabled={claudeMissing} aria-haspopup="menu" title={missingTip}>
          {t('thread.menu')}
        </button>
        <div ref={menuRef} id={menuId} popover="auto" role="menu" className="card popover thread-menu" onBeforeToggle={onMenuToggle}>
          <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            <button role="menuitem" className="side-item" disabled={launching || !menuContinue} title={menuContinue?.kind === 'continue' ? t('thread.continueTip') : undefined} onClick={() => menuContinue && go(menuContinue)}>
              <span className="whitespace-nowrap">{t('thread.menuContinue')}</span>
              {menuContinue?.kind === 'resume' && <span className="muted ml-2 min-w-0 truncate text-xs">{titleOf(menuContinue.conv)}</span>}
            </button>
            <button role="menuitem" className="side-item" disabled={launching} title={t('project.launchWith', { skill: resumeSkill })} onClick={() => go({ kind: 'new' })}>
              <span>{t('thread.menuNew')}</span>
              <span className="muted text-xs">/{resumeSkill}</span>
            </button>
            <div className="thread-menu-sep" role="separator" />
            {!skills && <div className="skeleton" />}
            {skills?.map((s) => (
              <button key={s.name} role="menuitem" className="side-item" disabled={launching} title={s.description} onClick={() => { closeMenu(); void run(async () => void (await launchSkill(s.name))) }}>
                <span>/{s.name}</span>
                <span className="muted text-xs">{t(SCOPE_LABEL[s.scope])}</span>
              </button>
            ))}
            {skills?.length === 0 && <div className="muted text-xs">{t('project.noSkills')}</div>}
          </div>
        </div>
        {msg && <span className="text-xs" role="status" style={{ color: 'var(--cyan)' }}>{noticeText(msg, t)}</span>}
      </div>

      {loading && items.length === 0 ? (
        <><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /><div className="skeleton" style={{ width: '50%' }} /></>
      ) : items.length === 0 ? (
        <div className="muted text-xs">{t('thread.empty')}</div>
      ) : (
        <ol className="thread">
          {visible.map((it, i) => (
            <li key={`${it.kind}-${it.kind === 'conv' ? it.conv.id : it.kind === 'commit' ? it.commit.hash : it.session.url}`} className={i === 0 ? 'thread-ev' : 'thread-ev dim'}>
              {it.kind === 'conv' && (
                <>
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="muted shrink-0 text-xs">{ago(it.conv.updatedAt, now, t)} · {t('thread.kindConversation')}</span>
                    <b className="min-w-0 truncate" title={titleOf(it.conv)}>{titleOf(it.conv)}</b>
                    {it.conv.active && <span className="thread-active shrink-0 text-xs">{t('thread.active')}</span>}
                    <button className="thread-act ml-auto shrink-0" disabled={claudeMissing || launching} title={missingTip ?? t('thread.resumeTip')} onClick={() => resume(it.conv)}>{t('thread.resume')}</button>
                  </div>
                  {(it.conv.branch || it.conv.lastPrompt) && (
                    <div className="muted truncate text-xs">
                      {it.conv.branch && <span>⎇ {it.conv.branch}</span>}
                      {it.conv.branch && it.conv.lastPrompt && ' · '}
                      {it.conv.lastPrompt && <span>{t('thread.lastPrompt', { prompt: it.conv.lastPrompt })}</span>}
                    </div>
                  )}
                </>
              )}
              {it.kind === 'session' && (
                <>
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="muted shrink-0 text-xs">{it.session.date} · {t('thread.kindSession')}</span>
                    <a className="ml-auto text-xs" href={it.session.url} target="_blank" rel="noreferrer" aria-label={t('thread.openComment')} title={t('thread.openComment')}>↗</a>
                  </div>
                  {it.session.fait && <div className="text-sm"><b>{t('session.done')}</b> {it.session.fait}</div>}
                  {it.session.reste && <div className="text-sm"><b>{t('session.remaining')}</b> {it.session.reste}</div>}
                  {it.session.prochaine && <div className="thread-next text-sm"><b>{t('session.next')}</b> {it.session.prochaine}</div>}
                </>
              )}
              {it.kind === 'commit' && (
                <div className="flex min-w-0 items-baseline gap-2">
                  <span className="muted shrink-0 text-xs">{ago(it.commit.date, now, t)} · {t('thread.kindCommit')}</span>
                  <span className="min-w-0 truncate" title={it.commit.subject}>{it.commit.subject}</span>
                  <span className="mono muted shrink-0 text-xs">{it.commit.hash.slice(0, 7)}</span>
                  {it.commit.unpushed === true && <span className="badge shrink-0">{t('thread.unpushed')}</span>}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {items.length > SHOWN && (
        <button className="thread-act mt-1" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
          {expanded ? t('thread.less') : t('thread.more', { count: items.length - SHOWN })}
        </button>
      )}

      {detail && !noRepo && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {detail.journal ? (
            <a href={detail.journal.url} target="_blank" rel="noreferrer">{t('session.viewJournal')}</a>
          ) : (
            <>
              <span className="muted">{t('thread.noJournal')}</span>
              <button className="btn" disabled={busy} onClick={createJournal}>{t('session.createJournal')}</button>
              {err && <span className="err">{errorText(err.error, t)}</span>}
            </>
          )}
        </div>
      )}

      {detailErr && <div className="err mt-3 text-xs">{errorText(detailErr.error, t)}</div>}

      {confirm && (
        <ConfirmDialog
          title={t('thread.activeTitle')}
          confirmLabel={t('thread.activeResume')}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm
            setConfirm(null)
            resume(c, true)
          }}
        >
          <div className="text-sm">{t('thread.activeConfirm')}</div>
          <div className="muted truncate text-xs">{titleOf(confirm)}</div>
        </ConfirmDialog>
      )}
    </section>
  )
}

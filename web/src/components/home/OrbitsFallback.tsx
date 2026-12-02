import type { HomeProject, Tier } from '../../../../shared/types'
import { hottestId, layoutOrbits } from '../../lib/orbits'
import { ago } from '../../lib/time'
import { useT } from '../../i18n/I18n'

/** Rayon de chaque orbite, en fraction du demi-côté. */
const RADIUS: Record<Tier, number> = { actif: 0.36, recent: 0.66, veille: 0.86 }
const DOT: Record<Tier, number> = { actif: 10, recent: 8, veille: 5 }

export function OrbitsFallback({ projects, onSelect }: { projects: HomeProject[]; onSelect: (id: string) => void }) {
  const t = useT()
  const now = new Date()
  const placed = layoutOrbits(projects)
  const hotId = hottestId(projects)
  return (
    <div className="orb">
      {(['veille', 'recent', 'actif'] as Tier[]).map((tier) => (
        <div key={tier} className={`ring ring-${tier}`} style={{ inset: `${(1 - RADIUS[tier]) * 50}%` }} />
      ))}
      <div className="core">
        <h4>{t('home.coreTitle')}</h4>
        <span className="mono" style={{ fontSize: 9, color: 'var(--c)' }}>{t('home.projectsCount', { count: projects.length })}</span>
      </div>
      {placed.map((pl) => {
        const p = projects.find((x) => x.id === pl.id)!
        const r = RADIUS[pl.tier] * 50
        const hot = p.id === hotId
        return (
          <button
            key={p.id}
            className={`node${hot ? ' hot' : pl.tier === 'veille' ? ' cold' : ''}`}
            style={{ left: `${50 + r * Math.cos(pl.angle - Math.PI / 2)}%`, top: `${50 + r * Math.sin(pl.angle - Math.PI / 2)}%` }}
            onClick={() => onSelect(p.id)}
            aria-label={p.name}
          >
            <span className="dot" style={{ width: hot ? 12 : DOT[pl.tier], height: hot ? 12 : DOT[pl.tier] }} />
            {p.name}
            {pl.tier !== 'veille' && p.lastActivity && <small>{ago(p.lastActivity, now, t)}</small>}
          </button>
        )
      })}
    </div>
  )
}

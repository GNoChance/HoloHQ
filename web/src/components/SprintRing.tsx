import { ringArc } from '../lib/ring'
import { useT } from '../i18n/I18n'

const R = 34

/** Jauge de sprint : deux anneaux décoratifs qui tournent (classe `spin`), un arc ambre = tickets fermés. */
export function SprintRing({ closed, total }: { closed: number; total: number }) {
  const t = useT()
  const { dash, gap } = ringArc(closed, total, R)
  return (
    <svg width="110" height="110" viewBox="0 0 110 110" role="img" aria-label={t('sprint.ringAria', { closed, total })} style={{ flex: 'none' }}>
      <g className="spin" style={{ transformOrigin: '55px 55px' }}>
        <circle cx="55" cy="55" r="50" fill="none" stroke="var(--c)" strokeWidth="1" strokeDasharray="3 6" opacity=".6" />
      </g>
      <g className="spin spin-rev" style={{ transformOrigin: '55px 55px' }}>
        <circle cx="55" cy="55" r="42" fill="none" stroke="var(--c)" strokeWidth="2" strokeDasharray="60 30" opacity=".35" />
      </g>
      <circle cx="55" cy="55" r={R} fill="none" stroke="var(--c)" strokeOpacity="0.13" strokeWidth="6" />
      <circle cx="55" cy="55" r={R} fill="none" stroke="var(--c2)" strokeWidth="6" strokeDasharray={`${dash} ${gap}`} transform="rotate(-90 55 55)" />
      <text x="55" y="53" textAnchor="middle" fill="var(--title)" fontFamily="Rajdhani, sans-serif" fontWeight="700" fontSize="20">{closed}/{total}</text>
      <text x="55" y="68" textAnchor="middle" fill="var(--c)" fontFamily="'JetBrains Mono', monospace" fontSize="8">{t('sprint.gauge')}</text>
    </svg>
  )
}

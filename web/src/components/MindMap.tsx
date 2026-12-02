import type { Idea } from '../../../shared/types'
import { groupMindMap, NO_THEME } from '../../../shared/ideas'
import { useT } from '../i18n/I18n'
import { useTheme } from '../theme/ThemeProvider'
import { categoryColors } from '../theme/palette'

interface Props {
  projectName: string
  ideas: Idea[]
  selected: number | null
  onSelect: (i: Idea) => void
}

const W = 1000
const H = 640
const CX = W / 2
const CY = H / 2

export const leafLabel = (i: Idea): string => {
  const short = i.title.length > 26 ? `${i.title.slice(0, 25)}…` : i.title
  return i.effort ? `${short} · ${i.effort}` : short
}

export function MindMap({ projectName, ideas, selected, onSelect }: Props) {
  const t = useT()
  const groups = groupMindMap(ideas)
  const theme = useTheme()
  // Une couleur par thème d'idées, tirée du thème de l'interface ; « sans thème » en gris (muted).
  const palette = categoryColors(theme)
  if (groups.length === 0) return <div className="muted p-6 text-center">{t('ideas.empty')}</div>
  const n = groups.length
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('ideas.mapAria')} style={{ width: '100%', height: 'auto' }}>
      {groups.map((g, gi) => {
        const label = g.theme === NO_THEME ? t('ideas.noTheme') : g.theme
        const color = g.theme === NO_THEME ? theme.muted : palette[gi % palette.length]
        const a = (2 * Math.PI * gi) / n - Math.PI / 2
        const tx = CX + Math.cos(a) * 225
        const ty = CY + Math.sin(a) * 150
        const spread = Math.min(1.1, 0.34 * g.ideas.length)
        return (
          <g key={g.theme}>
            <line x1={CX} y1={CY} x2={tx} y2={ty} stroke={color} strokeWidth={3} opacity={0.7} />
            {g.ideas.map((idea, k) => {
              const aa = g.ideas.length === 1 ? a : a - spread / 2 + (spread * k) / (g.ideas.length - 1)
              const lx = CX + Math.cos(aa) * 435
              const ly = CY + Math.sin(aa) * 255
              const right = lx >= CX
              const sel = selected === idea.number
              return (
                <g
                  key={idea.number}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelect(idea)}
                  tabIndex={0}
                  role="button"
                  aria-label={leafLabel(idea)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onSelect(idea)
                  }}
                >
                  <line x1={tx} y1={ty} x2={lx} y2={ly} stroke={color} strokeWidth={1.5} opacity={0.6} />
                  <circle cx={lx} cy={ly} r={sel ? 7 : 5} fill={color} stroke={sel ? 'var(--title)' : 'none'} strokeWidth={2} />
                  <text x={lx + (right ? 11 : -11)} y={ly + 4} textAnchor={right ? 'start' : 'end'} fill={sel ? 'var(--title)' : 'var(--text)'} fontSize={13} fontWeight={sel ? 700 : 400}>
                    {leafLabel(idea)}
                  </text>
                </g>
              )
            })}
            <rect x={tx - 52} y={ty - 15} width={104} height={30} rx={15} fill="var(--panel-b)" stroke={color} strokeWidth={2} />
            <text x={tx} y={ty + 4} textAnchor="middle" fill={color} fontSize={13} fontWeight={700}>
              {label.length > 13 ? `${label.slice(0, 12)}…` : label}
            </text>
          </g>
        )
      })}
      <circle cx={CX} cy={CY} r={52} fill="var(--panel-b)" stroke="var(--c)" strokeWidth={2} />
      <text x={CX} y={CY + 4} textAnchor="middle" fill="var(--title)" fontSize={14} fontWeight={700}>
        {projectName.length > 12 ? `${projectName.slice(0, 11)}…` : projectName}
      </text>
    </svg>
  )
}

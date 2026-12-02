import { useEffect, useState } from 'react'
import type { HomeData } from '../../../../shared/types'
import { ago } from '../../lib/time'
import { useT } from '../../i18n/I18n'
import { errorText, type Failure } from '../../i18n/errorText'

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function Readout({ data, error, onRefresh }: { data: HomeData | null; error: Failure | null; onRefresh: () => void }) {
  const t = useT()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  const prs = data?.projects.reduce((n, p) => n + p.openPrs, 0) ?? 0
  return (
    <div className="readout">
      {error ? <div className="err">{t('readout.sysOffline')} · {stamp(now)}</div> : <div>{t('readout.sysOnline')} · {stamp(now)}</div>}
      {data &&
        (data.github === 'erreur' ? (
          <div className={error ? 'stale' : undefined}>{t('readout.ghOffline')}</div>
        ) : (
          // Serveur injoignable : le dernier relevé GitHub est périmé.
          <div className={error ? 'stale' : undefined} title={error ? t('readout.staleTip') : undefined}>
            {t('readout.ghSync', { when: ago(data.generatedAt, now, t).toUpperCase() })}
            {error ? ` · ${t('readout.stale')}` : ''}
          </div>
        ))}
      {data && (
        <div>
          {t('readout.prs', { count: prs })} · {t('readout.milestones', { count: data.deadlines.length })}
        </div>
      )}
      {error && <div className="err">{errorText(error.error, t)}</div>}
      <button className="btn" style={{ marginTop: 6 }} onClick={onRefresh}>{t('readout.refresh')}</button>
    </div>
  )
}

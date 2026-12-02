import { useT } from '../i18n/I18n'

/** Repère permanent du mode démo : fixe, discret, ne capte pas la souris ; couleurs du thème (classe `demo-banner`). */
export function DemoBanner() {
  const t = useT()
  return (
    <div className="demo-banner" role="status">
      {t('demo.banner')}
    </div>
  )
}

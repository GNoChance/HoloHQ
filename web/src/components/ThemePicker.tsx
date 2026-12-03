import type { CSSProperties } from 'react'
import { customTheme, floorViewOf, PRESETS, resolveTheme, THEME_IDS, type Appearance, type CustomColors, type Effects, type FloorView, type Theme, type ThemeId } from '../../../shared/themes'
import { useT } from '../i18n/I18n'
import type { Key } from '../i18n/en'

/** Couleurs Perso : celles déjà choisies, sinon celles du thème affiché (point de départ du premier passage en Perso). */
export function customOf(value: Appearance): CustomColors {
  if (value.custom) return value.custom
  const shown = resolveTheme(value)
  return { accent: shown.accent, accent2: shown.accent2, mode: shown.mode }
}

/**
 * Choisit le thème `id`. Les couleurs Perso déjà connues sont toujours gardées : POST /api/config remplace
 * l'apparence entière, et Perso → Mars → Perso doit retrouver ses couleurs.
 */
export function selectTheme(value: Appearance, id: ThemeId): Appearance {
  return id === 'custom' ? { ...value, theme: id, custom: customOf(value) } : { ...value, theme: id }
}

/** Choisit le rendu de l'étage ; le reste de l'apparence est gardé. */
export const selectFloor = (value: Appearance, floor: FloorView): Appearance => ({ ...value, floor })

/** Variables de la vignette : chacune peint le mini-accueil aux couleurs de son thème, quel que soit le thème actif. */
const vignetteVars = (th: Theme) =>
  ({ '--v-bg': th.bg, '--v-bg2': th.bg2, '--v-pa': th.panelA, '--v-pb': th.panelB, '--v-tx': th.text, '--v-c': th.accent, '--v-c2': th.accent2, '--v-glow': String(th.glow) }) as CSSProperties

/** Interrupteur à deux positions (boutons `aria-pressed`). */
function Toggle<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: [V, string][]; onChange: (v: V) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  )
}

/** 6 vignettes (mini-accueil de chaque thème), couleurs et fond du Perso, interrupteur des effets. */
export function ThemePicker({ value, onChange }: { value: Appearance; onChange: (a: Appearance) => void }) {
  const t = useT()
  const custom = customOf(value)
  const setCustom = (patch: Partial<CustomColors>) => onChange({ ...value, custom: { ...custom, ...patch } })
  return (
    <div className="flex flex-col gap-3 text-xs">
      <div>
        <div className="label">{t('settings.theme')}</div>
        <div className="theme-grid" role="group" aria-label={t('settings.theme')}>
          {THEME_IDS.map((id) => (
            <button key={id} type="button" className={id === 'custom' ? 'theme-tile theme-tile-custom' : 'theme-tile'} aria-pressed={value.theme === id} onClick={() => onChange(selectTheme(value, id))}>
              <span className="theme-mini" style={vignetteVars(id === 'custom' ? customTheme(custom.accent, custom.accent2, custom.mode) : PRESETS[id])} aria-hidden>
                <span className="tm-title">HoloHQ</span>
                <span className="tm-panel">
                  <span className="tm-line" />
                  <span className="tm-line tm-hot" />
                  <span className="tm-btn" />
                </span>
                <span className="tm-orb">
                  <span className="tm-dot" />
                  <span className="tm-dot" />
                  <span className="tm-dot" />
                </span>
              </span>
              <span>{t(`themes.${id}` as Key)}</span>
              {/* Perso se distingue des préréglages : bordure pointillée et rappel que ses couleurs se choisissent. */}
              {id === 'custom' && <span className="theme-hint">{t('themes.customHint')}</span>}
            </button>
          ))}
        </div>
      </div>
      {value.theme === 'custom' && (
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2">
            <input type="color" value={custom.accent} onChange={(e) => setCustom({ accent: e.target.value })} />
            <span>{t('settings.customAccent')}</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="color" value={custom.accent2} onChange={(e) => setCustom({ accent2: e.target.value })} />
            <span>{t('settings.customAccent2')}</span>
          </label>
          <div className="flex items-center gap-2">
            <span>{t('settings.customMode')}</span>
            <Toggle label={t('settings.customMode')} value={custom.mode} options={[['dark', t('settings.modeDark')], ['light', t('settings.modeLight')]]} onChange={(mode) => setCustom({ mode })} />
          </div>
        </div>
      )}
      <div className="flex items-center gap-2">
        <span className="label" style={{ margin: 0 }}>{t('settings.effects')}</span>
        <Toggle<Effects> label={t('settings.effects')} value={value.effects} options={[['full', t('settings.effectsFull')], ['subtle', t('settings.effectsSubtle')]]} onChange={(effects) => onChange({ ...value, effects })} />
      </div>
      <div className="flex items-center gap-2">
        <span className="label" style={{ margin: 0 }}>{t('settings.floorView')}</span>
        <Toggle<FloorView> label={t('settings.floorView')} value={floorViewOf(value)} options={[['planets', t('settings.floorPlanets')], ['tower', t('settings.floorTower')], ['openspace', t('settings.floorOpenspace')]]} onChange={(floor) => onChange(selectFloor(value, floor))} />
      </div>
    </div>
  )
}

import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react'
import type { Lang } from '../../../shared/types'
import { en, type Key } from './en'
import { fr } from './fr'
import { translate, type Dict } from './translate'

const dicts = { en, fr } as Record<Lang, Dict>

export type T = (key: Key, vars?: Record<string, string | number>) => string

const LangContext = createContext<Lang>('en')

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>
}

export function useLang(): Lang {
  return useContext(LangContext)
}

export function useT(): T {
  const lang = useLang()
  return useMemo<T>(() => (key, vars) => translate(lang, dicts, key, vars), [lang])
}

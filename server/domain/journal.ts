import type { Lang, SessionEntry } from '../../shared/types.js'

function field(body: string, label: string): string {
  const re = new RegExp(String.raw`\*\*(?:${label})\s*:\*\*[ \t]*([\s\S]*?)(?=\n\s*\*\*[^*\n]+:\*\*|$)`, 'i')
  return body.match(re)?.[1].trim() ?? ''
}

/** Lit un commentaire de session ; hors format → texte brut dans `fait`. */
export function parseJournalComment(body: string, url: string, createdAt: string): SessionEntry {
  const text = body.replace(/\r\n/g, '\n')
  const date = text.match(/^##\s*Session(?: du)? (\d{4}-\d{2}-\d{2})/m)?.[1] ?? ''
  const fait = field(text, 'Fait|Done')
  const reste = field(text, 'Reste|Left')
  const prochaine = field(text, 'Prochaine étape|Next')
  if (!date && !fait && !reste && !prochaine) return { date: '', fait: text.trim(), reste: '', prochaine: '', url, createdAt }
  return { date, fait, reste, prochaine, url, createdAt }
}

const TEMPLATES: Record<Lang, string> = {
  fr: `Journal des sessions de travail. Chaque session ajoute un commentaire de ce format :

## Session du AAAA-MM-JJ
**Fait :** ce qui a été fait
**Reste :** ce qui reste à faire
**Prochaine étape :** par où reprendre
`,
  en: `Work session log. Each session adds a comment in this format:

## Session YYYY-MM-DD
**Done:** what was done
**Left:** what remains
**Next:** where to pick up
`,
}

/** Corps de l'issue journal, décrivant le format de commentaire de la langue. */
export const journalTemplate = (lang: Lang): string => TEMPLATES[lang]

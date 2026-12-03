import type { Lang } from '../../shared/types.js'

/**
 * Consigne du « + Nouvelle skill » : constante du code, jamais une donnée utilisateur. Sans aucun caractère
 * interprété par cmd.exe (`& | < > ^ % ! "`), ni `;`, `\` ou retour à la ligne ; l'apostrophe droite est permise.
 */
export const NEW_SKILL_PROMPT: Record<Lang, string> = {
  fr: "Regarde ce projet et les skills Claude Code qu'il a déjà, dans .claude/skills du projet et dans mes skills globales. Propose-moi 3 à 5 nouvelles skills qui m'aideraient vraiment ici : pour chacune, son nom, son rôle et quand la lancer. Demande-moi aussi mes propres idées. Pour chaque skill qu'on garde, demande-moi si elle va dans le projet ou dans mes skills globales, puis crée-la et teste-la. Si une skill d'écriture de skills est disponible, utilise-la.",
  en: "Look at this project and the Claude Code skills it already has, in the project's .claude/skills and in my global skills. Suggest 3 to 5 new skills that would really help here: for each one, its name, what it does and when to run it. Ask me for my own ideas too. For each skill we keep, ask me whether it goes in the project or in my global skills, then create it and test it. If a skill-writing skill is available, use it.",
}

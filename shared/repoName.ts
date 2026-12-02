/** Règle de nom de dépôt GitHub acceptée par HoloHQ (partagée serveur / interface). */
export const REPO_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/

/** Nom gardé tel quel s'il est accepté ; sinon accents retirés et caractères interdits (espaces…) remplacés par « - ». */
export function suggestRepoName(folder: string): string {
  if (REPO_NAME.test(folder)) return folder
  return folder
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|-+$/g, '')
    .slice(0, 100)
}

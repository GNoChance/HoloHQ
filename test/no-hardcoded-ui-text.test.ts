import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = join(__dirname, '..', 'web', 'src');
const FR_LETTER = /[àâçéèêëîïôûùüÿœ]/i;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'i18n' ? [] : walk(full);
    return full.endsWith('.tsx') ? [full] : [];
  });
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('aucun texte français codé en dur', () => {
  it('les composants ne contiennent pas de lettre accentuée hors commentaires', () => {
    const offenders = walk(ROOT)
      .filter((f) => FR_LETTER.test(stripComments(readFileSync(f, 'utf8'))))
      .map((f) => relative(ROOT, f).split(sep).join('/'));
    expect(offenders, `fichiers avec du français codé en dur : ${offenders.join(', ')}`).toEqual([]);
  });
});
